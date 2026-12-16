"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useHermesRefresh } from "@/lib/supabase/use-refresh";
import { leerPaginas } from "@/lib/paginate";
import { formatBs } from "@/lib/money";
import { CATEGORIAS_CONCILIADOR, type VClienteCartera } from "@/lib/types";
import { chipSeguimiento, creditoDisponible, nombreCategoria, type Seguimiento } from "@/lib/cobros";
import { coincide } from "@/lib/filas-cobros";
import { columnaDeOrden, filtrarClientes, ordenarClientes, ORDEN_OPCIONES, SITUACION_FILTROS, type OrdenClientes, type SituacionFiltro } from "@/lib/clientes-filtros";
import { trozos } from "@/lib/use-cobros";
import { Buscador, Cargando, Etiqueta, NoDisponible, Pill, useCompacto, Vacio } from "@/components/claro/ui";

const FILTROS = [
  ["todos", "Todos"], ["deuda", "Con deuda"], ["aldia", "Al día"],
  ["INSTITUCIONAL", "Institucional"], ["CORPORATIVO", "Corporativo"], ["MAYORISTA", "Mayoreo"],
] as const;
type Filtro = (typeof FILTROS)[number][0];

const parseFiltro = (v: string | null): Filtro => (FILTROS.some(([k]) => k === v) ? (v as Filtro) : "todos");

// Situaciones adicionales a los chips: "todos", "deudores" y "al día" ya los cubren los chips.
const SITUACIONES_EXTRA = SITUACION_FILTROS.filter((s) => !["todos", "deudores", "al_dia", "inactivos"].includes(s.value));
const parseSituacion = (v: string | null): SituacionFiltro =>
  SITUACIONES_EXTRA.some((s) => s.value === v) ? (v as SituacionFiltro) : "todos";
const parseOrden = (v: string | null): OrdenClientes =>
  ORDEN_OPCIONES.some((o) => o.value === v) ? (v as OrdenClientes) : "nombre_asc";

export default function ClientesPage() {
  return <Suspense><Clientes /></Suspense>;
}

