"use client";

import { useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ADJUNTO_ACCEPT, ADJUNTO_MAX_MB } from "@/lib/adjuntos/preparar";
import { mensajeError, nombreMedio, plural, REGLA_RESPALDO, type Categoria, type RequisitoRespaldo } from "@/lib/cobros";
import {
  agruparDocumentos, chipRequisito, documentosDe, estadoVentana, fechaCorta, lineaRequisito, metaDocumento, nombreDocumento,
  porcentajeRespaldo, puedeSubirDocumentos, recepcionesDe, seccionesDe, sinRequisito, TIPO_DOCUMENTO_TXT, tiposDeRequisito,
  type DatosDocumento, type Documento, type PagoConComprobante, type TipoDocumento,
} from "@/lib/documentos";
import {
  archivoDeEvidencia, comprobanteConfirmado, descargarArchivo, EVENTO_DOCUMENTOS, guardarTitulo, leerRespaldo, marcarNoRequerido,
  mensajeSubida, prepararArchivos, subirArchivos, urlArchivo, volverAPedir, type Pendiente, type Respaldo,
} from "@/lib/documentos-datos";
import { formatBs } from "@/lib/money";
import { puedeConfirmarPagos, type Rol } from "@/lib/roles";
import { FilaRequisitoDoc, VentanaNoRequerido, VisorDocumento } from "./DocumentosPartes";
import { Barra, useAviso, Ventana } from "./ui";

export type PedidoDocumentos = { id: number; numero: string; cliente: string; categoria: Categoria | null; categoriaTxt: string };

/** Dónde está abierto el formulario de carga; `solicitud` ata la constancia a su solicitud. */
type Formulario = { clave: string; solicitud?: string; tipo: TipoDocumento; referencia: string };
type Falla = { clave: string; mensaje: string; pendientes?: Pendiente[]; documento?: DatosDocumento };
type Destino = { clave: string; documento: DatosDocumento };

