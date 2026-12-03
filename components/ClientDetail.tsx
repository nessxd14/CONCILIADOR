"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import Decimal from "decimal.js";
import { createClient } from "@/lib/supabase/client";
import { obtenerSesionHermes } from "@/lib/supabase/session";
import { useHermesRefresh } from "@/lib/supabase/use-refresh";
import { formatBs } from "@/lib/money";
import { puedeGestionarEvidencia, type Rol } from "@/lib/roles";
import { subirEvidencia, abrirArchivo, validarArchivo } from "@/lib/uploads";
import { Tabs } from "@/components/Tabs";
import { BajasPartidas } from "@/components/BajasPartidas";
import type { ClientFixture } from "@/app/vista-previa/preview-data";
import { formatDiaMes, formatFechaHora } from "@/lib/fechas";
import {
  categoriaDe, creditoDisponible, cuandoFue, dec, mensajeError, nombreCategoria, nombreMedio, plural, queFalta,
  REGLA_RESPALDO, textoRespaldo, ultimoContacto,
} from "@/lib/cobros";
import { filaPedido, indices, numeroPedido, type FilaPedido } from "@/lib/filas-cobros";
import { intentar, leerExtra, SIN_EXTRA, type ExtraFicha } from "@/lib/ficha-cliente";
import type { Cobros, Partida } from "@/lib/use-cobros";
import { ControlesSeguimiento } from "@/components/claro/Seguimiento";
import { HojaPedido } from "@/components/claro/HojaPedido";
import { VentanaDocumentos } from "@/components/claro/VentanaDocumentos";
import { VentanaCredito, VentanaNotaCredito } from "@/components/claro/VentanasCliente";
import { Barra, Cargando, NoDisponible, Pill, useCompacto, Vacio } from "@/components/claro/ui";
import type {
  Cliente, ClienteCredito, VAnticipoCliente, VMayorAuxiliar, VPartidaEstado, VPartidasFrenadas, VSaldoCliente,
} from "@/lib/types";

// v_mayor_auxiliar.saldo_corrido es una window function sobre el cliente
// completo (verificado: PARTITION BY cliente_id, sin LIMIT dentro de la
// vista), así que paginar el resultado no lo rompe — Postgres calcula el
// acumulado sobre todas las filas del cliente antes de recortar la página.
const PAGINA_MOVIMIENTOS = 200;

const NOMBRE_MOVIMIENTO: Record<string, string> = { SALDO_APERTURA: "Saldo de apertura", CARGO: "Cargo", PAGO: "Pago", ANTICIPO: "Anticipo", NOTA_CREDITO: "Nota de crédito", AJUSTE: "Ajuste" };

type Panel = "PARTIDAS" | "PAGOS" | "CUENTA" | "DOCUMENTOS" | "DATOS";
type Ventana = { tipo: "nota" | "credito" } | { tipo: "pedido" | "docs"; id: number };

const normal = (v: string) => v.toLocaleLowerCase("es").normalize("NFD").replace(/[̀-ͯ]/g, "");