function Clientes() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const params = useSearchParams();
  const compacto = useCompacto();

  const [clientes, setClientes] = useState<VClienteCartera[]>([]);
  const [seguimiento, setSeguimiento] = useState<Map<number, Seguimiento> | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const filtro = parseFiltro(params.get("filtro"));
  const situacion = parseSituacion(params.get("situacion"));
  const orden = parseOrden(params.get("orden"));

  // Texto en estado local: escribir nunca espera al router.replace. Se
  // sincroniza a la URL con debounce y desde la URL cuando cambia por fuera.
  const [texto, setTexto] = useState(() => params.get("q") ?? "");
  const paramsRef = useRef(params);
  paramsRef.current = params;
  // Último "q" que nosotros escribimos: su confirmación tardía no pisa texto nuevo.
  const ultimoQueryEnviado = useRef(params.get("q") ?? "");

  useEffect(() => {
    const actual = params.get("q") ?? "";
    if (actual === ultimoQueryEnviado.current) return;
    ultimoQueryEnviado.current = actual;
    setTexto(actual);
  }, [params]);

  useEffect(() => {
    const espera = setTimeout(() => {
      const actual = paramsRef.current.get("q") ?? "";
      if (actual === texto) return;
      ultimoQueryEnviado.current = texto;
      const next = new URLSearchParams(paramsRef.current.toString());
      if (texto) next.set("q", texto);
      else next.delete("q");
      router.replace(`/clientes?${next.toString()}`);
    }, 250);
    return () => clearTimeout(espera);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto]);

  function filtrar(valor: Filtro) {
    const next = new URLSearchParams(params.toString());
    if (valor === "todos") next.delete("filtro");
    else next.set("filtro", valor);
    router.replace(`/clientes?${next.toString()}`);
  }

  function cambiarParametro(clave: "situacion" | "orden", valor: string, porDefecto: string) {
    const next = new URLSearchParams(params.toString());
    if (valor === porDefecto) next.delete(clave);
    else next.set(clave, valor);
    router.replace(`/clientes?${next.toString()}`);
  }

  async function cargar(enSegundoPlano = false) {
    if (!enSegundoPlano) setCargando(true);
    setError(null);
    const res = await leerPaginas<VClienteCartera>((from, to) =>
      supabase.from("v_cliente_cartera").select("*").in("categoria", [...CATEGORIAS_CONCILIADOR]).order("cliente").order("cliente_id").range(from, to));
    if (res.error) { setError(res.error.message); setCargando(false); return; }
    const lista = res.data ?? [];
    setClientes(lista);
    setCargando(false);
    try {
      const deudores = lista.filter((c) => Number(c.saldo_confirmado) > 0).map((c) => c.cliente_id);
      const partes = await Promise.all(trozos(deudores, 1000).map(async (ids) => {
        const r = await supabase.rpc("cobro_seguimiento_actual", { p_cliente_ids: ids });
        if (r.error) throw r.error;
        return (r.data ?? []) as Seguimiento[];
      }));
      setSeguimiento(new Map(partes.flat().map((s) => [s.cliente_id, s])));
    } catch { setSeguimiento(null); }
  }

  useHermesRefresh(() => cargar(true), !cargando);
  useEffect(() => {
    void cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  const base = clientes.filter((c) => {
    const deuda = Number(c.saldo_confirmado);
    // Un cliente inactivo solo aparece mientras tenga saldo.
    if (c.activo === false && deuda === 0) return false;
    if (!coincide(texto, c.cliente, c.nit ?? "")) return false;
    if (filtro === "deuda") return deuda > 0;
    if (filtro === "aldia") return deuda <= 0;
    return filtro === "todos" || c.categoria === filtro;
  });
  // Filtra por situación y ordena con las reglas puras de lib/clientes-filtros (desempate estable por nombre).
  // Si el orden usa un dato que la tabla no muestra, se agrega esa columna.
  const extra = columnaDeOrden(orden);
  const lista = ordenarClientes(situacion === "todos" ? base : filtrarClientes(base, situacion, ""), orden);

  const porVerificar = (c: VClienteCartera) => (Number(c.monto_en_revision) > 0 ? formatBs(c.monto_en_revision) : "—");
  const disponible = (c: VClienteCartera) => {
    const credito = creditoDisponible(c.limite_credito, c.saldo_confirmado);
    return credito ? formatBs(credito.disponible) : "Sin límite";
  };
  const estado = (c: VClienteCartera) => {
    if (Number(c.saldo_confirmado) <= 0) return null;
    if (!seguimiento) return <span className="xs mu">No disponible</span>;
    const s = chipSeguimiento(seguimiento.get(c.cliente_id));
    return s.gestionado ? <span className="gestionado">✓ Gestionado</span> : s.chip ? <Etiqueta tono={s.chip.tono}>{s.chip.texto}</Etiqueta> : null;
  };

  return <div className="pantalla">
    <header className="row entre">
      <div className="col solo-escritorio"><h1 className="h1">Clientes</h1><span className="mu">Cuánto debe cada uno, cuánto está por verificar y su crédito</span></div>
      <Link href="/clientes/nuevo" className="b2 enlace-boton">Nuevo cliente</Link>
    </header>
    <Buscador valor={texto} onChange={setTexto} etiqueta="Buscar cliente" />
    <div className="row">{FILTROS.map(([k, l]) => <button type="button" key={k} aria-pressed={filtro === k} className={`chip ${filtro === k ? "on" : ""}`} onClick={() => filtrar(k)}>{l}</button>)}</div>

    <div className="row">
      <label className="row sm mu">Situación
        <select className="select" value={situacion} onChange={(e) => cambiarParametro("situacion", e.target.value, "todos")}>
          <option value="todos">Cualquiera</option>
          {SITUACIONES_EXTRA.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label className="row sm mu">Ordenar por
        <select className="select" value={orden} onChange={(e) => cambiarParametro("orden", e.target.value, "nombre_asc")}>
          {ORDEN_OPCIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
    </div>

    {error ? <NoDisponible que="Clientes" onRetry={() => void cargar()} />
      : cargando ? <Cargando texto="Consultando clientes…" />
      : lista.length === 0 ? <Vacio>Ningún cliente coincide.</Vacio>
      : compacto ? lista.map((c) => <Link key={c.cliente_id} href={`/clientes/${c.cliente_id}`} className="card tarjeta enlace-tarjeta">
          <span className="row entre nowrap"><strong>{c.cliente}</strong><strong className="num">{formatBs(c.saldo_confirmado)}</strong></span>
          <span className="xs mu">{nombreCategoria(c.categoria)} · por verificar {porVerificar(c)}{extra && ` · ${extra.titulo.toLowerCase()}: ${extra.valor(c)}`}</span>
          {estado(c)}
        </Link>)
      : <div className="tw"><table className="t">
          <thead><tr><th>Cliente</th><th>Categoría</th><th>Nos debe</th>{extra && <th>{extra.titulo}</th>}<th>Por verificar</th><th>Crédito disponible</th><th>Seguimiento</th><th><span className="sr-only">Abrir</span></th></tr></thead>
          <tbody>{lista.map((c) => <tr key={c.cliente_id}>
            <td><strong>{c.cliente}</strong></td>
            <td><Pill tono="az">{nombreCategoria(c.categoria)}</Pill></td>
            <td><strong className="num">{formatBs(c.saldo_confirmado)}</strong></td>
            {extra && <td className={`num ${extra.vacio(c) ? "mu" : orden === "vencido_desc" ? "rojo" : ""}`}>{extra.valor(c)}</td>}
            <td className={`num ${Number(c.monto_en_revision) > 0 ? "ambar" : "mu"}`}>{porVerificar(c)}</td>
            <td className="num">{disponible(c)}</td>
            <td>{estado(c)}</td>
            <td><Link href={`/clientes/${c.cliente_id}`} className="b2 enlace-boton">Abrir ficha</Link></td>
          </tr>)}</tbody>
        </table></div>}
  </div>;
}
