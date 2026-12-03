/**
 * Reglas de presentación de los documentos de respaldo: puras, sin acceso a datos.
 * Qué se pide a cada pedido y en qué estado está lo decide la base
 * (pedido_respaldo_estado); aquí solo se agrupa y se nombra.
 */
import { plural, tipoComprobanteDeMedio, type Categoria, type RequisitoRespaldo, type ResumenRespaldo, type Tono } from "./cobros";

export const TIPO_DOCUMENTO_TXT = {
  orden_compra: "Orden de compra",
  contrato: "Contrato",
  acta_entrega: "Acta de entrega",
  constancia_recepcion: "Constancia de recepción",
  factura: "Factura",
  voucher_pago: "Voucher de pago",
  foto_cheque: "Foto del cheque",
  solicitud_pago: "Solicitud de pago",
  recepcion_solicitud: "Constancia de recepción de la solicitud",
  comprobante_sigep: "Comprobante de pago SIGEP",
  comprobante_pago: "Comprobante de otro medio de pago",
} as const;

export type TipoDocumento = keyof typeof TIPO_DOCUMENTO_TXT;

export const esTipoDocumento = (v: unknown): v is TipoDocumento => typeof v === "string" && Object.hasOwn(TIPO_DOCUMENTO_TXT, v);

/** Fila de public.pedido_adjuntos_listar_respaldo. */
export type ArchivoRespaldo = {
  ruta: string;
  nombre: string;
  tipo: string | null;
  bytes: number | null;
  creado_en: string;
  tipo_documento: string | null;
  documento_id: string | null;
  referencia: string | null;
  solicitud_id: string | null;
};

/** Los archivos que comparten documento_id forman un documento. */
export type Documento = {
  id: string;
  /** null en adjuntos antiguos: no se les pueden añadir archivos. */
  documentoId: string | null;
  tipo: TipoDocumento | null;
  referencia: string;
  solicitudId: string | null;
  archivos: ArchivoRespaldo[];
  creadoEn: string;
};

export function agruparDocumentos(archivos: ArchivoRespaldo[]): Documento[] {
  const grupos = new Map<string, Documento>();
  for (const a of [...archivos].sort((x, y) => x.creado_en.localeCompare(y.creado_en) || x.ruta.localeCompare(y.ruta))) {
    const id = a.documento_id || a.ruta;
    const grupo = grupos.get(id);
    if (grupo) grupo.archivos.push(a);
    else grupos.set(id, {
      id,
      documentoId: a.documento_id || null,
      tipo: esTipoDocumento(a.tipo_documento) ? a.tipo_documento : null,
      referencia: a.referencia ?? "",
      solicitudId: a.solicitud_id,
      archivos: [a],
      creadoEn: a.creado_en,
    });
  }
  return [...grupos.values()];
}

export const nombreDocumento = (d: Documento) =>
  [d.referencia, d.tipo ? TIPO_DOCUMENTO_TXT[d.tipo] : d.archivos[0]?.nombre].filter(Boolean).join(" · ");

/** Tipos que se pueden subir para cada requisito. */
export function tiposDeRequisito(requisito: string, categoria: Categoria): TipoDocumento[] {
  switch (requisito) {
    case "orden_compra": case "contrato": case "acta_entrega": case "constancia_recepcion":
    case "factura": case "solicitud_pago": case "recepcion_solicitud":
      return [requisito];
    case "comprobante_pago":
      return categoria === "institucional"
        ? ["voucher_pago", "foto_cheque", "comprobante_sigep"]
        : ["voucher_pago", "foto_cheque", "comprobante_pago"];
    default: return [];
  }
}

export const SECCIONES: [string, string[]][] = [
  ["Proceso de compra", ["titulo"]],
  ["Origen del pedido", ["orden_compra", "contrato"]],
  ["Entrega", ["acta_entrega", "constancia_recepcion"]],
  ["Facturación", ["factura"]],
  ["Solicitud de pago", ["solicitud_pago", "recepcion_solicitud"]],
  ["Pago", ["comprobante_pago"]],
];

