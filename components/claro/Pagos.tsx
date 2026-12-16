"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Decimal from "decimal.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cuandoFue, dec, errorMotivoRechazo, horaLaPaz, mensajeError, MOTIVOS_RECHAZO, nombreMedio, notaRespaldo, plural,
} from "@/lib/cobros";
import { MOTIVOS_ANTICIPO } from "@/lib/destino-pago";
import { numeroPedido } from "@/lib/filas-cobros";
import { formatBs } from "@/lib/money";
import { puedeConfirmarPagos, puedeGestionarEvidencia } from "@/lib/roles";
import {
  COMPROBANTE_OPCIONES, ESTADO_PAGO_OPCIONES, FILTROS_PAGOS_INICIALES, filtrarPagos, filtrosActivos, filtrosAParams, filtrosDesdeParams, ORDEN_PAGOS_OPCIONES, ordenarPagos,
  PERIODO_OPCIONES, type ComprobanteFiltro, type EstadoPagoFiltro, type FiltrosPagos, type OrdenPagos, type PeriodoConfirmados,
} from "@/lib/pagos-filtros";
import { abrirArchivo, MIME_PERMITIDOS, subirEvidencia, validarArchivo } from "@/lib/uploads";
import { useCobros, type Cobros, type Pago } from "@/lib/use-cobros";
import { Buscador, Cargando, Etiqueta, NoDisponible, useAviso, Vacio, Ventana } from "./ui";

type Comprobante = { path: string; nombre: string };

const nombreCliente = (d: Cobros, id: number) =>
  d.clientes?.find((c) => c.cliente_id === id)?.cliente ?? d.clientesHermes?.find((c) => c.id === id)?.nombre ?? `Cliente #${id}`;

function registradoPor(d: Cobros, p: Pago) {
  return d.autores[p.creado_por] ?? (/^[0-9a-f-]{36}$/i.test(p.creado_por) ? "Seller" : p.creado_por.replace(/^pos:/, ""));
}

