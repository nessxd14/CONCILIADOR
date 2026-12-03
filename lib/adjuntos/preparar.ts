/**
 * Validación y compresión de adjuntos, iguales a las del Seller
 * (pos-cation: domain/orders/pedidoAdjuntos.ts y detalle/prepararAdjunto.ts).
 * El bucket pedido-adjuntos aplica los mismos límites.
 */
import { comprimirImagenAdjunta } from "./comprimirImagenAdjunta";

export const ADJUNTO_MAX_MB = 10;
export const ADJUNTO_MAX_BYTES = ADJUNTO_MAX_MB * 1024 ** 2;
const ADJUNTO_MAX_ORIGEN_MB = 40;
export const admiteCompresion = (tipo: string) => ["application/pdf", "image/jpeg", "image/png"].includes(tipo);

const tiposPorExtension: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  heic: "image/heic", heif: "image/heif", avif: "image/avif", gif: "image/gif",
  tif: "image/tiff", tiff: "image/tiff", bmp: "image/bmp",
};
const tipos = new Set(Object.values(tiposPorExtension));
export const ADJUNTO_ACCEPT = Object.keys(tiposPorExtension).map((extension) => `.${extension}`).join(",");

export function validarAdjunto(archivo: File): { tipo: string } | { error: string } {
  if (!archivo.size) return { error: "El archivo está vacío." };
  const extension = archivo.name.slice(archivo.name.lastIndexOf(".") + 1).toLowerCase();
  const tipo = archivo.type && archivo.type !== "application/octet-stream"
    ? archivo.type.toLowerCase()
    : Object.hasOwn(tiposPorExtension, extension) ? tiposPorExtension[extension] : "";
  if (!tipos.has(tipo)) return { error: "Elige un PDF o una imagen compatible." };
  const limite = admiteCompresion(tipo) ? ADJUNTO_MAX_ORIGEN_MB : ADJUNTO_MAX_MB;
  if (archivo.size > limite * 1024 ** 2) return { error: `Supera el máximo de ${limite} MB.` };
  return { tipo };
}

export async function prepararAdjunto(archivo: File): Promise<{ archivo: File; tipo: string } | { error: string }> {
  const validacion = validarAdjunto(archivo);
  if ("error" in validacion) return validacion;

  const { tipo } = validacion;
  let salida = archivo;
  if (archivo.size >= 256 * 1024 && admiteCompresion(tipo)) {
    try {
      const optimizado = tipo === "application/pdf"
        ? await (await import("./comprimirPdfAdjunto")).comprimirPdfAdjunto(archivo)
        : await comprimirImagenAdjunta(archivo.slice(0, archivo.size, tipo), tipo);
      if (optimizado && optimizado.size < archivo.size) {
        const nombre = optimizado.type === tipo ? archivo.name : `${archivo.name.replace(/\.png$/i, "")}.webp`;
        salida = new File([optimizado], nombre, { type: optimizado.type, lastModified: archivo.lastModified });
      }
    } catch {
      // Los formatos que el navegador no puede recodificar siguen la carga original.
    }
  }
  if (salida.size > ADJUNTO_MAX_BYTES) return { error: `El archivo supera los ${ADJUNTO_MAX_MB} MB permitidos para guardarlo.` };
  return { archivo: salida, tipo: salida === archivo ? tipo : salida.type };
}