export function seccionesDe(requisitos: RequisitoRespaldo[]) {
  const porClave = new Map(requisitos.map((r) => [r.requisito, r]));
  const conocidas = new Set(SECCIONES.flatMap(([, claves]) => claves));
  const secciones = SECCIONES
    .map(([titulo, claves]) => ({ titulo, requisitos: claves.map((c) => porClave.get(c)).filter((r) => r !== undefined) }))
    .filter((s) => s.requisitos.length);
  // Un requisito nuevo en la base se muestra igual, aunque la pantalla no lo conozca.
  const otros = requisitos.filter((r) => !conocidas.has(r.requisito));
  return otros.length ? [...secciones, { titulo: "Otros", requisitos: otros }] : secciones;
}

/**
 * Documentos que se muestran bajo un requisito. Si la base ya no pide la
 * constancia aparte (reglas unificadas), sus archivos van dentro del acta.
 */
export function documentosDe(documentos: Documento[], requisito: string, categoria: Categoria, claves: Set<string>) {
  if (requisito === "recepcion_solicitud" || requisito === "titulo") return [];
  const tipos: string[] = tiposDeRequisito(requisito, categoria);
  if (requisito === "acta_entrega" && !claves.has("constancia_recepcion")) tipos.push("constancia_recepcion");
  return documentos.filter((d) => d.tipo && tipos.includes(d.tipo));
}

export const recepcionesDe = (documentos: Documento[], solicitud: Documento) =>
  documentos.filter((d) => d.tipo === "recepcion_solicitud" && d.solicitudId === solicitud.id);

/** Adjuntos que no caen en ningún requisito: se listan aparte para no ocultar nada. */
export function sinRequisito(documentos: Documento[], requisitos: RequisitoRespaldo[], categoria: Categoria) {
  const claves = new Set(requisitos.map((r) => r.requisito));
  const mostrados = new Set(requisitos.flatMap((r) => documentosDe(documentos, r.requisito, categoria, claves)).map((d) => d.id));
  for (const d of documentos.filter((x) => mostrados.has(x.id) && x.tipo === "solicitud_pago"))
    for (const r of recepcionesDe(documentos, d)) mostrados.add(r.id);
  return documentos.filter((d) => !mostrados.has(d.id));
}

const hora = (iso: string) => new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/La_Paz" }).format(new Date(iso));
export const fechaCorta = (iso: string) => new Intl.DateTimeFormat("es-BO", { day: "numeric", month: "short", timeZone: "America/La_Paz" }).format(new Date(iso));

/** La lista de archivos no informa quién subió cada uno ni desde qué sistema. */
export const metaDocumento = (d: Documento) =>
  `${plural(d.archivos.length, "archivo", "archivos")} · ${hora(d.archivos[d.archivos.length - 1].creado_en)}`;

export function chipRequisito(r: RequisitoRespaldo): { tono: Tono; texto: string } | null {
  if (r.estado === "no_requerido") return { tono: "gr", texto: "No requerido" };
  if (r.obligatorio) return { tono: r.estado === "cargado" ? "ok" : "rj", texto: "Obligatorio" };
  if (r.opcional) return { tono: "gr", texto: "Opcional" };
  return null;
}

export function lineaRequisito(r: RequisitoRespaldo, categoria: Categoria, extra: { titulo: string; documentos: number; solicitudes: number; conRecepcion: number }) {
  if (r.estado === "no_requerido")
    return ["No requerido", r.excepcion_motivo && `«${r.excepcion_motivo}»`, [r.excepcion_por, r.excepcion_en && hora(r.excepcion_en)].filter(Boolean).join(" ")]
      .filter(Boolean).join(" · ");
  if (r.requisito === "titulo") {
    if (r.estado === "cargado") return extra.titulo ? `Guardado: «${extra.titulo}»` : "Guardado";
    return r.obligatorio ? "Obligatorio · sin título todavía" : "Opcional · no cuenta para el avance";
  }
  if (r.requisito === "recepcion_solicitud") {
    if (!extra.solicitudes) return "Se carga junto a cada solicitud de pago";
    if (r.estado === "cargado") return "Cada solicitud tiene su constancia";
    return `${extra.conRecepcion} de ${extra.solicitudes} solicitudes con su constancia · se adjunta desde la solicitud`;
  }
  if (r.estado === "cargado") return plural(extra.documentos || r.documentos, "documento cargado", "documentos cargados");
  if (r.opcional) return "Opcional · no cuenta para el avance";
  const admite = r.requisito === "comprobante_pago"
    ? ` · admite ${tiposDeRequisito(r.requisito, categoria).map((t) => TIPO_DOCUMENTO_TXT[t]).join(", ")}` : "";
  return `${r.estado === "espera_pago" ? "Llega con el pago" : "Falta"}${admite}`;
}

