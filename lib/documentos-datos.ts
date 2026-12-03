/**
 * Acceso a los documentos de respaldo. Es el mismo almacén del Seller: bucket
 * pedido-adjuntos y funciones de seller_adjuntos expuestas en public. Los
 * archivos no se borran. La base vuelve a comprobar permisos y reglas.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararAdjunto } from "./adjuntos/preparar";
import type { Categoria, RequisitoRespaldo, ResumenRespaldo } from "./cobros";
import { comprobanteUtilizable, metadataAdjunto, pedidosEntregados, type ArchivoRespaldo, type DatosDocumento, type PagoConComprobante, type TipoDocumento } from "./documentos";
import { leerPaginas } from "./paginate";
import { trozos } from "./trozos";
import { BUCKET_DOCUMENTOS } from "./uploads";

type Cliente = SupabaseClient<any, any>;

export const BUCKET_ADJUNTOS = "pedido-adjuntos";
/** Avisa al menú que cambió el respaldo de algún pedido. */
export const EVENTO_DOCUMENTOS = "documentos:cambio";
const PAGINA = 100;

const publico = (supabase: Cliente) => supabase.schema("public");

async function rpc<T>(supabase: Cliente, nombre: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await publico(supabase).rpc(nombre, args);
  if (error) throw error;
  return data as T;
}

export async function listarArchivos(supabase: Cliente, pedidoId: number) {
  const archivos: ArchivoRespaldo[] = [];
  let cursor = "";
  for (;;) {
    const filas = (await rpc<ArchivoRespaldo[] | null>(supabase, "pedido_adjuntos_listar_respaldo", { p_pedido_id: pedidoId, p_despues_de: cursor })) ?? [];
    archivos.push(...filas);
    if (filas.length < PAGINA) return archivos;
    cursor = filas[filas.length - 1].ruta;
  }
}

export type Respaldo = {
  requisitos: RequisitoRespaldo[];
  resumen: ResumenRespaldo;
  archivos: ArchivoRespaldo[];
  titulo: string;
};

export async function leerRespaldo(supabase: Cliente, pedidoId: number): Promise<Respaldo> {
  const ids = [pedidoId];
  const [requisitos, resumen, archivos, titulo] = await Promise.all([
    rpc<RequisitoRespaldo[] | null>(supabase, "pedido_respaldo_estado", { p_pedido_ids: ids }),
    rpc<ResumenRespaldo[] | null>(supabase, "pedido_respaldo_resumen", { p_pedido_ids: ids }),
    listarArchivos(supabase, pedidoId),
    rpc<string | null>(supabase, "pedido_adjuntos_titulo_proceso", { p_pedido_id: pedidoId }),
  ]);
  // Sin permiso de lectura las funciones devuelven vacío: no es "nada que pedir".
  if (!resumen?.[0]) throw new Error("No se pudo leer el respaldo de este pedido.");
  return { requisitos: requisitos ?? [], resumen: resumen[0], archivos, titulo: titulo?.trim() ?? "" };
}

export async function guardarTitulo(supabase: Cliente, pedidoId: number, titulo: string) {
  return rpc<string>(supabase, "pedido_adjuntos_guardar_proceso", { p_pedido_id: pedidoId, p_titulo: titulo.trim().slice(0, 160) });
}

export async function marcarNoRequerido(supabase: Cliente, pedidoId: number, requisito: string, motivo: string) {
  await rpc(supabase, "pedido_respaldo_marcar_no_requerido", { p_pedido_id: pedidoId, p_requisito: requisito, p_motivo: motivo.trim() });
}

export async function volverAPedir(supabase: Cliente, pedidoId: number, requisito: string) {
  await rpc(supabase, "pedido_respaldo_volver_a_pedir", { p_pedido_id: pedidoId, p_requisito: requisito });
}

export type Pendiente = { id: string; archivo: File; tipo: string };

/** Valida y comprime todo antes de subir: un documento no queda a medias por un archivo inválido. */
export async function prepararArchivos(archivos: File[]) {
  const listos: Pendiente[] = [];
  const errores: string[] = [];
  for (const archivo of archivos) {
    const resultado = await prepararAdjunto(archivo);
    if ("error" in resultado) errores.push(`${archivo.name}: ${resultado.error}`);
    else listos.push({ id: crypto.randomUUID(), ...resultado });
  }
  return { listos, errores };
}

/** Devuelve los que no se pudieron guardar; reintentarlos reutiliza la misma ruta. */
export async function subirArchivos(supabase: Cliente, pedidoId: number, pendientes: Pendiente[], documento: DatosDocumento) {
  const fallidos: Pendiente[] = [];
  let motivo: unknown = null;
  const storage = supabase.storage.from(BUCKET_ADJUNTOS);
  for (const pendiente of pendientes) {
    const { id, archivo, tipo } = pendiente;
    const ruta = `${pedidoId}/${id}`;
    try {
      const { error } = await storage.upload(ruta, archivo.type === tipo ? archivo : archivo.slice(0, archivo.size, tipo), {
        cacheControl: "0", upsert: false, metadata: metadataAdjunto(archivo.name, documento),
      });
      if (error) {
        // Si se perdió la respuesta de una carga, el mismo UUID identifica el objeto ya guardado.
        const { data: existe } = await storage.exists(ruta);
        if (!existe) throw error;
      }
    } catch (e) {
      motivo = e;
      fallidos.push(pendiente);
    }
  }
  return { fallidos, motivo };
}

