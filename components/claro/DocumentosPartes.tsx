"use client";

/** Piezas de la ventana de documentos: fila de requisito, aviso «No se requiere» y visor. */
import { useEffect, useState } from "react";
import { MOTIVOS_NO_REQUERIDO, errorMotivoNoRequerido, nombreDocumento, type ArchivoRespaldo, type Documento } from "@/lib/documentos";
import { mensajeError, type RequisitoRespaldo, type Tono } from "@/lib/cobros";
import { Pill, Ventana } from "./ui";

export function FilaRequisitoDoc({ r, chip, linea, acciones, children }: {
  r: RequisitoRespaldo; chip: { tono: Tono; texto: string } | null; linea: string;
  acciones?: React.ReactNode; children?: React.ReactNode;
}) {
  const hecho = r.estado === "cargado";
  return <li data-requisito={r.requisito}>
    <span className={`caja ${hecho ? "ok" : ""}`} aria-hidden="true">{hecho ? "✓" : ""}</span>
    <div className="col req-cuerpo">
      <strong className="sm">{r.etiqueta}{chip && <Pill tono={chip.tono}>{chip.texto}</Pill>}</strong>
      <span className={`xs estado-${r.estado}`}>{linea}</span>
      {children}
    </div>
    {acciones && <div className="req-acciones">{acciones}</div>}
  </li>;
}

const CLIENTES: Record<string, string> = { Institucional: "clientes institucionales", Corporativo: "clientes corporativos", Mayoreo: "clientes de mayoreo" };
const clientesDe = (categoriaTxt: string) => CLIENTES[categoriaTxt] ?? "este tipo de cliente";

export function VentanaNoRequerido({ requisito, numero, subtitulo, categoriaTxt, onCancelar, onConfirmar }: {
  requisito: { etiqueta: string; obligatorio: boolean }; numero: string; subtitulo: string; categoriaTxt: string;
  onCancelar: () => void; onConfirmar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function confirmar() {
    const falla = errorMotivoNoRequerido(motivo);
    if (falla) { setError(falla); return; }
    setGuardando(true); setError(null);
    try { await onConfirmar(motivo.trim()); }
    catch (e) { setError(mensajeError(e)); setGuardando(false); }
  }

  return <Ventana titulo="¿Marcar como no requerido?" subtitulo={subtitulo} onClose={onCancelar} botones={<>
    <button type="button" className="b2" onClick={onCancelar}>Cancelar</button>
    <button type="button" className={requisito.obligatorio ? "bd" : "b1"} disabled={guardando} onClick={() => void confirmar()}>Sí, no se requiere</button>
  </>}>
    <div className="aviso-ambar">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 3l10 18H2zM12 10v5M12 18h.01" /></svg>
      <div className="col">
        <strong>Vas a marcar «{requisito.etiqueta}» como no requerido</strong>
        <span className="sm">Deja de contar en el respaldo de {numero}; si es lo único que falta, el pedido sale de documentos pendientes sin este documento.</span>
      </div>
    </div>
    {requisito.obligatorio && <div className="aviso-rojo">Atención: es un documento obligatorio para {clientesDe(categoriaTxt)}. Úsalo solo si de verdad no aplica a este pedido.</div>}
    <div className="row">{MOTIVOS_NO_REQUERIDO.map((m) => <button type="button" key={m} aria-pressed={motivo === m} className={`chip ${motivo === m ? "on" : ""}`} onClick={() => { setMotivo(m); setError(null); }}>{m}</button>)}</div>
    <label className="col"><span className="campo">Motivo (obligatorio)</span>
      <textarea className="in" maxLength={300} value={motivo} placeholder="¿Por qué este pedido no necesita el documento?" onChange={(e) => { setMotivo(e.target.value); setError(null); }} /></label>
    <span className="xs mu">Queda registrado quién lo marcó, cuándo y por qué. Se puede volver a pedir en cualquier momento.</span>
    {error && <span role="alert" className="error">{error}</span>}
  </Ventana>;
}

const seVeEnPantalla = (a: ArchivoRespaldo) => /^image\/(jpeg|png|webp|gif|avif|bmp)$/.test(a.tipo ?? "") ? "imagen" : a.tipo === "application/pdf" ? "pdf" : null;

export function VisorDocumento({ documento, subtitulo, urlDe, descargar, onVolver }: {
  documento: Documento; subtitulo: string;
  urlDe: (ruta: string) => Promise<string>;
  descargar: (ruta: string, nombre: string) => Promise<void>;
  onVolver: () => void;
}) {
  const [pagina, setPagina] = useState(0);
  const [url, setUrl] = useState<{ ruta: string; url: string | null } | null>(null);
  const [intento, setIntento] = useState(0);
  const [errorDescarga, setErrorDescarga] = useState(false);
  const archivo = documento.archivos[pagina];
  const total = documento.archivos.length;
  const vista = seVeEnPantalla(archivo);
  const actual = url?.ruta === archivo.ruta ? url : null;

  useEffect(() => {
    let activo = true;
    setUrl(null); setErrorDescarga(false);
    urlDe(archivo.ruta).then(
      (u) => { if (activo) setUrl({ ruta: archivo.ruta, url: u }); },
      () => { if (activo) setUrl({ ruta: archivo.ruta, url: null }); },
    );
    return () => { activo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archivo.ruta, intento]);

  return <Ventana titulo={nombreDocumento(documento)} subtitulo={subtitulo} onClose={onVolver} botones={<>
    <button type="button" className="b2" onClick={onVolver}>Volver a documentos</button>
    <button type="button" className="b1" onClick={() => void descargar(archivo.ruta, archivo.nombre).catch(() => setErrorDescarga(true))}>Descargar</button>
  </>}>
    <div className="row entre">
      <span className="sm mu">{archivo.nombre}</span>
      {total > 1 && <div className="row">
        <button type="button" className="b2" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Anterior</button>
        <span className="sm num">{pagina + 1} de {total}</span>
        <button type="button" className="b2" disabled={pagina === total - 1} onClick={() => setPagina(pagina + 1)}>Siguiente</button>
      </div>}
    </div>
    <div className="visor">
      {!actual ? <span role="status">Abriendo archivo…</span>
        : actual.url === null ? <div className="no-disponible" role="alert"><span>No disponible</span><button type="button" className="lk" onClick={() => setIntento((n) => n + 1)}>Reintentar</button></div>
        : vista === "imagen" ? <img src={actual.url} alt={archivo.nombre} />
        : vista === "pdf" ? <iframe src={actual.url} title={archivo.nombre} />
        : <span>Este formato no se puede ver aquí. Descárgalo.</span>}
    </div>
    {vista === "pdf" && actual?.url && <a className="lk" href={actual.url} target="_blank" rel="noreferrer">Abrir en otra pestaña</a>}
    {errorDescarga && <span role="alert" className="error">No se pudo descargar. Reintenta.</span>}
  </Ventana>;
}