export function PantallaPagos({ inicial }: { inicial?: number }) {
  const [elegido, setElegido] = useState<number | null>(inicial ?? null);
  const [ventana, setVentana] = useState(false);
  const { datos, cargando, recargar, supabase } = useCobros(ventana, 30);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // Los filtros viven en la URL: sobreviven a recargar y se pueden compartir.
  // La búsqueda va en estado local para que escribir no espere al router.
  const desdeUrl = useMemo(() => filtrosDesdeParams(params), [params]);
  const [busqueda, setBusqueda] = useState(desdeUrl.busqueda);
  const filtros = useMemo<FiltrosPagos>(() => ({ ...desdeUrl, busqueda }), [desdeUrl, busqueda]);
  const irA = (f: FiltrosPagos) => {
    const qs = filtrosAParams(f, params).toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const cambiar = <K extends keyof FiltrosPagos>(k: K, v: FiltrosPagos[K]) => (k === "busqueda" ? setBusqueda(v as string) : irA({ ...filtros, [k]: v }));
  const quitarFiltros = () => { setBusqueda(""); irA(FILTROS_PAGOS_INICIALES); };
  useEffect(() => {
    const deseado = busqueda.trim() ? busqueda : "";
    if (deseado === (params.get("q") ?? "")) return;
    const t = setTimeout(() => irA({ ...desdeUrl, busqueda }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busqueda, params]);
  // En el teléfono la lista y el detalle son dos vistas: se ve una a la vez.
  const [enDetalle, setEnDetalle] = useState(Boolean(inicial));
  const [hojaFiltros, setHojaFiltros] = useState(false);
  useEffect(() => { if (inicial) { setElegido(inicial); setEnDetalle(true); } }, [inicial]);

  const visibles = useMemo(
    () => (datos.pagos ? ordenarPagos(filtrarPagos(datos.pagos, filtros, datos.hoy, (id) => nombreCliente(datos, id)), filtros.orden, (id) => nombreCliente(datos, id)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datos, filtros],
  );
  const pendientes = visibles?.filter((p) => p.estado === "PROPUESTO") ?? null;
  const confirmados = visibles?.filter((p) => p.estado === "CONFIRMADO" || p.estado === "ACREDITADO") ?? null;
  const rechazados = visibles?.filter((p) => p.estado === "RECHAZADO") ?? null;
  const medios = Array.from(new Set(datos.pagos?.map((p) => p.medio) ?? [])).sort();
  const filtrado = JSON.stringify(filtros) !== JSON.stringify(FILTROS_PAGOS_INICIALES);
  const activos = filtrosActivos(filtros, nombreMedio);
  const tituloConfirmados = filtros.periodo === "hoy" ? "CONFIRMADOS HOY" : filtros.periodo === "7d" ? "CONFIRMADOS · 7 DÍAS" : "CONFIRMADOS · 30 DÍAS";
  const pago = datos.pagos?.find((p) => p.id === elegido) ?? (elegido === null ? pendientes?.[0] ?? confirmados?.[0] : undefined);

  const elegir = (id: number) => {
    setElegido(id);
    if (window.matchMedia?.("(max-width: 767px)").matches) { setEnDetalle(true); window.scrollTo({ top: 0 }); }
  };
  const volverALista = () => { setEnDetalle(false); window.scrollTo({ top: 0 }); };
  const boton = (p: Pago) => <button type="button" key={p.id} aria-pressed={pago?.id === p.id} className={`pg ${pago?.id === p.id ? "on" : ""}`} onClick={() => elegir(p.id)}>
    <span className="row entre nowrap"><strong>{nombreCliente(datos, p.cliente_id)}</strong><strong className="num">{formatBs(p.monto)}</strong></span>
    <span className="sm mu">{nombreMedio(p.medio)} · {cuandoFue(p.creado_en, datos.hoy)}{p.evidencia_id == null && " · sin comprobante"}</span>
  </button>;
  const linea = (p: Pago, clase: string) => <button type="button" key={p.id} className="linea-pago" onClick={() => elegir(p.id)}>
    <span>{nombreCliente(datos, p.cliente_id)} · {nombreMedio(p.medio)}</span><span className={`num ${clase}`}>{formatBs(p.monto)}</span>
  </button>;

  return <div className="pantalla">
    <header className="col solo-escritorio"><h1 className="h1">Pagos por verificar</h1><span className="mu">Pagos que registraron caja o los vendedores. Bajan la deuda recién cuando los confirmas.</span></header>
    {cargando ? <Cargando texto="Consultando pagos…" />
      : datos.pagos === null ? <NoDisponible que="Pagos" onRetry={() => void recargar()} />
      : <div className={`pagos ${enDetalle ? "con-detalle" : ""}`}>
        <section aria-label="Lista de pagos" className="col pagos-lista">
          <Buscador valor={filtros.busqueda} onChange={(v) => cambiar("busqueda", v)} etiqueta="Cliente o referencia" />
          <div className="row filtros-movil solo-movil">
            <button type="button" className="chip" aria-haspopup="dialog" onClick={() => setHojaFiltros(true)}>Filtros{activos.length > 0 && ` · ${activos.length}`}</button>
            {activos.map((a) => <button type="button" key={a.clave} className="chip on" aria-label={`Quitar filtro ${a.etiqueta}`}
              onClick={() => irA({ ...filtros, [a.clave]: FILTROS_PAGOS_INICIALES[a.clave] })}>{a.etiqueta} ✕</button>)}
          </div>
          <div className="row solo-escritorio" role="group" aria-label="Filtros de pagos">
            <select className="select" aria-label="Estado" value={filtros.estado} onChange={(e) => cambiar("estado", e.target.value as EstadoPagoFiltro)}>
              {ESTADO_PAGO_OPCIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            <select className="select" aria-label="Período de confirmados" value={filtros.periodo} onChange={(e) => cambiar("periodo", e.target.value as PeriodoConfirmados)}>
              {PERIODO_OPCIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            <select className="select" aria-label="Medio de pago" value={filtros.medio} onChange={(e) => cambiar("medio", e.target.value)}>
              <option value="">Todos los medios</option>{medios.map((m) => <option key={m} value={m}>{nombreMedio(m)}</option>)}</select>
            <select className="select" aria-label="Comprobante" value={filtros.comprobante} onChange={(e) => cambiar("comprobante", e.target.value as ComprobanteFiltro)}>
              {COMPROBANTE_OPCIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            <select className="select" aria-label="Ordenar por" value={filtros.orden} onChange={(e) => cambiar("orden", e.target.value as OrdenPagos)}>
              {ORDEN_PAGOS_OPCIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            {filtrado && <button type="button" className="lk" onClick={quitarFiltros}>Quitar filtros</button>}
          </div>
          <span className="lbl">POR VERIFICAR · {pendientes!.length}</span>
          {pendientes!.map(boton)}
          {pendientes!.length === 0 && <div className="card todo-verificado">{filtrado ? "Ningún pago por verificar coincide." : "No quedan pagos por verificar."}</div>}
          <span className="lbl">{tituloConfirmados} · {confirmados!.length}</span>
          <div className="card lista">{confirmados!.length ? confirmados!.map((p) => linea(p, "verde")) : <span className="sm mu relleno">{filtrado ? "Ningún pago confirmado coincide." : "Todavía no hay pagos confirmados hoy."}</span>}</div>
          {rechazados!.length > 0 && <><span className="lbl">RECHAZADOS</span><div className="card lista">{rechazados!.map((p) => linea(p, "rojo"))}</div></>}
        </section>
        {pago ? <DetallePago key={pago.id} pago={pago} datos={datos} supabase={supabase} onCambio={recargar} onVentana={setVentana}
          siguiente={pendientes!.find((p) => p.id !== pago.id)?.id ?? null} onSiguiente={setElegido} onFijar={() => setElegido(pago.id)} onVolver={volverALista} />
          : <div className="pagos-detalle col">
            <button type="button" className="lk solo-movil" onClick={volverALista}>‹ Volver a la lista</button>
            <Vacio>{elegido ? "Ese pago ya no está en la lista." : "Selecciona un pago."}</Vacio></div>}
      </div>}
    {hojaFiltros && visibles && <Ventana titulo="Filtros y orden" onClose={() => setHojaFiltros(false)} botones={<>
      {filtrado && <button type="button" className="b2" onClick={quitarFiltros}>Quitar filtros</button>}
      <button type="button" className="b1" onClick={() => setHojaFiltros(false)}>Ver {visibles.length} {visibles.length === 1 ? "pago" : "pagos"}</button>
    </>}>
      {([
        ["Estado", "estado", ESTADO_PAGO_OPCIONES],
        ["Confirmados de", "periodo", PERIODO_OPCIONES],
        ["Comprobante", "comprobante", COMPROBANTE_OPCIONES],
        ["Medio de pago", "medio", [{ value: "", label: "Todos" }, ...medios.map((m) => ({ value: m, label: nombreMedio(m) }))]],
        ["Ordenar por", "orden", ORDEN_PAGOS_OPCIONES],
      ] as [string, Exclude<keyof FiltrosPagos, "busqueda">, { value: string; label: string }[]][]).map(([titulo, clave, opciones]) =>
        <div className="col" key={clave} role="group" aria-label={titulo}><span className="campo">{titulo}</span>
          <div className="row">{opciones.map((o) => <button type="button" key={o.value} aria-pressed={filtros[clave] === o.value}
            className={`chip ${filtros[clave] === o.value ? "on" : ""}`} onClick={() => irA({ ...filtros, [clave]: o.value })}>{o.label}</button>)}</div>
        </div>)}
    </Ventana>}
  </div>;
}

function DetallePago({ pago, datos, supabase, onCambio, onVentana, siguiente, onSiguiente, onFijar, onVolver }: {
  pago: Pago; datos: Cobros; supabase: SupabaseClient<any, any>; onCambio: () => Promise<void>; onVentana: (abierta: boolean) => void;
  siguiente: number | null; onSiguiente: (id: number) => void; onFijar: () => void; onVolver: () => void;
}) {
  const avisar = useAviso();
  const [ventana, setVentana] = useState<"comprobante" | "adjuntar" | "rechazo" | "aplicar" | null>(null);
  const [comprobante, setComprobante] = useState<Comprobante | null | undefined | "error">(undefined);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pendiente = pago.estado === "PROPUESTO";
  const rechazado = pago.estado === "RECHAZADO";
  const puede = puedeConfirmarPagos(datos.rol);
  const gestiona = puedeGestionarEvidencia(datos.rol);
  const tieneComprobante = Boolean(comprobante && comprobante !== "error");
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

  /** Sube el archivo y recién entonces lo vincula al pago. El comprobante anterior, si había, queda guardado. */
  async function adjuntar(file: File) {
    onFijar();
    const subida = await subirEvidencia(supabase, `pagos/${pago.id}`, file, datos.usuario);
    if (subida.error || !subida.data) throw new Error(subida.error ?? "No se pudo subir el archivo.");
    let respuesta: Response;
    try {
      respuesta = await fetch(`/api/pagos/${pago.id}/comprobante`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ evidencia_id: subida.data.evidenciaId }),
      });
    } catch { throw new Error("El archivo se subió pero no se pudo asociar al pago (sin conexión con el servidor)."); }
    if (!respuesta.ok) {
      const body = await respuesta.json().catch(() => ({}));
      throw new Error(body.error ?? "El archivo se subió pero no se pudo asociar al pago.");
    }
    setVentana(null);
    avisar(tieneComprobante ? "Comprobante reemplazado" : "Comprobante adjuntado al pago");
    await onCambio();
  }

  return <section aria-label="Detalle del pago" className="card pagos-detalle aparece">
    <button type="button" className="lk solo-movil" onClick={onVolver}>‹ Volver a la lista</button>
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
      <div className="comprobante-bloque">
        {comprobante === null && gestiona
          ? <div className="comprobante">
            <strong>Sin comprobante en Hermes</strong>
            <span className="xs mu">Adjunta la foto o el PDF del voucher para que quien confirme pueda contrastarlo.</span>
            <button type="button" className="b1" disabled={ocupado} onClick={() => setVentana("adjuntar")}>Adjuntar comprobante</button>
          </div>
          : <button type="button" className="comprobante" disabled={!tieneComprobante} onClick={() => setVentana("comprobante")}>
            <span>{comprobante === undefined ? "Consultando comprobante…" : comprobante === "error" ? "Comprobante no disponible" : comprobante === null ? "Sin comprobante en Hermes" : comprobante.nombre}</span>
            {tieneComprobante && <span className="ver">Ver en grande</span>}
          </button>}
        {tieneComprobante && pendiente && gestiona && <button type="button" className="lk" disabled={ocupado} onClick={() => setVentana("adjuntar")}>Reemplazar comprobante</button>}
      </div>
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
      {puede && comprobante === null && <p className="aviso-ambar">Este pago no tiene comprobante. Puedes confirmarlo si ya verificaste el dinero por otro medio.</p>}
      {puede ? <div className="row fin-fila acciones-pago">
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
    {ventana === "adjuntar" && <VentanaAdjuntar reemplazo={tieneComprobante} subtitulo={`${nombre} · ${nombreMedio(pago.medio)} · ${formatBs(pago.monto)}`}
      onClose={() => setVentana(null)} onSubir={adjuntar} />}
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

function VentanaAdjuntar({ reemplazo, subtitulo, onClose, onSubir }: {
  reemplazo: boolean; subtitulo: string; onClose: () => void; onSubir: (file: File) => Promise<void>;
}) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const elegir = (file: File | undefined) => {
    if (!file) return;
    const invalido = validarArchivo(file);
    setError(invalido);
    setArchivo(invalido ? null : file);
  };
  async function subir() {
    if (!archivo) return;
    setSubiendo(true); setError(null);
    try { await onSubir(archivo); }
    catch (e) { setError(mensajeError(e)); setSubiendo(false); }
  }
  const megas = archivo ? `${(archivo.size / (1024 * 1024)).toFixed(1).replace(".", ",")} MB` : "";
  return <Ventana titulo={reemplazo ? "Reemplazar comprobante" : "Adjuntar comprobante"} subtitulo={subtitulo}
    onClose={() => { if (!subiendo) onClose(); }} botones={<>
      <button type="button" className="b2" disabled={subiendo} onClick={onClose}>Cancelar</button>
      <button type="button" className="b1" disabled={!archivo || subiendo} onClick={() => void subir()}>
        {subiendo ? "Subiendo…" : reemplazo ? "Reemplazar" : "Adjuntar al pago"}</button>
    </>}>
    {subiendo && archivo ? <div className="subiendo" role="status"><span className="giro" aria-hidden="true" />Subiendo {archivo.name}…</div>
      : archivo ? <div className="destino row entre nowrap aparece">
        <div className="col"><strong className="sm">{archivo.name}</strong><span className="xs mu">{megas}</span></div>
        <button type="button" className="lk" onClick={() => setArchivo(null)}>Cambiar</button>
      </div>
      : <div className="adjuntar-opciones">
        <label className="adjuntar-opcion solo-movil">Tomar foto
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(e) => elegir(e.target.files?.[0])} /></label>
        <label className="adjuntar-opcion">Elegir foto o PDF<span className="xs mu">JPEG, PNG, WebP o PDF · hasta 20 MB</span>
          <input type="file" accept={MIME_PERMITIDOS.join(",")} onChange={(e) => elegir(e.target.files?.[0])} /></label>
      </div>}
    <p className="aviso-ambar">{reemplazo
      ? "El comprobante anterior queda guardado. Reemplazar no confirma el pago ni cambia el saldo."
      : "Adjuntar no confirma el pago ni cambia el saldo. El archivo queda vinculado a este pago."}</p>
    {error && <span role="alert" className="error">{error}</span>}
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
