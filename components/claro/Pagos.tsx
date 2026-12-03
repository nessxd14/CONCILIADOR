"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Decimal from "decimal.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cuandoFue, dec, errorMotivoRechazo, horaLaPaz, mensajeError, MOTIVOS_RECHAZO, nombreMedio, notaRespaldo, plural,
} from "@/lib/cobros";
import { MOTIVOS_ANTICIPO } from "@/lib/destino-pago";
import { numeroPedido } from "@/lib/filas-cobros";
import { formatBs } from "@/lib/money";
import { puedeConfirmarPagos } from "@/lib/roles";
import { abrirArchivo } from "@/lib/uploads";
import { confirmadosHoy, pagosPorVerificar, useCobros, type Cobros, type Pago } from "@/lib/use-cobros";
import { Cargando, Etiqueta, NoDisponible, useAviso, Vacio, Ventana } from "./ui";

type Comprobante = { path: string; nombre: string };

const nombreCliente = (d: Cobros, id: number) =>
  d.clientes?.find((c) => c.cliente_id === id)?.cliente ?? d.clientesHermes?.find((c) => c.id === id)?.nombre ?? `Cliente #${id}`;

function registradoPor(d: Cobros, p: Pago) {
  return d.autores[p.creado_por] ?? (/^[0-9a-f-]{36}$/i.test(p.creado_por) ? "Seller" : p.creado_por.replace(/^pos:/, ""));
}

export function PantallaPagos({ inicial }: { inicial?: number }) {
  const [elegido, setElegido] = useState<number | null>(inicial ?? null);
  const [ventana, setVentana] = useState(false);
  const { datos, cargando, recargar, supabase } = useCobros(ventana);
  useEffect(() => { if (inicial) setElegido(inicial); }, [inicial]);

  const pendientes = pagosPorVerificar(datos);
  const confirmados = confirmadosHoy(datos);
  const rechazados = datos.pagos?.filter((p) => p.estado === "RECHAZADO") ?? null;
  const pago = datos.pagos?.find((p) => p.id === elegido) ?? (elegido === null ? pendientes?.[0] ?? confirmados?.[0] : undefined);

  // En el teléfono el detalle queda debajo de las listas.
  const elegir = (id: number) => {
    setElegido(id);
    if (window.matchMedia?.("(max-width: 767px)").matches) requestAnimationFrame(() => document.querySelector(".pagos-detalle")?.scrollIntoView({ behavior: "smooth" }));
  };
  const boton = (p: Pago) => <button type="button" key={p.id} aria-pressed={pago?.id === p.id} className={`pg ${pago?.id === p.id ? "on" : ""}`} onClick={() => elegir(p.id)}>
    <span className="row entre nowrap"><strong>{nombreCliente(datos, p.cliente_id)}</strong><strong className="num">{formatBs(p.monto)}</strong></span>
    <span className="sm mu">{nombreMedio(p.medio)} · {cuandoFue(p.creado_en, datos.hoy)}</span>
  </button>;
  const linea = (p: Pago, clase: string) => <button type="button" key={p.id} className="linea-pago" onClick={() => elegir(p.id)}>
    <span>{nombreCliente(datos, p.cliente_id)} · {nombreMedio(p.medio)}</span><span className={`num ${clase}`}>{formatBs(p.monto)}</span>
  </button>;

  return <div className="pantalla">
    <header className="col solo-escritorio"><h1 className="h1">Pagos por verificar</h1><span className="mu">Pagos que registraron caja o los vendedores. Bajan la deuda recién cuando los confirmas.</span></header>
    {cargando ? <Cargando texto="Consultando pagos…" />
      : datos.pagos === null ? <NoDisponible que="Pagos" onRetry={() => void recargar()} />
      : <div className="pagos">
        <section aria-label="Lista de pagos" className="col pagos-lista">
          <span className="lbl">POR VERIFICAR · {pendientes!.length}</span>
          {pendientes!.map(boton)}
          {pendientes!.length === 0 && <div className="card todo-verificado">No quedan pagos por verificar.</div>}
          <span className="lbl">CONFIRMADOS HOY · {confirmados!.length}</span>
          <div className="card lista">{confirmados!.length ? confirmados!.map((p) => linea(p, "verde")) : <span className="sm mu relleno">Todavía no hay pagos confirmados hoy.</span>}</div>
          {rechazados!.length > 0 && <><span className="lbl">RECHAZADOS</span><div className="card lista">{rechazados!.map((p) => linea(p, "rojo"))}</div></>}
        </section>
        {pago ? <DetallePago key={pago.id} pago={pago} datos={datos} supabase={supabase} onCambio={recargar} onVentana={setVentana}
          siguiente={pendientes!.find((p) => p.id !== pago.id)?.id ?? null} onSiguiente={setElegido} onFijar={() => setElegido(pago.id)} />
          : <div className="pagos-detalle"><Vacio>{elegido ? "Ese pago ya no está en la lista." : "Selecciona un pago."}</Vacio></div>}
      </div>}
  </div>;
}