export function mensajeSubida(error: unknown) {
  const mensaje = (error as { message?: string } | null)?.message ?? "";
  if (/row-level security|unauthorized|403/i.test(mensaje)) return "La base no permitió guardar el archivo. Revisa tu rol y el tipo de documento.";
  if (!mensaje || /fetch|network/i.test(mensaje)) return "No se pudo conectar. Reintenta.";
  return `No se pudo guardar: ${mensaje}`;
}

/** URL temporal para ver un archivo (60 s). */
export async function urlArchivo(supabase: Cliente, ruta: string) {
  const { data, error } = await supabase.storage.from(BUCKET_ADJUNTOS).createSignedUrl(ruta, 60);
  if (error || !data) throw error ?? new Error("Sin enlace");
  return data.signedUrl;
}

export async function descargarArchivo(supabase: Cliente, ruta: string, nombre: string) {
  const { data, error } = await supabase.storage.from(BUCKET_ADJUNTOS).download(ruta);
  if (error || !data) throw error ?? new Error("Sin archivo");
  const url = URL.createObjectURL(data);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Un pedido está despachado cuando alguna partida vigente tiene fecha de entrega. */
export async function contarPedidosPendientes(supabase: Cliente) {
  const [partidas, pedidos] = await Promise.all([
    todas<{ pedido_id: number | null; fecha_entrega: string | null }>((a, b) => supabase.from("v_partida_estado").select("pedido_id, fecha_entrega").in("estado", ["ABIERTA", "PAGADA"]).not("fecha_entrega", "is", null).order("partida_id").range(a, b)),
    todas<{ id: number }>((a, b) => publico(supabase).from("pedido").select("id").in("categoria", ["INSTITUCIONAL", "CORPORATIVO", "MAYOR"]).neq("estado", "CANCELADO").order("id").range(a, b)),
  ]);
  const entregados = pedidosEntregados(partidas);
  const ids = pedidos.map((p) => p.id).filter((id) => entregados.has(id));
  const resumen = (await Promise.all(trozos(ids, 200).map((x) => rpc<ResumenRespaldo[] | null>(supabase, "pedido_respaldo_resumen", { p_pedido_ids: x })))).flatMap((r) => r ?? []);
  if (ids.length && !resumen.length) throw new Error("Sin lectura de respaldos");
  return resumen.filter((r) => r.pendientes > 0).length;
}

async function todas<T>(consulta: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const res = await leerPaginas<T>((a, b) => consulta(a, b) as PromiseLike<{ data: T[] | null; error: { message: string } | null }>);
  if (res.error) throw res.error;
  return res.data ?? [];
}

type PagoFila = { id: number; medio: string; monto: string; confirmado_en: string | null; evidencia_id: number | null };

/** Comprobante de un pago confirmado de este pedido que sirve como respaldo; null si no hay. */
export async function comprobanteConfirmado(supabase: Cliente, pedidoId: number, categoria: Categoria): Promise<{ pago: PagoConComprobante; tipo: TipoDocumento } | null> {
  const datos = async <T,>(consulta: PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await consulta;
    if (error) throw error;
    return (data ?? []) as T[];
  };
  const partidas = await datos<{ partida_id: number }>(supabase.from("v_partida_estado").select("partida_id, estado").eq("pedido_id", pedidoId).in("estado", ["ABIERTA", "PAGADA"]));
  if (!partidas.length) return null;
  const aplicaciones = await datos<{ pago_id: number }>(supabase.from("pago_aplicacion").select("pago_id").in("partida_id", partidas.map((p) => p.partida_id)));
  if (!aplicaciones.length) return null;
  const pagos = await datos<PagoFila>(supabase.from("pago").select("id, medio, monto, confirmado_en, evidencia_id")
    .in("id", [...new Set(aplicaciones.map((a) => a.pago_id))]).in("estado", ["CONFIRMADO", "ACREDITADO"]).order("confirmado_en", { ascending: false }));

  for (const pago of pagos) {
    if (!comprobanteUtilizable([pago], categoria)) continue;
    let archivo: { path: string; nombre: string | null } | null = null;
    if (pago.evidencia_id) {
      const [e] = await datos<{ storage_path: string; nombre_original: string | null }>(supabase.from("evidencia").select("storage_path, nombre_original").eq("id", pago.evidencia_id));
      if (e) archivo = { path: e.storage_path, nombre: e.nombre_original };
    } else {
      const [a] = await datos<{ comprobante_path: string | null; comprobante_nombre: string | null }>(supabase.from("v_anticipo_cliente").select("comprobante_path, comprobante_nombre").eq("pago_id", pago.id));
      if (a?.comprobante_path) archivo = { path: a.comprobante_path, nombre: a.comprobante_nombre };
    }
    if (!archivo) continue;
    return comprobanteUtilizable([{ medio: pago.medio, monto: pago.monto, confirmado_en: pago.confirmado_en, path: archivo.path, nombre: archivo.nombre ?? "comprobante" }], categoria);
  }
  return null;
}

/** Baja la evidencia del pago para volver a subirla como documento de respaldo. */
export async function archivoDeEvidencia(supabase: Cliente, pago: PagoConComprobante) {
  const { data, error } = await supabase.storage.from(BUCKET_DOCUMENTOS).createSignedUrl(pago.path, 60);
  if (error || !data) throw error ?? new Error("No se pudo abrir el comprobante del pago.");
  const respuesta = await fetch(data.signedUrl);
  if (!respuesta.ok) throw new Error("No se pudo descargar el comprobante del pago.");
  const blob = await respuesta.blob();
  return new File([blob], pago.nombre, { type: blob.type });
}