/** Estado en la ventana del pedido. */
export function estadoVentana(r: ResumenRespaldo) {
  if (r.completo) return "Completo";
  if (r.falta_obligatorio) return "Falta lo obligatorio";
  return r.pendientes === 0 ? "Solo falta el comprobante" : "Incompleto";
}

/** Estado en la pantalla Documentos. */
export function estadoLista(r: ResumenRespaldo): { tono: Tono; texto: string } {
  if (r.completo) return { tono: "ok", texto: "Completo" };
  if (r.falta_obligatorio) return { tono: "rj", texto: "Falta lo obligatorio" };
  if (r.pendientes === 0) return { tono: "gr", texto: "Espera el pago" };
  return { tono: "amb", texto: plural(r.pendientes, "documento pendiente", "documentos pendientes") };
}

export const porcentajeRespaldo = (r: ResumenRespaldo) => (r.total ? Math.round((r.cumplidos / r.total) * 100) : 100);

export type DatosDocumento = {
  tipo: TipoDocumento;
  /** Un uuid por documento; varios archivos lo comparten. */
  documentoId: string;
  referencia?: string | null;
  /** Solo para recepcion_solicitud: documento_id de la solicitud. */
  solicitudId?: string | null;
};

/** Metadatos exactamente como los espera la política de Storage del Seller. */
export function metadataAdjunto(nombre: string, d: DatosDocumento): Record<string, string> {
  const referencia = (d.referencia ?? "").trim().slice(0, 100).trim();
  const recepcion = d.tipo === "recepcion_solicitud";
  if (recepcion && !d.solicitudId) throw new Error("Falta la solicitud a la que pertenece la constancia.");
  return {
    nombre,
    tipo_documento: d.tipo,
    documento_id: d.documentoId,
    ...(referencia ? { referencia } : {}),
    ...(recepcion ? { solicitud_id: d.solicitudId! } : {}),
  };
}

export const MOTIVOS_NO_REQUERIDO = ["El cliente no lo emite", "Se entregó con otro pedido", "Acordado con el cliente"];

/** La base exige entre 3 y 300 caracteres. */
export function errorMotivoNoRequerido(motivo: string) {
  const limpio = motivo.trim();
  if (!limpio) return "Escribe el motivo: queda registrado";
  if (limpio.length < 3) return "El motivo necesita al menos 3 caracteres";
  if (limpio.length > 300) return "El motivo admite hasta 300 caracteres";
  return null;
}

export type PagoConComprobante = { medio: string; monto: string; confirmado_en: string | null; path: string; nombre: string };

/** Primer pago confirmado cuyo comprobante sirve como respaldo de esta categoría. */
export function comprobanteUtilizable<T extends { medio: string }>(pagos: T[], categoria: Categoria) {
  for (const pago of pagos) {
    const tipo = tipoComprobanteDeMedio(pago.medio, categoria);
    if (tipo) return { pago, tipo };
  }
  return null;
}

/** Pedidos con alguna entrega registrada (las partidas anuladas no llegan aquí). */
export const pedidosEntregados = (partidas: { pedido_id: number | null; fecha_entrega: string | null }[]) =>
  new Set(partidas.filter((p) => p.pedido_id != null && p.fecha_entrega).map((p) => p.pedido_id!));

/** Roles que la política de Storage deja subir (admin, gerente, supervisor, almacén). */
export const puedeSubirDocumentos = (rol: string | null) => rol !== null && ["admin", "gerente", "supervisor", "almacen"].includes(rol);
