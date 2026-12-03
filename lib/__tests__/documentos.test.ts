import { describe, expect, it, vi } from "vitest";
import {
  agruparDocumentos, chipRequisito, comprobanteUtilizable, documentosDe, errorMotivoNoRequerido, estadoLista, estadoVentana,
  metadataAdjunto, puedeSubirDocumentos, sinRequisito, type ArchivoRespaldo,
} from "@/lib/documentos";
import { subirArchivos } from "@/lib/documentos-datos";
import type { RequisitoRespaldo, ResumenRespaldo } from "@/lib/cobros";

const archivo = (ruta: string, tipo: string | null, extra: Partial<ArchivoRespaldo> = {}): ArchivoRespaldo => ({
  ruta, nombre: `${ruta}.pdf`, tipo: "application/pdf", bytes: 10, creado_en: "2026-12-02T14:00:00Z",
  tipo_documento: tipo, documento_id: null, referencia: null, solicitud_id: null, ...extra,
});

describe("metadatos de subida", () => {
  it("varios archivos reutilizan el documento_id y la referencia va recortada", () => {
    const documento = { tipo: "factura" as const, documentoId: "doc-1", referencia: "  F-123  " };
    expect(metadataAdjunto("a.pdf", documento)).toEqual({ nombre: "a.pdf", tipo_documento: "factura", documento_id: "doc-1", referencia: "F-123" });
    expect(metadataAdjunto("b.pdf", documento).documento_id).toBe("doc-1");
  });
  it("limita la referencia a 100 caracteres y la omite si queda vacía", () => {
    expect(metadataAdjunto("a", { tipo: "factura", documentoId: "d", referencia: "x".repeat(140) }).referencia).toHaveLength(100);
    expect(metadataAdjunto("a", { tipo: "factura", documentoId: "d", referencia: "   " })).not.toHaveProperty("referencia");
  });
  it("solo la constancia de recepción lleva solicitud_id, y no puede faltarle", () => {
    expect(metadataAdjunto("a", { tipo: "recepcion_solicitud", documentoId: "d", solicitudId: "s-1" }).solicitud_id).toBe("s-1");
    expect(metadataAdjunto("a", { tipo: "factura", documentoId: "d", solicitudId: "s-1" })).not.toHaveProperty("solicitud_id");
    expect(() => metadataAdjunto("a", { tipo: "recepcion_solicitud", documentoId: "d" })).toThrow();
  });
});

describe("usar el comprobante del pago confirmado", () => {
  it.each([
    ["SIGEP", "institucional", "comprobante_sigep"],
    ["CHEQUE", "institucional", "foto_cheque"],
    ["TRANSFERENCIA", "corporativo", "voucher_pago"],
    ["DEPOSITO", "mayoreo", "voucher_pago"],
    ["QR", "corporativo", "comprobante_pago"],
    ["EFECTIVO", "mayoreo", "comprobante_pago"],
  ] as const)("%s en %s es %s", (medio, categoria, tipo) => {
    expect(comprobanteUtilizable([{ medio }], categoria)?.tipo).toBe(tipo);
  });
  it("no hay botón para institucional con QR o efectivo, ni SIGEP fuera de institucional", () => {
    expect(comprobanteUtilizable([{ medio: "QR" }], "institucional")).toBeNull();
    expect(comprobanteUtilizable([{ medio: "EFECTIVO" }], "institucional")).toBeNull();
    expect(comprobanteUtilizable([{ medio: "SIGEP" }], "corporativo")).toBeNull();
  });
});