export function ClientDetail({ fixture }: { fixture?: ClientFixture }) {
  const params = useParams();
  const clienteId = fixture?.cliente.id ?? Number(params.id);
  const supabase = useMemo(() => createClient(), []);
  const compacto = useCompacto();

  const [panel, setPanel] = useState<Panel>("PARTIDAS");
  const [verBajas, setVerBajas] = useState(false);
  const [busquedaMovimiento, setBusquedaMovimiento] = useState("");
  const [erroresSecciones, setErroresSecciones] = useState<string[]>([]);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [credito, setCredito] = useState<ClienteCredito | null>(null);
  const [saldo, setSaldo] = useState<VSaldoCliente | null>(null);
  const [movimientos, setMovimientos] = useState<VMayorAuxiliar[]>([]);
  const [offsetMovimientos, setOffsetMovimientos] = useState(0);
  const [hayMasMovimientos, setHayMasMovimientos] = useState(false);
  const [cargandoMasMovimientos, setCargandoMasMovimientos] = useState(false);
  const [errorMovimientos, setErrorMovimientos] = useState<string | null>(null);
  const [tieneApertura, setTieneApertura] = useState(false);
  const [partidasEstado, setPartidasEstado] = useState<VPartidaEstado[] | null>(null);
  const [anticipos, setAnticipos] = useState<VAnticipoCliente[]>([]);
  const [frenadas, setFrenadas] = useState<VPartidasFrenadas[]>([]);
  const [despachoPorPartida, setDespachoPorPartida] = useState<Record<number, string>>({});
  const [extra, setExtra] = useState<ExtraFicha>(SIN_EXTRA);
  const [rol, setRol] = useState<Rol | null>(null);
  const [usuario, setUsuario] = useState("desconocido");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ventana, setVentana] = useState<Ventana | null>(null);
  const [subiendoComprobante, setSubiendoComprobante] = useState<Record<number, boolean>>({});
  const [errorComprobante, setErrorComprobante] = useState<Record<number, string | null>>({});

  useHermesRefresh(() => cargar(true), !fixture && !cargando && !ventana
    && !cargandoMasMovimientos && offsetMovimientos <= PAGINA_MOVIMIENTOS
    && !Object.values(subiendoComprobante).some(Boolean), 60_000);

  async function cargar(enSegundoPlano = false) {
    if (!enSegundoPlano) setCargando(true);
    setError(null);
    setErrorMovimientos(null);
    setErroresSecciones([]);

    const [
      { data: userData, error: errorSesion },
      clienteRes, creditoRes, saldoRes, aperturaRes, movRes, partidasRes, frenadasRes, anticiposRes,
    ] = await Promise.all([
      obtenerSesionHermes(supabase),
      supabase.from("cliente").select("*").eq("id", clienteId).single(),
      supabase.from("cliente_credito").select("*").eq("cliente_id", clienteId).maybeSingle(),
      supabase.from("v_saldo_cliente").select("*").eq("cliente_id", clienteId).maybeSingle(),
      // Chequeo aparte, no derivado de los movimientos paginados: la apertura
      // suele ser el movimiento más viejo y podría quedar fuera de la página.
      supabase.from("movimiento_cuenta").select("id", { count: "exact", head: true }).eq("cliente_id", clienteId).eq("tipo", "SALDO_APERTURA"),
      supabase.from("v_mayor_auxiliar").select("*").eq("cliente_id", clienteId)
        .order("fecha_efectiva", { ascending: false }).order("id", { ascending: false }).range(0, PAGINA_MOVIMIENTOS - 1),
      supabase.from("v_partida_estado").select("*").eq("cliente_id", clienteId).in("estado", ["ABIERTA", "PAGADA"]).order("creado_en", { ascending: true }),
      supabase.from("v_partidas_frenadas").select("*").eq("cliente_id", clienteId).order("dias", { ascending: false }),
      supabase.from("v_anticipo_cliente").select("*").eq("cliente_id", clienteId).order("fecha_recepcion", { ascending: true }),
    ]);

    if (errorSesion) { setError("No se pudo validar el acceso a Hermes. Reintenta la consulta."); setCargando(false); return; }
    if (clienteRes.error) { setError(mensajeError(clienteRes.error)); setCargando(false); return; }

    setErroresSecciones([
      ["Saldo", saldoRes.error], ["Crédito", creditoRes.error], ["Apertura", aperturaRes.error],
      ["Partidas", partidasRes.error], ["Pendientes", frenadasRes.error], ["Anticipos", anticiposRes.error],
    ].filter(([, e]) => e).map(([seccion]) => `${seccion}: no se pudo consultar.`));
    setRol(userData.rol);
    setUsuario(userData.user?.email ?? "desconocido");
    setCliente(clienteRes.data as Cliente);
    setCredito((creditoRes.data ?? null) as ClienteCredito | null);
    setSaldo((saldoRes.data ?? null) as VSaldoCliente | null);
    setTieneApertura((aperturaRes.count ?? 0) > 0);

    if (movRes.error) {
      setErrorMovimientos(movRes.error.message);
      setMovimientos([]); setHayMasMovimientos(false); setOffsetMovimientos(0);
    } else {
      const pagina = (movRes.data ?? []) as VMayorAuxiliar[];
      setMovimientos([...pagina].reverse());
      setOffsetMovimientos(pagina.length);
      setHayMasMovimientos(pagina.length === PAGINA_MOVIMIENTOS);
    }

    const partidas = partidasRes.error ? null : (partidasRes.data ?? []) as VPartidaEstado[];
    setPartidasEstado(partidas);
    setAnticipos((anticiposRes.data ?? []) as VAnticipoCliente[]);
    setFrenadas((frenadasRes.data ?? []) as VPartidasFrenadas[]);
    setExtra(await leerExtra(supabase, clienteId, partidas));
    setCargando(false);

    // "Despachado, sincronizando": lo marca la vista de frente por partida.
    const abiertasIds = (partidas ?? []).filter((p) => p.estado === "ABIERTA").map((p) => p.partida_id);
    if (!abiertasIds.length) { setDespachoPorPartida({}); return; }
    const frente = await intentar(async () => {
      const res = await supabase.from("v_frente_partida").select("partida_id, despachado_en, despachado_sincronizando").in("partida_id", abiertasIds);
      if (res.error) throw res.error;
      return (res.data ?? []) as { partida_id: number; despachado_en: string | null; despachado_sincronizando: boolean }[];
    });
    setDespachoPorPartida(Object.fromEntries((frente ?? []).filter((f) => f.despachado_sincronizando && f.despachado_en).map((f) => [f.partida_id, f.despachado_en!])));
  }

  useEffect(() => {
    if (fixture) {
      setCliente(fixture.cliente); setCredito(fixture.credito); setSaldo(fixture.saldo);
      setMovimientos(fixture.movimientos); setPartidasEstado(fixture.partidas); setAnticipos(fixture.anticipos);
      setFrenadas(fixture.frenadas); setTieneApertura(true); setRol("auditor"); setCargando(false);
      return;
    }
    cargar().catch((e) => { setError(mensajeError(e)); setCargando(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, clienteId, fixture]);

  async function cargarMasMovimientos() {
    setCargandoMasMovimientos(true);
    setErrorMovimientos(null);
    const { data, error } = await supabase.from("v_mayor_auxiliar").select("*").eq("cliente_id", clienteId)
      .order("fecha_efectiva", { ascending: false }).order("id", { ascending: false })
      .range(offsetMovimientos, offsetMovimientos + PAGINA_MOVIMIENTOS - 1);
    if (error) { setErrorMovimientos(error.message); setCargandoMasMovimientos(false); return; }
    const pagina = (data ?? []) as VMayorAuxiliar[];
    setMovimientos((prev) => [...[...pagina].reverse(), ...prev]);
    setOffsetMovimientos((prev) => prev + pagina.length);
    setHayMasMovimientos(pagina.length === PAGINA_MOVIMIENTOS);
    setCargandoMasMovimientos(false);
  }

  async function subirComprobante(pagoId: number, file: File) {
    const fallar = (mensaje: string) => {
      setErrorComprobante((prev) => ({ ...prev, [pagoId]: mensaje }));
      setSubiendoComprobante((prev) => ({ ...prev, [pagoId]: false }));
    };
    const invalido = validarArchivo(file);
    if (invalido) { fallar(invalido); return; }
    setSubiendoComprobante((prev) => ({ ...prev, [pagoId]: true }));
    setErrorComprobante((prev) => ({ ...prev, [pagoId]: null }));

    const subida = await subirEvidencia(supabase, `anticipos/${pagoId}`, file, usuario);
    if (subida.error || !subida.data) { fallar(subida.error ?? "No se pudo subir el archivo."); return; }
    // El endpoint usa la sesión y una RPC limitada para vincular el comprobante.
    let respuesta: Response;
    try {
      respuesta = await fetch(`/api/pagos/${pagoId}/comprobante`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ evidencia_id: subida.data.evidenciaId }),
      });
    } catch { fallar("El archivo se subió pero no se pudo asociar al pago (sin conexión con el servidor)."); return; }
    if (!respuesta.ok) {
      const body = await respuesta.json().catch(() => ({}));
      fallar(body.error ?? "El archivo se subió pero no se pudo asociar al pago.");
      return;
    }
    setSubiendoComprobante((prev) => ({ ...prev, [pagoId]: false }));
    await cargar();
  }

  async function abrirComprobante(path: string) {
    // La pestaña se abre ANTES del await para no perder el gesto del usuario.
    const nueva = window.open("", "_blank");
    const url = await abrirArchivo(supabase, path);
    if (!url) { nueva?.close(); return; }
    if (nueva) nueva.location.href = url;
    else window.open(url, "_blank", "noopener,noreferrer");
  }

  if (cargando) return <div className="pantalla"><Cargando texto="Consultando la cuenta del cliente…" /></div>;
  if (error) return <div className="pantalla"><NoDisponible que={`Ficha del cliente (${error})`} onRetry={() => void cargar()} /></div>;
  if (!cliente) return <div className="pantalla"><Vacio>Cliente no encontrado.</Vacio></div>;

  const fallo = (seccion: string) => erroresSecciones.some((e) => e.startsWith(`${seccion}:`));
  const recargar = () => cargar(true);
  const debe = saldo ? dec(saldo.saldo_confirmado) : null;
  const porVerificar = saldo ? dec(saldo.monto_en_revision) : null;
  const disponible = saldo && credito ? creditoDisponible(credito.limite_credito, saldo.saldo_confirmado) : null;
  const abiertas = partidasEstado?.filter((p) => p.estado === "ABIERTA" && dec(p.pendiente).gt(0)) ?? null;
  const pagoPendiente = extra.pagos?.find((p) => p.estado === "PROPUESTO")?.id;
  const categoria = categoriaDe(cliente.categoria);

  // Misma derivación que Pedidos y deudas, con los datos de un solo cliente.
  const datos: Cobros = {
    hoy: "", rol, usuario, nombre: "",
    clientes: saldo ? [{ cliente_id: clienteId, cliente: cliente.nombre, categoria: cliente.categoria, saldo_confirmado: saldo.saldo_confirmado, monto_en_revision: saldo.monto_en_revision } as NonNullable<Cobros["clientes"]>[number]] : [],
    clientesHermes: [{ id: clienteId, nombre: cliente.nombre, categoria: cliente.categoria, pos_cliente_id: extra.contacto?.pos_cliente_id ?? null }],
    partidas: partidasEstado as Partida[] | null, pedidos: extra.pedidos, pagos: extra.pagos, aplicaciones: extra.aplicaciones,
    autores: {}, preparacion: extra.preparacion, conNota: extra.conNota, revisiones: extra.revisiones,
    respaldo: extra.respaldo, requisitos: extra.requisitos, seguimiento: null, error: null,
  };
  const ix = indices(datos);
  const pedidos: FilaPedido[] = (extra.pedidos ?? []).map((p) => filaPedido(p, datos, ix));
  const conPedido = new Set(pedidos.map((p) => p.id));
  /** Partidas sin pedido visible (apertura, cargas manuales o pedidos no disponibles). */
  const sueltas = (partidasEstado ?? []).filter((p) => p.pedido_id == null || !conPedido.has(p.pedido_id));
  const conDocumentos = pedidos.filter((p) => p.despachado);
  const seleccion = ventana && "id" in ventana ? pedidos.find((p) => p.id === ventana.id) : undefined;
  const referencia = (partidaId: number) => {
    const p = partidasEstado?.find((x) => x.partida_id === partidaId);
    const pedido = p?.pedido_id != null ? extra.pedidos?.find((x) => x.id === p.pedido_id) : undefined;
    return pedido ? numeroPedido(pedido) : p?.documento_interno ?? `Partida #${partidaId}`;
  };
  const movimientosFiltrados = movimientos.filter((m) =>
    normal([m.tipo, NOMBRE_MOVIMIENTO[m.tipo], m.fecha_efectiva, m.documento_interno, m.referencia, m.motivo, m.creado_por, m.monto].filter(Boolean).join(" "))
      .includes(normal(busquedaMovimiento.trim())));
  const desde = extra.contacto?.creado_en
    ? new Intl.DateTimeFormat("es-BO", { month: "long", year: "numeric", timeZone: "America/La_Paz" }).format(new Date(extra.contacto.creado_en))
    : null;
  const textoLimite = credito ? (credito.limite_credito == null ? "Sin registrar" : formatBs(credito.limite_credito)) : "No disponible";
  const plazo = credito ? (credito.plazo_dias === 0 ? "Contado" : `${credito.plazo_dias} días`) : "No disponible";

  const documentos = (f: FilaPedido) => f.despachado
    ? <button type="button" className={`lk ${f.resumen?.completo ? "docs-ok" : "docs-falta"}`} onClick={() => setVentana({ tipo: "docs", id: f.id })}>{f.docs}</button>
    : <span className="sm mu">{f.docs}</span>;
  const cifra = (v: string | null) => (v === null ? "—" : formatBs(v));
  const expediente = (partidaId: number) => `/clientes/${clienteId}/expediente/${partidaId}`;
  const estadoSuelta = (p: VPartidaEstado) => <Pill tono={p.estado === "PAGADA" ? "ok" : "amb"}>{p.estado === "PAGADA" ? "Pagado" : "Por cobrar"}</Pill>;
  const sincronizando = (p: VPartidaEstado) => despachoPorPartida[p.partida_id]
    ? <div className="xs mu">Despachado el {formatDiaMes(despachoPorPartida[p.partida_id])} — sincronizando</div> : null;

  return <div className="pantalla">
    <Link href={fixture ? "/vista-previa" : "/clientes"} className="lk volver solo-escritorio">← Volver</Link>
    <header className="row entre inicio-vertical">
      <div className="col">
        <div className="row"><h1 className="h1">{cliente.nombre}</h1><Pill tono="az">{nombreCategoria(cliente.categoria)}</Pill></div>
        <span className="sm mu">NIT {cliente.nit ?? "sin registrar"} · Tel. {extra.contacto?.telefono || "sin registrar"}{desde && ` · cliente desde ${desde}`}</span>
      </div>
      {!fixture && <div className="row">
        {rol === "admin" && <button type="button" className="b2" onClick={() => setVentana({ tipo: "nota" })}>Registrar nota de crédito</button>}
        {rol === "gerente" && credito && <button type="button" className="b2" onClick={() => setVentana({ tipo: "credito" })}>Editar crédito</button>}
      </div>}
    </header>

    {erroresSecciones.length > 0 && <div className="no-disponible" role="alert"><span>{erroresSecciones.join(" ")}</span><button type="button" className="lk" onClick={() => void cargar()}>Reintentar</button></div>}
    {!tieneApertura && !fallo("Apertura") && <div className="regla">Este cliente no tiene saldo de apertura. La cuenta puede no reflejar toda su deuda.</div>}

    <section aria-label="Saldo del cliente" className="card saldo">
      <div className="col"><span className="sm mu">{debe?.lt(0) ? "Saldo a favor" : "Nos debe"}</span>
        <strong className="num">{debe ? formatBs(debe.abs().toFixed(2)) : "No disponible"}</strong>
        <span className="xs mu">confirmado{abiertas && ` · ${plural(abiertas.length, "pedido", "pedidos")}`}</span></div>
      <div className="col calido"><span className="sm">Pagos por verificar</span>
        <strong className="num">{porVerificar ? formatBs(porVerificar.toFixed(2)) : "No disponible"}</strong>
        {porVerificar?.gt(0) && <Link className="lk xs" href={pagoPendiente ? `/pagos?pago=${pagoPendiente}` : "/pagos"}>Revisar el pago</Link>}</div>
      <div className="col"><span className="sm mu">Si se confirma, quedará</span>
        <strong className="num azul-texto">{debe && porVerificar ? formatBs(Decimal.max(0, debe.minus(porVerificar)).toFixed(2)) : "No disponible"}</strong>
        <span className="xs mu">todavía no es definitivo</span></div>
      <div className="col"><span className="sm mu">Crédito disponible</span>
        {disponible ? <><strong className="num">{formatBs(disponible.disponible)} <span className="sm mu">de {formatBs(disponible.limite)}</span></strong><Barra porcentaje={disponible.uso} /></>
          : <strong>{saldo && credito ? "Sin límite registrado" : "No disponible"}</strong>}</div>
    </section>

    {!fixture && (debe?.gt(0) || extra.seguimiento?.ultimo_contacto_en || extra.seguimiento?.proxima_fecha || extra.seguimiento === null) && <section aria-label="Seguimiento" className="card franja">
      {extra.seguimiento === null ? <NoDisponible que="Seguimiento" onRetry={() => void cargar()} /> : <>
        <span className="sm">Último contacto: {ultimoContacto(extra.seguimiento)}</span>
        <ControlesSeguimiento supabase={supabase} rol={rol} cliente={{ id: clienteId, nombre: cliente.nombre }} fila={extra.seguimiento} onCambio={recargar} />
      </>}
    </section>}

    <div className="pestanas"><Tabs id="cliente" label="Secciones del cliente" value={panel} onChange={setPanel} items={[
      { value: "PARTIDAS", label: "Pedidos" }, { value: "PAGOS", label: "Pagos" }, { value: "CUENTA", label: "Movimientos" },
      { value: "DOCUMENTOS", label: "Documentos" }, { value: "DATOS", label: "Datos y crédito" },
    ]} /></div>

    <section id="cliente-panel" role="tabpanel" aria-labelledby={`cliente-tab-${panel}`} className="panel-cliente">
      {panel === "PARTIDAS" && <>
        <div className="row">
          <button type="button" className={`chip ${verBajas ? "" : "on"}`} aria-pressed={!verBajas} onClick={() => setVerBajas(false)}>Vigentes</button>
          <button type="button" className={`chip ${verBajas ? "on" : ""}`} aria-pressed={verBajas} onClick={() => setVerBajas(true)}>Bajas e historial</button>
        </div>
        {verBajas ? <BajasPartidas clienteId={clienteId} fixture={fixture ? fixture.bajas ?? [] : undefined} /> : <>
          {!fixture && extra.pedidos === null && <NoDisponible que="Pedidos" onRetry={() => void cargar()} />}
          {fallo("Partidas") && <NoDisponible que="Cuentas de los pedidos" onRetry={() => void cargar()} />}
          {pedidos.length === 0 && sueltas.length === 0 ? <Vacio>Sin pedidos para mostrar.</Vacio>
            : compacto ? <div className="card lista">
              {pedidos.map((f) => <button type="button" key={f.id} className="fila-movil" onClick={() => setVentana({ tipo: "pedido", id: f.id })}>
                <span className="row entre nowrap"><strong className={f.anulado ? "tachado" : ""}>{f.numero}</strong><Pill tono={f.tono}>{f.estado}</Pill></span>
                <span className="row entre sm mu nowrap"><span>{formatFechaHora(f.creadoEn)} · docs {f.docs}</span><strong className="num tinta">Falta {cifra(f.falta)}</strong></span>
              </button>)}
              {sueltas.map((p) => <Link key={`p${p.partida_id}`} href={expediente(p.partida_id)} className="fila-movil">
                <span className="row entre nowrap"><strong>{p.documento_interno}</strong>{estadoSuelta(p)}</span>
                <span className="row entre sm mu nowrap"><span>{p.referencia ?? "Sin pedido"}</span><strong className="num tinta">Falta {formatBs(p.pendiente)}</strong></span>
                {sincronizando(p)}
              </Link>)}
            </div>
            : <div className="tw"><table className="t">
              <thead><tr><th>Pedido</th><th>Fecha</th><th>Total</th><th>Pagado</th><th>Falta</th><th>Estado</th><th>Documentos</th><th><span className="sr-only">Abrir</span></th></tr></thead>
              <tbody>
                {pedidos.map((f) => <tr key={f.id} className={f.anulado ? "anul" : ""}>
                  <td><button type="button" className={`lk fuerte ${f.anulado ? "tachado" : ""}`} onClick={() => setVentana({ tipo: "pedido", id: f.id })}>{f.numero}</button></td>
                  <td className="num">{formatFechaHora(f.creadoEn)}</td><td className="num">{cifra(f.total)}</td><td className="num">{cifra(f.pagado)}</td>
                  <td className="num"><strong>{cifra(f.falta)}</strong></td><td><Pill tono={f.tono}>{f.estado}</Pill></td><td>{documentos(f)}</td>
                  <td><button type="button" className="b2" onClick={() => setVentana({ tipo: "pedido", id: f.id })}>Ver</button></td>
                </tr>)}
                {sueltas.map((p) => <tr key={`p${p.partida_id}`}>
                  <td><strong>{p.documento_interno}</strong>{sincronizando(p)}</td>
                  <td className="num">{formatDiaMes(p.creado_en.slice(0, 10))}</td><td className="num">{formatBs(p.total)}</td><td className="num">{formatBs(p.imputado)}</td>
                  <td className="num"><strong>{formatBs(p.pendiente)}</strong></td><td>{estadoSuelta(p)}</td><td className="mu sm">—</td>
                  <td><Link className="b2 enlace-boton" href={expediente(p.partida_id)}>Ver</Link></td>
                </tr>)}
              </tbody>
            </table></div>}
        </>}
      </>}

      {panel === "PAGOS" && <>
        {!fixture && extra.pagos === null ? <NoDisponible que="Pagos" onRetry={() => void cargar()} /> : <div className="card lista">
          {(extra.pagos ?? []).map((p) => {
            const apps = extra.aplicaciones?.filter((a) => a.pago_id === p.id) ?? [];
            const tono = p.estado === "PROPUESTO" ? "amb" : p.estado === "RECHAZADO" ? "rj" : p.estado === "ANULADO" ? "gr" : "ok";
            const texto = p.estado === "PROPUESTO" ? "Por verificar" : p.estado === "RECHAZADO" ? "Rechazado" : p.estado === "ANULADO" ? "Anulado" : "Confirmado";
            return <div className="fila-pago" key={p.id}>
              <div className="col"><strong className="num">{formatBs(p.monto)} · {nombreMedio(p.medio)}</strong>
                <span className="xs mu">{cuandoFue(p.creado_en)}{apps.length > 0 && ` · aplicado a ${apps.map((a) => referencia(a.partida_id)).join(", ")}`}{p.estado === "RECHAZADO" && p.motivo_rechazo && ` · «${p.motivo_rechazo}»`}</span></div>
              <div className="row"><Pill tono={tono}>{texto}</Pill>{p.estado === "PROPUESTO" && <Link className="b1 enlace-boton" href={`/pagos?pago=${p.id}`}>Revisar</Link>}</div>
            </div>;
          })}
          {(extra.pagos ?? []).length === 0 && <span className="sm mu relleno">Sin pagos registrados.</span>}
        </div>}

        {fallo("Anticipos") ? <NoDisponible que="Anticipos" onRetry={() => void cargar()} /> : anticipos.length > 0 && <>
          <span className="lbl">SALDO A FAVOR Y COMPROBANTES</span>
          <div className="card lista">{anticipos.map((a) => <div className="fila-pago" key={a.pago_id}>
            <div className="col">
              <strong className="num verde">{formatBs(a.saldo_favor)} a favor</strong>
              {a.no_imputar && <span className="pill bg-gr">No imputar</span>}
              <span className="xs mu">Original {formatBs(a.monto)}{a.devuelto_monto && dec(a.devuelto_monto).gt(0) ? ` · Devuelto ${formatBs(a.devuelto_monto)}` : ""}{dec(a.imputado).gt(0) ? ` · ${formatBs(a.imputado)} ya aplicado` : ""}</span>
              <span className="xs mu">{nombreMedio(a.medio)} · recibido {a.fecha_recepcion}{a.referencia && ` · ${a.referencia}`}</span>
              {errorComprobante[a.pago_id] && <span className="error" role="alert">{errorComprobante[a.pago_id]}</span>}
            </div>
            {a.tiene_comprobante && a.comprobante_path
              ? <button type="button" className="lk" onClick={() => void abrirComprobante(a.comprobante_path!)}>{a.comprobante_nombre ?? "Comprobante"}</button>
              : puedeGestionarEvidencia(rol) ? <label className="col"><span className="xs ambar">Sin comprobante</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={subiendoComprobante[a.pago_id]}
                    onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void subirComprobante(a.pago_id, file); }} />
                  {subiendoComprobante[a.pago_id] && <span className="xs mu">Subiendo…</span>}
                </label>
              : <span className="xs ambar">Sin comprobante</span>}
          </div>)}</div>
        </>}
      </>}

      {panel === "CUENTA" && <>
        {errorMovimientos && <NoDisponible que="Movimientos" onRetry={() => void cargar()} />}
        <label className="buscador"><input aria-label="Buscar movimientos" placeholder="Buscar por movimiento, fecha o referencia" value={busquedaMovimiento} onChange={(e) => setBusquedaMovimiento(e.target.value)} /></label>
        {hayMasMovimientos && !errorMovimientos && <button type="button" className="b2" disabled={cargandoMasMovimientos} onClick={() => void cargarMasMovimientos()}>{cargandoMasMovimientos ? "Cargando…" : "Cargar movimientos anteriores"}</button>}
        {!errorMovimientos && (movimientosFiltrados.length === 0 ? <Vacio>{movimientos.length ? "Sin coincidencias." : "Sin movimientos todavía."}</Vacio>
          : <div className="tw"><table className="t">
            <caption className="sr-only">Cuenta corriente de {cliente.nombre}</caption>
            <thead><tr><th scope="col">Fecha</th><th scope="col">Movimiento</th><th scope="col">Cargo</th><th scope="col">Abono</th><th scope="col">Saldo</th></tr></thead>
            <tbody>{movimientosFiltrados.map((m) => <tr key={m.id}>
              <td className="num">{m.fecha_efectiva}</td>
              <td><div className="col"><strong>{NOMBRE_MOVIMIENTO[m.tipo] ?? m.tipo}{m.documento_interno && ` · ${m.documento_interno}`}</strong>{(m.motivo || m.referencia) && <span className="xs mu">{m.motivo ?? m.referencia}</span>}<span className="xs mu">Registrado por {m.creado_por}</span></div></td>
              <td className="num">{dec(m.monto).gt(0) ? formatBs(m.monto) : ""}</td>
              <td className="num verde">{dec(m.monto).lt(0) ? formatBs(dec(m.monto).abs().toFixed(2)) : ""}</td>
              <td className="num"><strong>{formatBs(m.saldo_corrido)}</strong></td>
            </tr>)}</tbody>
          </table></div>)}
        <p className="sm mu">Solo movimientos confirmados. Un pago por verificar aparece aquí cuando se confirma.</p>
      </>}

      {panel === "DOCUMENTOS" && <>
        {categoria && <div className="regla">{REGLA_RESPALDO[categoria]}</div>}
        {!fixture && (extra.pedidos === null || extra.respaldo === null) ? <NoDisponible que="Documentos" onRetry={() => void cargar()} />
          : conDocumentos.length === 0 ? <Vacio>Los documentos aparecen cuando un pedido se despacha.</Vacio>
          : <div className="card lista">{conDocumentos.map((f) => {
              const faltan = extra.requisitos?.get(f.id)?.filter((r) => r.estado === "falta").map((r) => r.etiqueta) ?? [];
              const linea = f.resumen?.completo ? "Respaldo completo" : faltan.length ? `Falta: ${queFalta(faltan)}` : f.resumen?.espera_pago ? "Solo falta el comprobante, llega con el pago" : textoRespaldo(false, true, f.resumen);
              return <div className="fila-pago" key={f.id}>
                <div className="col crece"><strong>{f.numero}</strong><span className="xs mu">{linea}</span></div>
                <div className="col avance"><span className="sm">{f.docs}</span><Barra porcentaje={f.resumen?.total ? Math.round((f.resumen.cumplidos / f.resumen.total) * 100) : 0} /></div>
                <button type="button" className="b2" onClick={() => setVentana({ tipo: "docs", id: f.id })}>Abrir</button>
              </div>;
            })}</div>}
        {frenadas.length > 0 && <>
          <span className="lbl">PENDIENTES DEL EXPEDIENTE</span>
          <div className="card lista">{frenadas.map((p) => <div className="fila-pago" key={p.partida_id}>
            <div className="col crece"><strong>{p.documento_interno} · {formatBs(p.saldo_partida)}</strong><span className="xs mu">{p.frente ?? "Sin frente"} · {plural(p.dias, "día", "días")} {p.dias_concepto}{p.habilitantes_detalle && ` · falta ${p.habilitantes_detalle}`}</span></div>
            <Link className="b2 enlace-boton" href={expediente(p.partida_id)}>Ver expediente</Link>
          </div>)}</div>
        </>}
      </>}

      {panel === "DATOS" && <div className="card ficha-datos">
        <div className="col"><span className="xs mu">Categoría</span><strong>{nombreCategoria(cliente.categoria)}</strong></div>
        <div className="col"><span className="xs mu">NIT</span><strong>{cliente.nit ?? "Sin registrar"}</strong></div>
        <div className="col"><span className="xs mu">Teléfono</span><strong>{extra.contacto?.telefono || "Sin registrar"}</strong></div>
        <div className="col"><span className="xs mu">Sector</span><strong>{credito ? (credito.sector === "PUBLICO" ? "Público" : "Privado") : "No disponible"}</strong></div>
        <div className="col"><span className="xs mu">Límite de crédito</span><strong className="num">{textoLimite}</strong></div>
        <div className="col"><span className="xs mu">Plazo</span><strong>{plazo}</strong></div>
        {!fixture && <div className="row ancho">
          {rol === "gerente" && credito && <button type="button" className="b2" onClick={() => setVentana({ tipo: "credito" })}>Editar crédito</button>}
          <Link className="b2 enlace-boton" href={`/clientes/${clienteId}/editar`}>Editar ficha</Link>
          {rol === "admin" && !tieneApertura && <Link className="b2 enlace-boton" href={`/apertura/${clienteId}`}>Cargar apertura</Link>}
        </div>}
      </div>}
    </section>

    {ventana?.tipo === "nota" && <VentanaNotaCredito supabase={supabase} cliente={{ id: clienteId, nombre: cliente.nombre }} onClose={() => setVentana(null)} onCambio={recargar} />}
    {ventana?.tipo === "credito" && credito && <VentanaCredito supabase={supabase} cliente={{ id: clienteId, nombre: cliente.nombre }} credito={credito} onClose={() => setVentana(null)} onCambio={recargar} />}
    {ventana?.tipo === "pedido" && seleccion && <HojaPedido key={seleccion.id} fila={seleccion} rol={rol} supabase={supabase} onClose={() => setVentana(null)} onDocumentos={() => setVentana({ tipo: "docs", id: seleccion.id })} onCambio={recargar} />}
    {ventana?.tipo === "docs" && seleccion && <VentanaDocumentos key={`d${seleccion.id}`} pedido={seleccion} rol={rol} supabase={supabase} onClose={() => setVentana(null)} onCambio={recargar} />}
  </div>;
}