function DetallePago({ pago, datos, supabase, onCambio, onVentana, siguiente, onSiguiente, onFijar }: {
  pago: Pago; datos: Cobros; supabase: SupabaseClient<any, any>; onCambio: () => Promise<void>; onVentana: (abierta: boolean) => void;
  siguiente: number | null; onSiguiente: (id: number) => void; onFijar: () => void;
}) {
  const avisar = useAviso();
  const [ventana, setVentana] = useState<"comprobante" | "rechazo" | "aplicar" | null>(null);
  const [comprobante, setComprobante] = useState<Comprobante | null | undefined | "error">(undefined);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pendiente = pago.estado === "PROPUESTO";
  const rechazado = pago.estado === "RECHAZADO";
  const puede = puedeConfirmarPagos(datos.rol);
  const cliente = datos.clientes?.find((c) => c.cliente_id === pago.cliente_id);
  const nombre = nombreCliente(datos, pago.cliente_id);
  const saldo = cliente ? dec(cliente.saldo_confirmado) : null;
  const despues = saldo?.minus(pago.monto) ?? null;
  const nota = pendiente ? notaRespaldo(pago.medio, cliente?.categoria) : null;

  const aplicaciones = datos.aplicaciones?.filter((a) => a.pago_id === pago.id) ?? null;
  const partida = (id: number) => datos.partidas?.find((p) => p.partida_id === id);
  const etiquetaPartida = (id: number) => {
    const p = partida(id);
    const pedido = p?.pedido_id != null ? datos.pedidos?.find((x) => x.id === p.pedido_id) : undefined;
    return pedido ? numeroPedido(pedido) : p?.referencia ?? p?.documento_interno ?? `Partida #${id}`;
  };
  const pendienteCliente = datos.partidas === null ? null
    : datos.partidas.filter((p) => p.cliente_id === pago.cliente_id && p.estado === "ABIERTA").reduce((t, p) => t.plus(p.pendiente), new Decimal(0));

  useEffect(() => { onVentana(ventana !== null); return () => onVentana(false); }, [ventana, onVentana]);
  useEffect(() => {
    let activo = true;
    void (async () => {
      try {
        if (pago.evidencia_id) {
          const { data, error } = await supabase.from("evidencia").select("storage_path, nombre_original").eq("id", pago.evidencia_id).maybeSingle();
          if (error) throw error;
          if (activo) setComprobante(data ? { path: data.storage_path as string, nombre: (data.nombre_original as string) ?? "Comprobante" } : null);
        } else {
          const { data, error } = await supabase.from("v_anticipo_cliente").select("comprobante_path, comprobante_nombre").eq("pago_id", pago.id).maybeSingle();
          if (error) throw error;
          if (activo) setComprobante(data?.comprobante_path ? { path: data.comprobante_path as string, nombre: (data.comprobante_nombre as string) ?? "Comprobante" } : null);
        }
      } catch { if (activo) setComprobante("error"); }
    })();
    return () => { activo = false; };
  }, [pago.id, pago.evidencia_id, supabase]);

  async function ejecutar(rpc: string, args: Record<string, unknown>, mensaje: string) {
    setOcupado(true); setError(null);
    // El pago sigue en pantalla aunque cambie de lista.
    onFijar();
    try {
      const res = await supabase.rpc(rpc, args);
      if (res.error) throw res.error;
      avisar(mensaje);
      await onCambio();
    } catch (e) { setError(mensajeError(e)); }
    finally { setOcupado(false); }
  }

  return <section aria-label="Detalle del pago" className="card pagos-detalle">
    <div className="row entre inicio-vertical">
      <div className="col">
        <span className="sm mu">{nombreMedio(pago.medio)} · registrado por {registradoPor(datos, pago)} · {cuandoFue(pago.creado_en, datos.hoy)}</span>
        <Link className="cliente-grande" href={`/clientes/${pago.cliente_id}`}>{nombre}</Link>
        {pago.referencia && <span className="xs mu">Referencia: {pago.referencia}</span>}
      </div>
      <div className="col fin">
        <Etiqueta tono={pendiente ? "amb" : rechazado ? "rj" : "ok"}>{pendiente ? "Por verificar" : rechazado ? "Rechazado" : "Confirmado"}</Etiqueta>
        <span className="num monto-grande">{formatBs(pago.monto)}</span>
      </div>
    </div>

    <div className="row estirado">
      <button type="button" className="comprobante" disabled={!comprobante || comprobante === "error"} onClick={() => setVentana("comprobante")}>
        <span>{comprobante === undefined ? "Consultando comprobante…" : comprobante === "error" ? "Comprobante no disponible" : comprobante === null ? "Sin comprobante en Hermes" : comprobante.nombre}</span>
        {comprobante && comprobante !== "error" && <span className="ver">Ver en grande</span>}
      </button>
      <div className="col aplica">
        <span className="campo">Se aplica a</span>
        {pago.no_imputar ? <div className="destino col">
          <strong className="sm">Anticipo, no se aplica a pedidos</strong>
          <span className="xs mu">{pago.anticipo_motivo ? MOTIVOS_ANTICIPO[pago.anticipo_motivo] ?? pago.anticipo_motivo : "Sin motivo registrado"}{pago.anticipo_detalle && ` · ${pago.anticipo_detalle}`}</span>
        </div>
          : aplicaciones === null ? <div className="destino"><span className="sm mu">No disponible</span></div>
          : aplicaciones.length === 0 ? <div className="destino"><span className="sm mu">{pendiente ? "Se repartirá por antigüedad al confirmar" : "Sin reparto a pedidos"}</span></div>
          : aplicaciones.map((a) => {
            const p = partida(a.partida_id);
            const queda = p ? dec(p.pendiente).minus(a.monto) : null;
            return <div className="destino row entre nowrap" key={a.partida_id}>
              <div className="col"><strong>{etiquetaPartida(a.partida_id)}</strong>
                <span className="xs mu">{pendiente
                  ? queda === null ? "" : queda.lte(0) ? "lo salda por completo" : `pago parcial · le quedará ${formatBs(queda.toFixed(2))}`
                  : p ? `falta ${formatBs(p.pendiente)} en este pedido` : ""}</span></div>
              <strong className="num">{formatBs(a.monto)}</strong>
            </div>;
          })}
        {pendiente && puede && !pago.no_imputar && <button type="button" className="lk" disabled={datos.partidas === null || ocupado} onClick={() => setVentana("aplicar")}>Cambiar a qué pedido se aplica</button>}
        {nota && <span className="xs mu">{nota}</span>}
      </div>
    </div>

    {pendiente && pago.no_imputar && pendienteCliente?.gt(0) && <p className="error" role="alert">Este cliente tiene pedidos pendientes por {formatBs(pendienteCliente.toFixed(2))}. Si este dinero es por esos pedidos, no lo confirmes como anticipo.</p>}

    {pendiente && <>
      <div className="tira">
        <div className="col"><span className="xs mu">Nos debe hoy</span><strong className="num">{saldo ? formatBs(saldo.toFixed(2)) : "No disponible"}</strong></div>
        <div className="col"><span className="xs mu">Este pago</span><strong className="num verde">− {formatBs(pago.monto)}</strong></div>
        <div className="col azul"><span className="xs">Si lo confirmas, queda</span>
          <strong className="num">{despues ? formatBs(Decimal.max(0, despues).toFixed(2)) : "No disponible"}</strong>
          {despues?.lt(0) && <span className="xs">{formatBs(despues.abs().toFixed(2))} a favor</span>}</div>
      </div>
      {puede ? <div className="row fin-fila">
        <button type="button" className="b2" disabled={ocupado} onClick={() => setVentana("rechazo")}>Rechazar con motivo</button>
        <button type="button" className="b1" disabled={ocupado} onClick={() => void ejecutar("confirmar_pago", { p_pago_id: pago.id, p_usuario: datos.usuario }, `Pago confirmado: la deuda de ${nombre} bajó ${formatBs(pago.monto)}`)}>
          {ocupado ? "Guardando…" : "Confirmar pago"}</button>
      </div> : <span className="sm mu">Confirmar o rechazar corresponde a gerencia.</span>}
    </>}

    {!pendiente && !rechazado && <div role="status" className="resultado ok">
      <span>✓ Confirmado{pago.confirmado_en && ` a las ${horaLaPaz(pago.confirmado_en)}`}.{saldo && ` La deuda de ${nombre} ahora es ${formatBs(saldo.toFixed(2))}.`}</span>
      {siguiente !== null && <button type="button" className="b1" onClick={() => onSiguiente(siguiente)}>Siguiente pago</button>}
    </div>}
    {rechazado && <div role="status" className="resultado rj">
      <span>Rechazado: «{pago.motivo_rechazo ?? "sin motivo registrado"}».</span>
      {puede && <button type="button" className="b2" disabled={ocupado} onClick={() => void ejecutar("reabrir_pago_rechazado", { p_pago_id: pago.id }, "El pago vuelve a la lista por verificar")}>Volver a revisar</button>}
    </div>}
    {error && <span role="alert" className="error">{error}</span>}

    {ventana === "comprobante" && comprobante && comprobante !== "error" && <VisorComprobante supabase={supabase} comprobante={comprobante}
      subtitulo={`${nombre} · ${nombreMedio(pago.medio)} · ${formatBs(pago.monto)}`} onClose={() => setVentana(null)} />}
    {ventana === "rechazo" && <VentanaRechazo subtitulo={`${nombre} · ${formatBs(pago.monto)} · ${nombreMedio(pago.medio)}`} onClose={() => setVentana(null)}
      onRechazar={async (motivo) => {
        onFijar();
        const res = await supabase.rpc("rechazar_pago", { p_pago_id: pago.id, p_motivo: motivo });
        if (res.error) throw res.error;
        setVentana(null);
        avisar("Pago rechazado. La deuda no cambia.");
        await onCambio();
      }} />}
    {ventana === "aplicar" && <VentanaAplicar pago={pago} datos={datos} actual={aplicaciones?.[0]?.partida_id ?? null} etiqueta={etiquetaPartida}
      subtitulo={`${nombre} · ${formatBs(pago.monto)}`} onClose={() => setVentana(null)}
      onGuardar={async (partidaId, monto) => {
        onFijar();
        const res = await supabase.rpc("imputar_pago", { p_pago_id: pago.id, p_aplicaciones: [{ partida_id: partidaId, monto }], p_usuario: datos.usuario });
        if (res.error) throw res.error;
        setVentana(null);
        avisar(`El pago ahora se aplica a ${etiquetaPartida(partidaId)}`);
        await onCambio();
      }} />}
  </section>;
}