export function VentanaDocumentos({ pedido, rol, supabase, onClose, onCambio }: {
  pedido: PedidoDocumentos; rol: Rol | null; supabase: SupabaseClient<any, any>;
  onClose: () => void; onCambio?: () => Promise<void> | void;
}) {
  const avisar = useAviso();
  const [datos, setDatos] = useState<Respaldo | null>(null);
  const [errorLectura, setErrorLectura] = useState(false);
  const [intento, setIntento] = useState(0);
  const [form, setForm] = useState<Formulario | null>(null);
  const [falla, setFalla] = useState<Falla | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [noRequerido, setNoRequerido] = useState<RequisitoRespaldo | null>(null);
  const [viendo, setViendo] = useState<string | null>(null);
  const [titulo, setTitulo] = useState<string | null>(null);
  const [sugerencia, setSugerencia] = useState<{ pago: PagoConComprobante; tipo: TipoDocumento } | null | "error">(null);
  const selector = useRef<HTMLInputElement>(null);
  const destino = useRef<Destino | null>(null);
  const enCurso = useRef(false);

  const categoria = pedido.categoria ?? "mayoreo";
  const puedeSubir = puedeSubirDocumentos(rol);
  const gerencia = puedeConfirmarPagos(rol);
  const subtitulo = `${pedido.cliente} · ${pedido.categoriaTxt}`;

  useEffect(() => {
    let activo = true;
    setDatos(null); setErrorLectura(false);
    leerRespaldo(supabase, pedido.id).then(
      (d) => { if (activo) setDatos(d); },
      () => { if (activo) setErrorLectura(true); },
    );
    return () => { activo = false; };
  }, [supabase, pedido.id, intento]);

  const comprobante = datos?.requisitos.find((r) => r.requisito === "comprobante_pago");
  const buscarComprobante = puedeSubir && (comprobante?.estado === "falta" || comprobante?.estado === "espera_pago");
  useEffect(() => {
    if (!buscarComprobante) { setSugerencia(null); return; }
    let activo = true;
    comprobanteConfirmado(supabase, pedido.id, categoria).then(
      (s) => { if (activo) setSugerencia(s); },
      () => { if (activo) setSugerencia("error"); },
    );
    return () => { activo = false; };
  }, [supabase, pedido.id, categoria, buscarComprobante, intento]);

  /** Vuelve a leer, avisa y actualiza los contadores de la pantalla de atrás. */
  async function refrescar(mensaje: string) {
    const antes = datos?.resumen.completo;
    let texto = mensaje;
    try {
      const nuevos = await leerRespaldo(supabase, pedido.id);
      setDatos(nuevos);
      if (!antes && nuevos.resumen.completo) texto = `Respaldo completo: ${pedido.numero} sale de pendientes`;
    } catch { setDatos(null); setErrorLectura(true); }
    avisar(texto);
    window.dispatchEvent(new Event(EVENTO_DOCUMENTOS));
    await onCambio?.();
  }

  /** Una sola acción a la vez: evita documentos duplicados por doble clic. */
  async function conBloqueo(que: string, accion: () => Promise<void>) {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(que);
    try { await accion(); }
    finally { enCurso.current = false; setOcupado(null); }
  }

  async function guardar(clave: string, pendientes: Pendiente[], documento: DatosDocumento, mensaje: string) {
    const { fallidos, motivo } = await subirArchivos(supabase, pedido.id, pendientes, documento);
    const guardados = pendientes.length - fallidos.length;
    if (fallidos.length) setFalla({ clave, pendientes: fallidos, documento, mensaje: `${mensajeSubida(motivo)} Quedan ${plural(fallidos.length, "archivo", "archivos")} sin guardar.` });
    else { setFalla(null); setForm(null); }
    if (guardados) await refrescar(mensaje);
  }

  function elegir(d: Destino) {
    destino.current = d;
    setFalla(null);
    selector.current?.click();
  }

  function alElegir(archivos: File[]) {
    const d = destino.current;
    if (!d || !archivos.length) return;
    void conBloqueo(d.clave, async () => {
      const { listos, errores } = await prepararArchivos(archivos);
      if (errores.length) { setFalla({ clave: d.clave, mensaje: errores.join(" · ") }); return; }
      await guardar(d.clave, listos, d.documento, `${TIPO_DOCUMENTO_TXT[d.documento.tipo]} cargado. También se ve en el Seller.`);
    });
  }

  const anexar = (clave: string, d: Documento) => elegir({ clave, documento: { tipo: d.tipo!, documentoId: d.documentoId!, referencia: d.referencia, solicitudId: d.solicitudId } });

  function usarComprobante() {
    if (!sugerencia || sugerencia === "error") return;
    const { pago, tipo } = sugerencia;
    void conBloqueo("comprobante_pago", async () => {
      try {
        const archivo = await archivoDeEvidencia(supabase, pago);
        const { listos, errores } = await prepararArchivos([archivo]);
        if (errores.length) { setFalla({ clave: "comprobante_pago", mensaje: errores.join(" · ") }); return; }
        const referencia = [nombreMedio(pago.medio), pago.confirmado_en && fechaCorta(pago.confirmado_en)].filter(Boolean).join(" ");
        await guardar("comprobante_pago", listos, { tipo, documentoId: crypto.randomUUID(), referencia }, "Comprobante del pago usado como respaldo");
      } catch (e) { setFalla({ clave: "comprobante_pago", mensaje: mensajeError(e) }); }
    });
  }

  function guardarElTitulo() {
    const nuevo = (titulo ?? datos?.titulo ?? "").trim();
    if (!nuevo && categoria === "institucional") { setFalla({ clave: "titulo", mensaje: "Escribe el título del proceso de compra." }); return; }
    void conBloqueo("titulo", async () => {
      try {
        await guardarTitulo(supabase, pedido.id, nuevo);
        setFalla(null); setTitulo(null);
        await refrescar(nuevo ? "Título guardado. También se ve en el Seller." : "Título borrado");
      } catch (e) { setFalla({ clave: "titulo", mensaje: mensajeError(e) }); }
    });
  }

  function pedirDeNuevo(r: RequisitoRespaldo) {
    void conBloqueo(r.requisito, async () => {
      try {
        await volverAPedir(supabase, pedido.id, r.requisito);
        setFalla(null);
        await refrescar(`${r.etiqueta} vuelve a pedirse`);
      } catch (e) { setFalla({ clave: r.requisito, mensaje: mensajeError(e) }); }
    });
  }

  const documentos = datos ? agruparDocumentos(datos.archivos) : [];
  const claves = new Set(datos?.requisitos.map((r) => r.requisito) ?? []);
  const solicitudes = documentos.filter((d) => d.tipo === "solicitud_pago");
  const pideRecepcion = claves.has("recepcion_solicitud") && datos?.requisitos.find((r) => r.requisito === "recepcion_solicitud")?.estado !== "no_requerido";
  const sinTitulo = categoria === "institucional" && !datos?.titulo;
  const excluidos = datos?.requisitos.filter((r) => r.estado === "no_requerido").length ?? 0;
  const documentoVisto = documentos.find((d) => d.id === viendo);

  if (noRequerido) return <VentanaNoRequerido requisito={noRequerido} numero={pedido.numero} categoriaTxt={pedido.categoriaTxt}
    subtitulo={`${pedido.numero} · ${subtitulo}`} onCancelar={() => setNoRequerido(null)}
    onConfirmar={async (motivo) => {
      await marcarNoRequerido(supabase, pedido.id, noRequerido.requisito, motivo);
      const etiqueta = noRequerido.etiqueta;
      setNoRequerido(null);
      await refrescar(`${etiqueta}: marcado como no requerido`);
    }} />;

  if (documentoVisto) return <VisorDocumento documento={documentoVisto} subtitulo={`${pedido.numero} · ${plural(documentoVisto.archivos.length, "archivo", "archivos")}`}
    urlDe={(ruta) => urlArchivo(supabase, ruta)} descargar={(ruta, nombre) => descargarArchivo(supabase, ruta, nombre)} onVolver={() => setViendo(null)} />;

  const tarjetaDocumento = (clave: string, d: Documento, extra?: React.ReactNode) => {
    const anexable = puedeSubir && d.documentoId && d.tipo
      && !(d.tipo === "solicitud_pago" && sinTitulo) && !(d.tipo === "constancia_recepcion" && categoria === "mayoreo")
      && (d.tipo !== "comprobante_sigep" || categoria === "institucional") && (d.tipo !== "comprobante_pago" || categoria !== "institucional");
    return <div className="doc" key={d.id}>
      <div className="doc-fila">
        <div className="col"><strong className="sm">{nombreDocumento(d)}</strong><span className="xs mu">{metaDocumento(d)}</span></div>
        <button type="button" className="lk" onClick={() => setViendo(d.id)}>Ver</button>
        {anexable && <button type="button" className="lk" disabled={!!ocupado} onClick={() => anexar(clave, d)}>+ Archivo</button>}
      </div>
      {extra}
    </div>;
  };

  const formulario = (r: RequisitoRespaldo) => {
    if (!form || form.clave !== r.requisito) return null;
    const tipos = form.solicitud ? [] : tiposDeRequisito(r.requisito, categoria);
    const solicitud = solicitudes.find((s) => s.documentoId === form.solicitud);
    return <div className="doc-form">
      {solicitud && <span className="xs campo">Constancia de recepción para la solicitud «{nombreDocumento(solicitud)}»</span>}
      {tipos.length > 1 && <label className="col"><span className="campo">Tipo de documento</span>
        <select className="in" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as TipoDocumento })}>
          {tipos.map((t) => <option key={t} value={t}>{TIPO_DOCUMENTO_TXT[t]}</option>)}
        </select></label>}
      <label className="col"><span className="campo">Referencia (opcional)</span>
        <input className="in" maxLength={100} value={form.referencia} placeholder="Ej.: número de factura, CITE u orden" onChange={(e) => setForm({ ...form, referencia: e.target.value })} /></label>
      <span className="xs mu">PDF o imagen · hasta {ADJUNTO_MAX_MB} MB · varios archivos forman un solo documento</span>
      <div className="row">
        <button type="button" className="b2" disabled={!!ocupado} onClick={() => { setForm(null); setFalla(null); }}>Cancelar</button>
        <button type="button" className="b1" disabled={!!ocupado}
          onClick={() => elegir({ clave: r.requisito, documento: { tipo: form.tipo, documentoId: crypto.randomUUID(), referencia: form.referencia, solicitudId: form.solicitud } })}>
          {ocupado === r.requisito ? "Guardando…" : "Elegir archivos y subir"}
        </button>
      </div>
    </div>;
  };

  const errorDe = (clave: string) => falla?.clave === clave && <div className="row" role="alert">
    <span className="error">{falla.mensaje}</span>
    {falla.pendientes && falla.documento && <button type="button" className="b2" disabled={!!ocupado}
      onClick={() => void conBloqueo(clave, () => guardar(clave, falla.pendientes!, falla.documento!, "Archivos guardados"))}>Reintentar</button>}
  </div>;

  const abrirForm = (r: RequisitoRespaldo, solicitud?: Documento) => {
    setFalla(null);
    const clave = solicitud ? "solicitud_pago" : r.requisito;
    setForm({ clave, solicitud: solicitud?.documentoId ?? undefined, tipo: solicitud ? "recepcion_solicitud" : tiposDeRequisito(r.requisito, categoria)[0], referencia: "" });
  };

  const fila = (r: RequisitoRespaldo) => {
    const suyos = documentosDe(documentos, r.requisito, categoria, claves);
    const conRecepcion = solicitudes.filter((s) => recepcionesDe(documentos, s).length).length;
    const bloqueada = r.requisito === "solicitud_pago" && sinTitulo && r.estado !== "no_requerido";
    const cargable = puedeSubir && r.requisito !== "titulo" && r.requisito !== "recepcion_solicitud" && tiposDeRequisito(r.requisito, categoria).length > 0
      && r.estado !== "no_requerido" && form?.clave !== r.requisito && !bloqueada;
    const exceptuable = gerencia && !r.opcional && r.estado !== "cargado" && r.estado !== "no_requerido";
    const reactivable = gerencia && r.estado === "no_requerido";
    return <FilaRequisitoDoc key={r.requisito} r={r} chip={chipRequisito(r)}
      linea={lineaRequisito(r, categoria, { titulo: datos!.titulo, documentos: suyos.length, solicitudes: solicitudes.length, conRecepcion })}
      acciones={cargable || exceptuable || reactivable ? <>
        {cargable && <button type="button" className="b2" disabled={!!ocupado} onClick={() => abrirForm(r)}>{suyos.length ? "Cargar otro" : "Cargar"}</button>}
        {exceptuable && <button type="button" className="lk xs suave" disabled={!!ocupado} onClick={() => { setForm(null); setFalla(null); setNoRequerido(r); }}>No se requiere</button>}
        {reactivable && <button type="button" className="b2" disabled={!!ocupado} onClick={() => pedirDeNuevo(r)}>Volver a pedir</button>}
      </> : undefined}>
      {suyos.map((d) => {
        if (d.tipo !== "solicitud_pago") return tarjetaDocumento(r.requisito, d);
        const recepciones = recepcionesDe(documentos, d);
        return tarjetaDocumento(r.requisito, d, <>
          {recepciones.map((x) => <div className="doc-recepcion" key={x.id}>
            <span className="xs estado-cargado">✓ Constancia de recepción: {nombreDocumento(x)} · {metaDocumento(x)}</span>
            <button type="button" className="lk xs" onClick={() => setViendo(x.id)}>Ver</button>
            {puedeSubir && x.documentoId && x.solicitudId && <button type="button" className="lk xs" disabled={!!ocupado} onClick={() => anexar("solicitud_pago", x)}>+ Archivo</button>}
          </div>)}
          {pideRecepcion && !recepciones.length && <div className="doc-recepcion">
            <span className="xs estado-espera_pago">{d.documentoId ? "Falta su constancia de recepción" : "Adjunto antiguo: la constancia no se puede enlazar a esta solicitud"}</span>
            {puedeSubir && d.documentoId && <button type="button" className="b2" disabled={!!ocupado} onClick={() => abrirForm(r, d)}>Adjuntar recepción</button>}
          </div>}
        </>);
      })}
      {r.requisito === "titulo" && r.estado !== "no_requerido" && puedeSubir && <div className="row nowrap">
        <input className="in" maxLength={160} value={titulo ?? datos!.titulo} placeholder="Ej.: Material de escritorio gestión 2026" aria-label="Título del proceso de compra" onChange={(e) => { setTitulo(e.target.value); setFalla(null); }} />
        <button type="button" className="b2" disabled={!!ocupado} onClick={guardarElTitulo}>Guardar</button>
      </div>}
      {bloqueada && <span className="xs estado-espera_pago">Para cargar la solicitud primero guarda el título del proceso de compra.</span>}
      {r.requisito === "comprobante_pago" && sugerencia === "error" && <span className="xs mu">No se pudo consultar el comprobante del pago confirmado.</span>}
      {r.requisito === "comprobante_pago" && sugerencia && sugerencia !== "error" && !suyos.length && <button type="button" className="b2 doc-sugerencia" disabled={!!ocupado} onClick={usarComprobante}>
        Usar el comprobante del pago confirmado ({nombreMedio(sugerencia.pago.medio)} · {formatBs(sugerencia.pago.monto)})
      </button>}
      {formulario(r)}
      {errorDe(r.requisito)}
    </FilaRequisitoDoc>;
  };

  const otros = datos ? sinRequisito(documentos, datos.requisitos, categoria) : [];

  return <Ventana titulo={`Documentos · ${pedido.numero}`} subtitulo={subtitulo} onClose={onClose}
    botones={<button type="button" className="b1" onClick={onClose}>Listo</button>}>
    {pedido.categoria && <div className="regla">{REGLA_RESPALDO[pedido.categoria]}</div>}
    <span className="xs mu">Son los mismos documentos del Seller: lo que vendedores o almacén cargan ahí aparece aquí, y lo que cargas aquí aparece en el Seller. Los archivos no se borran.</span>
    {errorLectura && <div className="no-disponible" role="alert"><span>No disponible</span><button type="button" className="lk" onClick={() => setIntento((n) => n + 1)}>Reintentar</button></div>}
    {!errorLectura && !datos && <span className="sm mu" role="status">Consultando documentos…</span>}
    {datos && <>
      <div className="col">
        <span className="row entre sm"><strong>Respaldo {datos.resumen.cumplidos} de {datos.resumen.total}</strong><span className="mu">{estadoVentana(datos.resumen)}</span></span>
        <Barra porcentaje={porcentajeRespaldo(datos.resumen)} />
      </div>
      {excluidos > 0 && <span className="xs mu">{plural(excluidos, "documento marcado", "documentos marcados")} como no requerido: no cuentan para el avance.</span>}
      {seccionesDe(datos.requisitos).map((s) => <section className="col" key={s.titulo} aria-label={s.titulo}>
        <span className="lbl">{s.titulo.toUpperCase()}</span>
        <ul className="requisitos">{s.requisitos.map(fila)}</ul>
      </section>)}
      {otros.length > 0 && <section className="col" aria-label="Otros adjuntos">
        <span className="lbl">OTROS ADJUNTOS</span>
        {otros.map((d) => tarjetaDocumento("otros", d))}
        {errorDe("otros")}
      </section>}
    </>}
    <input ref={selector} type="file" hidden multiple accept={ADJUNTO_ACCEPT} aria-label="Archivos de respaldo"
      onChange={(e) => { const archivos = Array.from(e.target.files ?? []); e.target.value = ""; alElegir(archivos); }} />
  </Ventana>;
}
