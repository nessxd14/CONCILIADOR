"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CATEGORIA_TXT, mensajeError, nombreMedio, PASOS, plural, REGLA_RESPALDO, sumar, textoBanner, textoPaso,
  chipSeguimiento, horaLaPaz, type Categoria,
} from "@/lib/cobros";
import {
  coincide, filaPedido, filasDeudas, filasDocumentos, indices, pedidosDelPeriodo, type FilaPedido, type Periodo,
} from "@/lib/filas-cobros";
import { formatBs } from "@/lib/money";
import { puedeConfirmarPagos } from "@/lib/roles";
import { confirmadosHoy, pagosPorVerificar, useCobros, type Cobros } from "@/lib/use-cobros";
import { Barra, Buscador, Cargando, Etiqueta, NoDisponible, Pill, useAviso, useCompacto, Vacio } from "./ui";
import { ControlesSeguimiento } from "./Seguimiento";
import { HojaPedido, marcarRevisado } from "./HojaPedido";
import { VentanaDocumentos } from "./VentanaDocumentos";

export type Pestana = "actividad" | "deudas" | "documentos";

export const fechaLarga = () => {
  const t = new Intl.DateTimeFormat("es-BO", { weekday: "long", day: "numeric", month: "long", timeZone: "America/La_Paz" }).format(new Date()).replace(",", "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Las cuatro tarjetas de Pedidos y de Resumen. */
export function Indicadores({ datos, onIr, onRetry }: { datos: Cobros; onIr: (destino: "deudas" | "pagos" | "actividad" | "documentos") => void; onRetry: () => void }) {
  const deudores = datos.clientes?.filter((c) => Number(c.saldo_confirmado) > 0) ?? null;
  const pend = pagosPorVerificar(datos);
  const hoy = confirmadosHoy(datos);
  const docs = filasDocumentos(datos);
  const tarjetas = [
    { clave: "deudas", titulo: "Nos deben", valor: deudores && formatBs(sumar(deudores.map((c) => c.saldo_confirmado))), nota: deudores && `${plural(deudores.length, "cliente", "clientes")} · confirmado`, aviso: false },
    { clave: "pagos", titulo: "Pagos por verificar", valor: pend && formatBs(sumar(pend.map((p) => p.monto))), nota: pend && (pend.length ? `${plural(pend.length, "pago", "pagos")} · todavía no bajan la deuda` : "nada pendiente"), aviso: Boolean(pend?.length) },
    { clave: "actividad", titulo: "Cobrado hoy", valor: hoy && formatBs(sumar(hoy.map((p) => p.monto))), nota: hoy && plural(hoy.length, "cobro confirmado", "cobros confirmados"), aviso: false },
    { clave: "documentos", titulo: "Documentos pendientes", valor: docs && plural(docs.length, "pedido", "pedidos"), nota: docs && "respaldo incompleto", aviso: false },
  ] as const;
  return <section className="indicadores" aria-label="Resumen">
    {tarjetas.map((t) => <button type="button" key={t.clave} className={`kp ${t.aviso ? "warn" : ""}`} onClick={() => (t.valor === null ? onRetry() : onIr(t.clave))}>
      <span className="sm">{t.titulo}</span>
      <span className="num kp-valor">{t.valor ?? "No disponible"}</span>
      <span className="xs mu">{t.nota ?? "Reintentar"}</span>
    </button>)}
  </section>;
}

function Puntos({ fila }: { fila: FilaPedido }) {
  return <div className="proceso" role="img" aria-label={textoPaso(fila.paso, fila.anulado)}>
    <span className="linea" /><span className="linea hecha" style={{ width: fila.anulado || fila.paso < 2 ? 0 : (fila.paso - 1) * 60 }} />
    {PASOS.map((p, i) => {
      const hecho = !fila.anulado && i < fila.paso;
      return <span key={p} className={`dot ${hecho ? "dot-ok" : ""} ${fila.anulado ? "dot-x" : ""}`}>{hecho ? "✓" : ""}</span>;
    })}
  </div>;
}

export function PantallaPedidos({ inicial = "actividad" }: { inicial?: Pestana }) {
  const router = useRouter();
  const avisar = useAviso();
  const compacto = useCompacto();
  const [pestana, setPestana] = useState<Pestana>(inicial);
  const [periodo, setPeriodo] = useState<Periodo>("hoy");
  const [q, setQ] = useState("");
  const [categoria, setCategoria] = useState<Categoria | "todos">("todos");
  const [hoja, setHoja] = useState<{ tipo: "pedido" | "docs"; id: number } | null>(null);
  const { datos, cargando, recargar, supabase } = useCobros(hoja !== null);

  const ix = indices(datos);
  const actividad = datos.pedidos && pedidosDelPeriodo(datos.pedidos, periodo, datos.hoy).map((p) => filaPedido(p, datos, ix))
    .filter((f) => coincide(q, f.numero, f.cliente));
  const todasDeudas = filasDeudas(datos, ix);
  const deudas = todasDeudas && todasDeudas.filter((f) => coincide(q, f.cliente));
  const todosDocs = filasDocumentos(datos, ix);
  const docs = todosDocs && todosDocs.filter((f) => (categoria === "todos" || f.categoria === categoria) && coincide(q, f.numero, f.cliente));
  const pend = pagosPorVerificar(datos);
  const entro = confirmadosHoy(datos);

  const cobros = datos.seguimiento && todasDeudas ? todasDeudas.filter((f) => chipSeguimiento(f.seguimiento).chip?.texto === "Cobrar hoy").length : null;
  const banner = textoBanner(datos.nombre, { pagos: pend?.length ?? null, cobros, documentos: todosDocs?.length ?? null });

  const irCliente = (id: number | null) => { if (id != null) router.push(`/clientes/${id}`); };
  const irPago = (id: number | null) => router.push(id != null ? `/pagos?pago=${id}` : "/pagos");
  const nombreCliente = (id: number, nombre: string) => ({ id, nombre });

  async function revisar(f: FilaPedido) {
    try {
      await marcarRevisado(supabase, f.id);
      avisar(`${f.numero} marcado como revisado`);
      await recargar();
    } catch (e) { avisar(mensajeError(e)); }
  }

  const seleccion = hoja && datos.pedidos?.find((p) => p.id === hoja.id);
  const filaSel = seleccion ? filaPedido(seleccion, datos, ix) : null;
  const qNota = q.trim() ? ` para «${q.trim()}»` : "";

  const accion = (f: FilaPedido) => {
    if (f.anulado) return <span className="sm mu">Queda en el historial</span>;
    if (f.revisadoPor) return <span className="gestionado">✓ Revisado por {f.revisadoPor}</span>;
    if (f.falta !== null && Number(f.falta) > 0) return <button type="button" className="b1" disabled={f.clienteId == null} onClick={() => irCliente(f.clienteId)}>Gestionar cobro</button>;
    if (!puedeConfirmarPagos(datos.rol) || datos.revisiones === null) return null;
    return <button type="button" className="b2" onClick={() => void revisar(f)}>Marcar revisado</button>;
  };
  const enlaceDocs = (f: FilaPedido) => f.despachado
    ? <button type="button" className={`lk ${f.resumen?.completo ? "docs-ok" : "docs-falta"}`} onClick={() => setHoja({ tipo: "docs", id: f.id })}>{f.docs}</button>
    : <span className="sm mu">{f.docs}</span>;

  const tabs: { id: Pestana; largo: string; corto: string; n: number | null }[] = [
    { id: "actividad", largo: periodo === "hoy" ? "Actividad de hoy" : "Actividad", corto: "Hoy", n: actividad?.length ?? null },
    { id: "deudas", largo: "Deudas pendientes", corto: "Deudas", n: todasDeudas?.length ?? null },
    { id: "documentos", largo: "Documentos pendientes", corto: "Docs", n: todosDocs?.length ?? null },
  ];

  return <div className="pantalla">
    {!compacto && <header className="col"><span className="sm mu">{fechaLarga()}</span><h1 className="h1">Pedidos y deudas</h1><span className="mu">Lo de hoy y lo que tienes que atender</span></header>}
    <Buscador valor={q} onChange={setQ} etiqueta="Buscar pedido o cliente" />

    {cargando ? <Cargando texto="Consultando la cartera…" /> : <>
      <section className="banner" aria-label="Lo pendiente de hoy">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFD98A" strokeWidth="1.8" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20.5a2 2 0 0 0 4 0" /></svg>
        <p>{banner.texto}</p>
        {banner.boton && <button type="button" className="b2" onClick={() => {
          if (banner.boton === "Revisar pagos") irPago(pend?.[0]?.id ?? null);
          else setPestana(banner.boton === "Ver cobros" ? "deudas" : "documentos");
        }}>{banner.boton}</button>}
      </section>

      {datos.error && <NoDisponible que="Cartera" onRetry={() => void recargar()} />}
      <Indicadores datos={datos} onRetry={() => void recargar()} onIr={(d) => {
        if (d === "pagos") irPago(pend?.[0]?.id ?? null);
        else { setPestana(d); if (d === "actividad") setPeriodo("hoy"); }
      }} />

      <div className="pestanas">
        <div role="tablist" aria-label="Vistas" className="pestanas-lista">
          {tabs.map((t) => <button type="button" role="tab" key={t.id} id={`tab-${t.id}`} aria-selected={pestana === t.id} className={`tab ${pestana === t.id ? "on" : ""}`} onClick={() => setPestana(t.id)}>
            {compacto ? t.corto : t.largo}<span className="cnt">{t.n ?? "—"}</span>
          </button>)}
        </div>
        {pestana === "actividad" && <div className="row periodo">
          <span className="xs mu">Período</span>
          <div className="segmentos">{([["hoy", "Hoy"], ["7", "7 días"], ["30", "30 días"]] as const).map(([k, l]) =>
            <button type="button" key={k} aria-pressed={periodo === k} className={`pp ${periodo === k ? "on" : ""}`} onClick={() => setPeriodo(k)}>{l}</button>)}</div>
        </div>}
      </div>

      {pestana === "actividad" && (actividad === null ? <NoDisponible que="Pedidos" onRetry={() => void recargar()} />
        : actividad.length === 0 ? <Vacio>No hay pedidos en este período{qNota}.</Vacio>
        : compacto ? actividad.map((f) => <article className="card tarjeta" key={f.id}>
            <div className="row entre nowrap">
              <div className="col"><button type="button" className={`lk fuerte ${f.anulado ? "tachado" : ""}`} onClick={() => setHoja({ tipo: "pedido", id: f.id })}>{f.numero} · {f.cliente}</button><span className="xs mu">{textoPaso(f.paso, f.anulado)} · {f.hora}</span></div>
              <Pill tono={f.tono}>{f.estado}</Pill>
            </div>
            <span className="sm num">{f.detalle}</span>
            <div className="row entre xs mu"><span>Deuda del cliente: <strong className="num tinta">{f.deuda === null ? "—" : formatBs(f.deuda)}</strong></span><span>Docs: {f.docs}</span></div>
            <div className="acciones">{accion(f)}{f.despachado && <button type="button" className="b2" onClick={() => setHoja({ tipo: "docs", id: f.id })}>Documentos</button>}</div>
          </article>)
        : <div className="tw"><table className="t">
            <thead><tr><th>Pedido / cliente</th><th><div className="proceso-cabeza">{PASOS.map((p) => <span key={p}>{p}</span>)}</div></th><th>Este pedido</th><th>Deuda del cliente</th><th>Documentos</th><th>Seguimiento</th></tr></thead>
            <tbody>{actividad.map((f) => <tr key={f.id} className={f.anulado ? "anul" : ""}>
              <td><div className="col">
                <button type="button" className={`lk fuerte ${f.anulado ? "tachado" : ""}`} onClick={() => setHoja({ tipo: "pedido", id: f.id })}>{f.numero}</button>
                <button type="button" className="lk suave" onClick={() => irCliente(f.clienteId)}>{f.cliente}</button>
                <span className="xs mu">{f.hora} · {f.categoriaTxt}</span>
              </div></td>
              <td><Puntos fila={f} /><div className="xs mu">{textoPaso(f.paso, f.anulado)}</div></td>
              <td><div className="col inicio"><Pill tono={f.tono}>{f.estado}</Pill><span className="sm num">{f.detalle}</span></div></td>
              <td><div className="col"><strong className="num">{f.anulado ? "—" : f.deuda === null ? "No disponible" : formatBs(f.deuda)}</strong>
                <span className="xs mu">{f.deuda === null ? "" : Number(f.deuda) <= 0 ? "al día" : f.otros === null ? "" : Number(f.otros) > 0 ? `${formatBs(f.otros)} en otros pedidos` : "solo este pedido"}</span></div></td>
              <td>{enlaceDocs(f)}</td>
              <td>{accion(f)}</td>
            </tr>)}</tbody>
          </table></div>)}

      {pestana === "deudas" && <>
        {deudas === null ? <NoDisponible que="Deudas" onRetry={() => void recargar()} />
          : deudas.length === 0 ? <Vacio>Nadie nos debe{qNota}.</Vacio>
          : <>
            {datos.seguimiento === null && <NoDisponible que="Seguimiento de cobro" onRetry={() => void recargar()} />}
            {compacto ? deudas.map((c) => <article className="card tarjeta" key={c.clienteId}>
                <div className="row entre nowrap">
                  <div className="col"><button type="button" className="lk fuerte" onClick={() => irCliente(c.clienteId)}>{c.cliente}</button><span className="xs mu">{c.nPedidos === null ? "Pedidos no disponibles" : plural(c.nPedidos, "pedido", "pedidos")}{c.dias !== null && ` · hace ${plural(c.dias, "día", "días")}`}</span></div>
                  {chipSeguimiento(c.seguimiento).chip && <Etiqueta tono={chipSeguimiento(c.seguimiento).chip!.tono}>{chipSeguimiento(c.seguimiento).chip!.texto}</Etiqueta>}
                </div>
                <div className="row entre"><span className="sm mu">Nos debe</span><strong className="num cifra">{formatBs(c.debe)}</strong></div>
                {c.hayPorVerificar && <button type="button" className="lk xs ambar" onClick={() => irPago(c.pago)}>{formatBs(c.porVerificar)} por verificar · si se confirma queda {formatBs(c.queda)}</button>}
                <span className="xs mu">{c.docsPendientes === null ? "Documentos no disponibles" : c.docsPendientes ? plural(c.docsPendientes, "pedido con documentos pendientes", "pedidos con documentos pendientes") : "Documentos al día"}</span>
                {datos.seguimiento && <ControlesSeguimiento supabase={supabase} rol={datos.rol} cliente={nombreCliente(c.clienteId, c.cliente)} fila={c.seguimiento} onCambio={recargar} sinChip />}
              </article>)
            : <div className="tw"><table className="t">
                <thead><tr><th>Cliente</th><th>Desde la entrega</th><th>Nos debe</th><th>Pagos por verificar</th><th>Documentos</th><th>Seguimiento</th></tr></thead>
                <tbody>{deudas.map((c) => <tr key={c.clienteId}>
                  <td><div className="col"><button type="button" className="lk fuerte" onClick={() => irCliente(c.clienteId)}>{c.cliente}</button>
                    <span className="xs mu">{c.categoriaTxt} · <button type="button" className="lk xs" onClick={() => irCliente(c.clienteId)}>{c.nPedidos === null ? "Ver pedidos" : c.nPedidos === 1 ? "Ver pedido" : `Ver ${c.nPedidos} pedidos`}</button></span></div></td>
                  <td>{c.dias === null ? "—" : plural(c.dias, "día", "días")}</td>
                  <td><strong className="num cifra">{formatBs(c.debe)}</strong></td>
                  <td><div className="col inicio">
                    <span className={`num ${c.hayPorVerificar ? "ambar" : "mu"}`}>{c.hayPorVerificar ? formatBs(c.porVerificar) : "—"}</span>
                    {c.hayPorVerificar && <><span className="xs mu">si se confirma queda {formatBs(c.queda)}</span><button type="button" className="lk xs" onClick={() => irPago(c.pago)}>Revisar pago</button></>}
                  </div></td>
                  <td><span className="sm">{c.docsPendientes === null ? "No disponible" : c.docsPendientes ? plural(c.docsPendientes, "pedido con documentos pendientes", "pedidos con documentos pendientes") : "Al día"}</span></td>
                  <td>{datos.seguimiento ? <ControlesSeguimiento supabase={supabase} rol={datos.rol} cliente={nombreCliente(c.clienteId, c.cliente)} fila={c.seguimiento} onCambio={recargar} /> : <span className="sm mu">No disponible</span>}</td>
                </tr>)}</tbody>
              </table></div>}
          </>}
        <p className="sm mu">«Ya lo gestioné» guarda tu revisión de hoy; la deuda sigue en la lista hasta que se pague.</p>
      </>}

      {pestana === "documentos" && <>
        <div className="row">{(["todos", "institucional", "corporativo", "mayoreo"] as const).map((c) =>
          <button type="button" key={c} aria-pressed={categoria === c} className={`chip ${categoria === c ? "on" : ""}`} onClick={() => setCategoria(c)}>{c === "todos" ? "Todos" : CATEGORIA_TXT[c]}</button>)}</div>
        <div className="regla">{categoria === "todos" ? "Cada tipo de cliente pide un respaldo distinto. Filtra por tipo para ver su regla." : REGLA_RESPALDO[categoria]}</div>
        {docs === null ? <NoDisponible que="Documentos" onRetry={() => void recargar()} />
          : docs.length === 0 ? <Vacio>No hay pedidos con documentos pendientes en este filtro{qNota}.</Vacio>
          : compacto ? docs.map((f) => <article className="card tarjeta" key={f.id}>
              <div className="row entre nowrap"><div className="col"><button type="button" className="lk fuerte" onClick={() => setHoja({ tipo: "pedido", id: f.id })}>{f.numero} · {f.cliente}</button><span className="xs mu">{f.categoriaTxt} · {f.estado}</span></div><strong>{f.docs}</strong></div>
              <Barra porcentaje={avance(f)} />
              <span className="sm">Falta: {f.faltanTxt}</span>
              {f.resumen?.falta_obligatorio && <Etiqueta tono="rj">Falta lo obligatorio</Etiqueta>}
              <button type="button" className="b1" onClick={() => setHoja({ tipo: "docs", id: f.id })}>Abrir documentos</button>
            </article>)
          : <div className="tw"><table className="t">
              <thead><tr><th>Pedido / cliente</th><th>Este pedido</th><th>Qué falta</th><th>Avance</th><th>Seguimiento</th></tr></thead>
              <tbody>{docs.map((f) => <tr key={f.id}>
                <td><div className="col inicio"><button type="button" className="lk fuerte" onClick={() => setHoja({ tipo: "pedido", id: f.id })}>{f.numero}</button><button type="button" className="lk suave" onClick={() => irCliente(f.clienteId)}>{f.cliente}</button><Pill tono="az">{f.categoriaTxt}</Pill></div></td>
                <td><div className="col inicio"><Pill tono={f.tono}>{f.estado}</Pill><span className="sm num">{f.detalle}</span></div></td>
                <td className="faltan"><span className="sm">{f.faltanTxt}</span></td>
                <td className="avance"><div className="col"><strong>{f.docs}</strong><Barra porcentaje={avance(f)} /></div></td>
                <td><div className="col inicio">{f.resumen?.falta_obligatorio && <Etiqueta tono="rj">Falta lo obligatorio</Etiqueta>}<button type="button" className="b1" onClick={() => setHoja({ tipo: "docs", id: f.id })}>Abrir documentos</button></div></td>
              </tr>)}</tbody>
            </table></div>}
        <p className="sm mu">Cuando un pedido completa su respaldo sale de esta lista y conserva su historial. El comprobante de pago se pide recién cuando el pedido está pagado.</p>
      </>}

      <section className="card entro" aria-label="Lo que entró hoy">
        <strong>Entró hoy</strong>
        {entro === null ? <NoDisponible onRetry={() => void recargar()} />
          : entro.length === 0 ? <span className="mu">Todavía no hay cobros confirmados.</span>
          : entro.map((p) => <span key={p.id} className="entrada"><span className="punto" aria-hidden="true" />{ix.cartera.get(p.cliente_id)?.cliente ?? ix.hermes.get(p.cliente_id)?.nombre ?? `Cliente #${p.cliente_id}`} · {nombreMedio(p.medio)} · <strong className="num">{formatBs(p.monto)}</strong><span className="xs mu">{horaLaPaz(p.confirmado_en!)}</span></span>)}
      </section>
    </>}

    {hoja?.tipo === "pedido" && filaSel && <HojaPedido key={filaSel.id} fila={filaSel} rol={datos.rol} supabase={supabase}
      onClose={() => setHoja(null)} onDocumentos={() => setHoja({ tipo: "docs", id: filaSel.id })} onCambio={recargar} />}
    {hoja?.tipo === "docs" && filaSel && <VentanaDocumentos key={`d${filaSel.id}`} pedido={filaSel} rol={datos.rol} supabase={supabase} onClose={() => setHoja(null)} onCambio={recargar} />}
  </div>;
}

const avance = (f: FilaPedido) => (f.resumen?.total ? Math.round((f.resumen.cumplidos / f.resumen.total) * 100) : 0);