function VisorComprobante({ supabase, comprobante, subtitulo, onClose }: { supabase: SupabaseClient<any, any>; comprobante: Comprobante; subtitulo: string; onClose: () => void }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let activo = true;
    setUrl(undefined);
    abrirArchivo(supabase, comprobante.path).then((u) => { if (activo) setUrl(u); }).catch(() => { if (activo) setUrl(null); });
    return () => { activo = false; };
  }, [supabase, comprobante.path, intento]);
  const pdf = /\.pdf$/i.test(comprobante.path);
  return <Ventana titulo="Comprobante" subtitulo={subtitulo} onClose={onClose} botones={<button type="button" className="b1" onClick={onClose}>Cerrar</button>}>
    {url === undefined && <span className="sm mu" role="status">Abriendo comprobante…</span>}
    {url === null && <NoDisponible que="Comprobante" onRetry={() => setIntento((n) => n + 1)} />}
    {url && (pdf ? <iframe className="visor" src={url} title={comprobante.nombre} /> : <img className="visor" src={url} alt={`Comprobante ${comprobante.nombre}`} />)}
    {url && <a href={url} target="_blank" rel="noopener noreferrer">Abrir en otra pestaña</a>}
  </Ventana>;
}

export function VentanaRechazo({ subtitulo, onClose, onRechazar }: { subtitulo: string; onClose: () => void; onRechazar: (motivo: string) => Promise<void> }) {
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  async function rechazar() {
    const invalido = errorMotivoRechazo(motivo);
    if (invalido) { setError(invalido); return; }
    setGuardando(true); setError(null);
    try { await onRechazar(motivo.trim()); }
    catch (e) { setError(mensajeError(e)); setGuardando(false); }
  }
  return <Ventana titulo="Rechazar pago" subtitulo={subtitulo} onClose={onClose} botones={<>
    <button type="button" className="b2" onClick={onClose}>Cancelar</button>
    <button type="button" className="bd" disabled={guardando} onClick={() => void rechazar()}>Rechazar pago</button>
  </>}>
    <span className="sm mu">El pago no baja la deuda y el motivo queda registrado.</span>
    <div className="row">{MOTIVOS_RECHAZO.map((m) => <button type="button" key={m} aria-pressed={motivo === m} className={`chip ${motivo === m ? "on" : ""}`} onClick={() => { setMotivo(m); setError(null); }}>{m}</button>)}</div>
    <label className="col"><span className="campo">Motivo</span><textarea className="in" value={motivo} maxLength={300} onChange={(e) => { setMotivo(e.target.value); setError(null); }} placeholder="Escribe el motivo" /></label>
    {error && <span role="alert" className="error">{error}</span>}
  </Ventana>;
}

