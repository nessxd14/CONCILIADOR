import { describe, expect, it } from "vitest";
import { chipSeguimiento, errorMotivoRechazo, filaDeuda, textoBanner, type Seguimiento } from "@/lib/cobros";
import { filasDeudas, indices, pedidosDelPeriodo, filasDocumentos } from "@/lib/filas-cobros";
import type { Cobros, Pedido } from "@/lib/use-cobros";

const seg = (extra: Partial<Seguimiento>): Seguimiento => ({
  cliente_id: 1, proxima_fecha: null, gestionado_hoy_en: null, ultimo_contacto_en: null, ultima_nota: null, toca_hoy: false, ...extra,
});

describe("aviso del día", () => {
  it("junta las tres cosas y prioriza los pagos", () => {
    expect(textoBanner("Rony", { pagos: 2, cobros: 1, documentos: 3 })).toEqual({
      texto: "Rony, hoy revisa: 2 pagos por verificar, 1 cobro y 3 pedidos con documentos", boton: "Revisar pagos",
    });
  });
  it("sin pagos ofrece cobros y, sin cobros, documentos", () => {
    expect(textoBanner("Rony", { pagos: 0, cobros: 2, documentos: 1 }).boton).toBe("Ver cobros");
    expect(textoBanner("Rony", { pagos: 0, cobros: 0, documentos: 1 }).boton).toBe("Ver documentos");
  });
  it("solo dice que está al día cuando todo se pudo consultar", () => {
    expect(textoBanner("Rony", { pagos: 0, cobros: 0, documentos: 0 })).toEqual({ texto: "Rony, por hoy está todo al día.", boton: null });
    expect(textoBanner("", { pagos: null, cobros: 0, documentos: 0 }).texto).toBe("No pudimos revisar todos los pendientes de hoy.");
    expect(textoBanner("Rony", { pagos: null, cobros: 1, documentos: 0 }).texto).toContain("(hay datos no disponibles)");
  });
});

describe("fila de deuda", () => {
  it("calcula lo que quedaría sin pasar de cero y sin errores de coma flotante", () => {
    expect(filaDeuda({ saldo_confirmado: "1000.30", monto_en_revision: "736.10" }, null))
      .toMatchObject({ debe: "1000.30", porVerificar: "736.10", hayPorVerificar: true, queda: "264.20", nPedidos: null, dias: null });
    expect(filaDeuda({ saldo_confirmado: "100", monto_en_revision: "150" }, []).queda).toBe("0.00");
  });
  it("cuenta solo los pedidos abiertos con saldo", () => {
    const partida = (pendiente: string, estado: string) => ({ pendiente, estado, fecha_entrega: null, creado_en: "2026-11-01T12:00:00Z" });
    expect(filaDeuda({ saldo_confirmado: "10", monto_en_revision: "0" }, [partida("10", "ABIERTA"), partida("0", "ABIERTA"), partida("5", "PAGADA")]).nPedidos).toBe(1);
  });
});

describe("contadores de las pestañas", () => {
  const pedido = (id: number, creado_en: string, estado = "COMPLETADO"): Pedido => ({ id, numero: `P-${id}`, categoria: "INSTITUCIONAL", estado, creado_en, cliente_id: 7, total: "100" });
  const datos = {
    hoy: "2026-12-02",
    pedidos: [pedido(1, "2026-12-02T14:00:00Z"), pedido(2, "2026-11-28T14:00:00Z"), pedido(3, "2026-10-01T14:00:00Z")],
    clientes: [
      { cliente_id: 1, cliente: "A", categoria: "INSTITUCIONAL", saldo_confirmado: "50", monto_en_revision: "0" },
      { cliente_id: 2, cliente: "B", categoria: "CORPORATIVO", saldo_confirmado: "0", monto_en_revision: "0" },
      { cliente_id: 3, cliente: "C", categoria: "MAYORISTA", saldo_confirmado: "90", monto_en_revision: "0" },
    ],
    // 1 y 2 ya tienen entrega registrada; el 3 está completado sin entrega.
    partidas: [1, 2].map((id) => ({ partida_id: id, pedido_id: id, cliente_id: 99, estado: "ABIERTA", pendiente: "0", fecha_entrega: "2026-11-01", creado_en: "2026-11-01T12:00:00Z" })),
    clientesHermes: [], pagos: [], preparacion: [], conNota: new Set(), revisiones: [], requisitos: new Map(), seguimiento: new Map(),
    respaldo: new Map([[1, { pedido_id: 1, total: 5, cumplidos: 2, completo: false, falta_obligatorio: true, pendientes: 3, espera_pago: false }],
      [2, { pedido_id: 2, total: 5, cumplidos: 5, completo: true, falta_obligatorio: false, pendientes: 0, espera_pago: false }]]),
  } as unknown as Cobros;

  it("Actividad respeta el período en hora de La Paz", () => {
    expect(pedidosDelPeriodo(datos.pedidos!, "hoy", datos.hoy).map((p) => p.id)).toEqual([1]);
    expect(pedidosDelPeriodo(datos.pedidos!, "30", datos.hoy).map((p) => p.id)).toEqual([1, 2]);
  });
  it("Deudas tiene un cliente por fila, de mayor a menor", () => {
    expect(filasDeudas(datos, indices(datos))!.map((f) => f.cliente)).toEqual(["C", "A"]);
  });
  it("Documentos solo cuenta despachados con pendientes", () => {
    expect(filasDocumentos(datos)!.map((f) => f.id)).toEqual([1]);
    expect(filasDocumentos({ ...datos, respaldo: null })).toBeNull();
    expect(filasDocumentos({ ...datos, partidas: null })).toBeNull();
    expect(filasDocumentos({ ...datos, partidas: [] })).toEqual([]);
  });
});

describe("etiqueta de seguimiento", () => {
  const hoy = "2026-12-02";
  it("avisa cuando toca cobrar hoy", () => {
    expect(chipSeguimiento(seg({ toca_hoy: true, proxima_fecha: hoy }), hoy)).toMatchObject({ chip: { texto: "Cobrar hoy", tono: "amb" }, botonFecha: "Otra fecha" });
  });
  it("muestra la fecha programada y permite cambiarla", () => {
    expect(chipSeguimiento(seg({ proxima_fecha: "2026-12-05" }), hoy)).toMatchObject({ chip: { texto: "Programado · 5 dic", tono: "az" }, botonFecha: "Cambiar fecha" });
  });
  it("una gestión de hoy reemplaza la etiqueta", () => {
    expect(chipSeguimiento(seg({ toca_hoy: true, gestionado_hoy_en: "2026-12-02T21:42:00Z" }), hoy))
      .toMatchObject({ chip: null, gestionado: "Gestionado hoy · 17:42" });
  });
  it("sin registro no inventa nada", () => {
    expect(chipSeguimiento(undefined, hoy)).toMatchObject({ chip: null, gestionado: null });
  });
});

describe("motivo de rechazo", () => {
  it("exige texto entre 3 y 300 caracteres", () => {
    expect(errorMotivoRechazo("   ")).toBe("Escribe el motivo del rechazo");
    expect(errorMotivoRechazo("no")).toMatch("entre 3 y 300");
    expect(errorMotivoRechazo("x".repeat(301))).toMatch("entre 3 y 300");
    expect(errorMotivoRechazo("No llegó al banco")).toBeNull();
  });
});