describe("agrupar documentos", () => {
  const archivos = [
    archivo("1/a", "solicitud_pago", { documento_id: "s1" }), archivo("1/b", "solicitud_pago", { documento_id: "s1" }),
    archivo("1/c", "recepcion_solicitud", { documento_id: "r1", solicitud_id: "s1" }),
    archivo("1/d", "constancia_recepcion", { documento_id: "k1" }), archivo("1/e", null),
  ];
  const documentos = agruparDocumentos(archivos);
  const requisito = (r: string) => ({ requisito: r }) as RequisitoRespaldo;

  it("une los archivos del mismo documento_id y deja sin anexar los antiguos", () => {
    expect(documentos.find((d) => d.id === "s1")?.archivos).toHaveLength(2);
    expect(documentos.find((d) => d.id === "1/e")?.documentoId).toBeNull();
  });
  it("la constancia va bajo el acta cuando la base ya no la pide aparte", () => {
    expect(documentosDe(documentos, "acta_entrega", "institucional", new Set(["acta_entrega", "constancia_recepcion"]))).toHaveLength(0);
    expect(documentosDe(documentos, "acta_entrega", "institucional", new Set(["acta_entrega"])).map((d) => d.id)).toEqual(["k1"]);
  });
  it("ningún adjunto queda oculto", () => {
    expect(sinRequisito(documentos, [requisito("solicitud_pago")], "institucional").map((d) => d.id)).toEqual(["k1", "1/e"]);
  });
});

describe("estados y permisos", () => {
  const resumen = (r: Partial<ResumenRespaldo>): ResumenRespaldo => ({ pedido_id: 1, total: 5, cumplidos: 2, completo: false, falta_obligatorio: false, pendientes: 3, espera_pago: false, ...r });
  it("nombra el estado en la ventana y en la lista", () => {
    expect(estadoVentana(resumen({ completo: true }))).toBe("Completo");
    expect(estadoVentana(resumen({ falta_obligatorio: true }))).toBe("Falta lo obligatorio");
    expect(estadoVentana(resumen({ pendientes: 0, espera_pago: true }))).toBe("Solo falta el comprobante");
    expect(estadoVentana(resumen({}))).toBe("Incompleto");
    expect(estadoLista(resumen({ pendientes: 0 })).texto).toBe("Espera el pago");
    expect(estadoLista(resumen({ pendientes: 1 })).texto).toBe("1 documento pendiente");
  });
  it("el chip obligatorio es rojo hasta cargarse", () => {
    const r = { obligatorio: true, opcional: false } as RequisitoRespaldo;
    expect(chipRequisito({ ...r, estado: "falta" })).toEqual({ tono: "rj", texto: "Obligatorio" });
    expect(chipRequisito({ ...r, estado: "cargado" })?.tono).toBe("ok");
    expect(chipRequisito({ ...r, estado: "no_requerido" })?.texto).toBe("No requerido");
  });
  it("valida el motivo como la base y limita quién sube", () => {
    expect(errorMotivoNoRequerido("  ")).toBe("Escribe el motivo: queda registrado");
    expect(errorMotivoNoRequerido("no")).toContain("3 caracteres");
    expect(errorMotivoNoRequerido("El cliente no lo emite")).toBeNull();
    expect(["admin", "gerente", "auditor", "caja", null].map(puedeSubirDocumentos)).toEqual([true, true, false, false, false]);
  });
});

describe("subida", () => {
  const supabase = (upload: () => unknown, existe: boolean) => {
    const storage = { upload: vi.fn(async () => upload()), exists: vi.fn(async () => ({ data: existe })) };
    return { storage, cliente: { storage: { from: vi.fn(() => storage) } } as never };
  };
  const pendiente = { id: "uuid-1", archivo: new File(["x"], "a.pdf", { type: "application/pdf" }), tipo: "application/pdf" };
  const documento = { tipo: "factura" as const, documentoId: "doc-1" };

  it("usa la convención del Seller", async () => {
    const { storage, cliente } = supabase(() => ({ error: null }), false);
    expect((await subirArchivos(cliente, 831, [pendiente], documento)).fallidos).toEqual([]);
    expect(storage.upload).toHaveBeenCalledWith("831/uuid-1", expect.anything(), {
      cacheControl: "0", upsert: false, metadata: { nombre: "a.pdf", tipo_documento: "factura", documento_id: "doc-1" },
    });
  });
  it("si se pierde la respuesta pero el archivo existe, no es un error", async () => {
    const { cliente } = supabase(() => ({ error: new Error("Failed to fetch") }), true);
    expect((await subirArchivos(cliente, 831, [pendiente], documento)).fallidos).toEqual([]);
  });
  it("si no existe, devuelve el archivo para reintentar en la misma ruta", async () => {
    const { cliente } = supabase(() => ({ error: new Error("Failed to fetch") }), false);
    expect((await subirArchivos(cliente, 831, [pendiente], documento)).fallidos).toEqual([pendiente]);
  });
});
