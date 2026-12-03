"use client";

import { useState } from "react";
import { CATEGORIA_TXT, REGLA_RESPALDO, type Categoria } from "@/lib/cobros";
import { estadoLista, porcentajeRespaldo } from "@/lib/documentos";
import { coincide, filasDespachadas, type FilaPedido } from "@/lib/filas-cobros";
import { useCobros } from "@/lib/use-cobros";
import { VentanaDocumentos } from "./VentanaDocumentos";
import { Barra, Buscador, Cargando, NoDisponible, Pill, useCompacto, Vacio } from "./ui";

const FILTROS = [["incompletos", "Incompletos"], ["completos", "Completos"], ["todos", "Todos"]] as const;
type Filtro = (typeof FILTROS)[number][0];
const PAGINA = 100;

export function PantallaDocumentos() {
  const compacto = useCompacto();
  const [filtro, setFiltro] = useState<Filtro>("incompletos");
  const [categoria, setCategoria] = useState<Categoria | "todos">("todos");
  const [q, setQ] = useState("");
  const [visibles, setVisibles] = useState(PAGINA);
  // La ventana guarda la fila al abrirse: no se cierra si el pedido cambia de filtro al completarse.
  const [abierto, setAbierto] = useState<FilaPedido | null>(null);
  const { datos, cargando, recargar, supabase } = useCobros(abierto !== null);

  const todas = filasDespachadas(datos);
  const filas = todas?.filter((f) => {
    if (!f.resumen) return false;
    if (filtro !== "todos" && f.resumen.completo !== (filtro === "completos")) return false;
    return (categoria === "todos" || f.categoria === categoria) && coincide(q, f.numero, f.cliente);
  }).sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));

  const boton = (f: FilaPedido) => <button type="button" className="b1" onClick={() => setAbierto(f)}>Abrir</button>;
  const estado = (f: FilaPedido) => { const e = estadoLista(f.resumen!); return <Pill tono={e.tono}>{e.texto}</Pill>; };
  const avance = (f: FilaPedido) => <div className="col"><span className="sm num">{f.resumen!.cumplidos} de {f.resumen!.total}</span><Barra porcentaje={porcentajeRespaldo(f.resumen!)} /></div>;

  return <div className="pantalla">
    <header className="col solo-escritorio"><h1 className="h1">Documentos</h1><span className="mu">El respaldo de cada pedido despachado, según su tipo de cliente</span></header>
    <Buscador valor={q} onChange={(v) => { setQ(v); setVisibles(PAGINA); }} etiqueta="Buscar pedido o cliente" />
    <div className="row">{FILTROS.map(([k, l]) => <button type="button" key={k} aria-pressed={filtro === k} className={`chip ${filtro === k ? "on" : ""}`} onClick={() => { setFiltro(k); setVisibles(PAGINA); }}>{l}</button>)}</div>
    <div className="row">{(["todos", "institucional", "corporativo", "mayoreo"] as const).map((c) =>
      <button type="button" key={c} aria-pressed={categoria === c} className={`chip ${categoria === c ? "on" : ""}`} onClick={() => { setCategoria(c); setVisibles(PAGINA); }}>{c === "todos" ? "Todas las categorías" : CATEGORIA_TXT[c]}</button>)}</div>
    {categoria !== "todos" && <div className="regla">{REGLA_RESPALDO[categoria]}</div>}

    {cargando ? <Cargando texto="Consultando documentos…" />
      : !filas ? <NoDisponible que="Documentos" onRetry={() => void recargar()} />
      : filas.length === 0 ? <Vacio>No hay pedidos en este filtro.</Vacio>
      : <>
        {compacto ? filas.slice(0, visibles).map((f) => <article className="card tarjeta" key={f.id}>
          <div className="row entre nowrap"><div className="col"><strong>{f.numero} · {f.cliente}</strong><span className="xs mu">{f.categoriaTxt}</span></div></div>
          <div className="row">{estado(f)}</div>
          {avance(f)}
          {boton(f)}
        </article>)
        : <div className="tw"><table className="t">
          <thead><tr><th>Pedido</th><th>Cliente</th><th>Tipo</th><th>Estado del respaldo</th><th>Avance</th><th><span className="sr-only">Abrir</span></th></tr></thead>
          <tbody>{filas.slice(0, visibles).map((f) => <tr key={f.id}>
            <td><strong>{f.numero}</strong></td>
            <td>{f.cliente}</td>
            <td><Pill tono="az">{f.categoriaTxt}</Pill></td>
            <td>{estado(f)}</td>
            <td className="avance">{avance(f)}</td>
            <td>{boton(f)}</td>
          </tr>)}</tbody>
        </table></div>}
        <div className="row entre"><span className="xs mu">{Math.min(visibles, filas.length)} de {filas.length} pedidos</span>
          {filas.length > visibles && <button type="button" className="b2" onClick={() => setVisibles(visibles + PAGINA)}>Mostrar más</button>}</div>
      </>}

    {abierto && <VentanaDocumentos key={abierto.id} pedido={abierto} rol={datos.rol} supabase={supabase} onClose={() => setAbierto(null)} onCambio={recargar} />}
  </div>;
}