function VentanaAplicar({ pago, datos, actual, etiqueta, subtitulo, onClose, onGuardar }: {
  pago: Pago; datos: Cobros; actual: number | null; etiqueta: (id: number) => string; subtitulo: string;
  onClose: () => void; onGuardar: (partidaId: number, monto: string) => Promise<void>;
}) {
  const opciones = (datos.partidas ?? []).filter((p) => p.cliente_id === pago.cliente_id && p.estado === "ABIERTA" && dec(p.pendiente).gt(0))
    .sort((a, b) => a.creado_en.localeCompare(b.creado_en));
  const [elegida, setElegida] = useState<number | null>(actual);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const partida = opciones.find((p) => p.partida_id === elegida);
  const monto = partida ? Decimal.min(pago.monto, partida.pendiente) : null;
  const sobra = monto ? dec(pago.monto).minus(monto) : null;
  const repartos = datos.aplicaciones?.filter((a) => a.pago_id === pago.id).length ?? 0;

  async function guardar() {
    if (!partida || !monto) { setError("Elige un pedido"); return; }
    setGuardando(true); setError(null);
    try { await onGuardar(partida.partida_id, monto.toFixed(2)); }
    catch (e) { setError(mensajeError(e)); setGuardando(false); }
  }

  return <Ventana titulo="A qué pedido se aplica" subtitulo={subtitulo} onClose={onClose} botones={<>
    <button type="button" className="b2" onClick={onClose}>Cancelar</button>
    <button type="button" className="b1" disabled={guardando} onClick={() => void guardar()}>Guardar</button>
  </>}>
    <span className="sm mu">Elige el pedido que paga este dinero.</span>
    {repartos > 1 && <span className="xs ambar">Hoy está repartido en {plural(repartos, "pedido", "pedidos")}; al guardar queda solo en el que elijas.</span>}
    {opciones.length === 0 && <span className="sm mu">Este cliente no tiene pedidos con saldo.</span>}
    {opciones.map((p) => <button type="button" key={p.partida_id} aria-pressed={elegida === p.partida_id} className={`pg ${elegida === p.partida_id ? "on" : ""}`} onClick={() => { setElegida(p.partida_id); setError(null); }}>
      <span className="row entre"><strong>{etiqueta(p.partida_id)}</strong><span className="num">falta {formatBs(p.pendiente)}</span></span>
    </button>)}
    {sobra?.gt(0) && <span className="xs mu">Sobran {formatBs(sobra.toFixed(2))}, que quedarán a favor del cliente.</span>}
    {error && <span role="alert" className="error">{error}</span>}
  </Ventana>;
}
