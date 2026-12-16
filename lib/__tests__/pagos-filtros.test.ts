import { describe, expect, it } from "vitest";
import { filtrarPagos, ordenarPagos, FILTROS_PAGOS_INICIALES, type FiltrosPagos } from "../pagos-filtros";
import type { Pago } from "../use-cobros";

const base: Pago = {
  id: 1, cliente_id: 1, monto: "100.00", medio: "EFECTIVO", estado: "PROPUESTO", referencia: null,
  creado_por: "x", creado_en: "2026-12-15T12:00:00Z", confirmado_en: null, confirmado_por: null,
  rechazado_en: null, motivo_rechazo: null, evidencia_id: null, no_imputar: false, anticipo_motivo: null, anticipo_detalle: null,
};
const p = (o: Partial<Pago>): Pago => ({ ...base, ...o });
const nombre = (id: number) => ({ 1: "José Pérez", 2: "Ana Zeta", 3: "Beto" } as Record<number, string>)[id] ?? `#${id}`;
const f = (o: Partial<FiltrosPagos> = {}): FiltrosPagos => ({ ...FILTROS_PAGOS_INICIALES, ...o });
const HOY = "2026-12-15";

const ids = (l: Pago[]) => l.map((x) => x.id);

describe("filtrarPagos", () => {
  const confHoy = p({ id: 10, estado: "CONFIRMADO", confirmado_en: "2026-12-15T15:00:00Z" });
  const conf3d = p({ id: 11, estado: "ACREDITADO", confirmado_en: "2026-12-12T15:00:00Z" });
  const conf20d = p({ id: 12, estado: "CONFIRMADO", confirmado_en: "2025-11-25T15:00:00Z" });
  const confMes = p({ id: 13, estado: "CONFIRMADO", confirmado_en: "2026-11-25T15:00:00Z" });
  const rech = p({ id: 20, estado: "RECHAZADO", creado_en: "2026-12-01T10:00:00Z" });
  const pend = p({ id: 30 });
  const todos = [confHoy, conf3d, confMes, conf20d, rech, pend];

  it("por defecto: confirmados solo de hoy, pendientes y rechazados siempre", () => {
    expect(ids(filtrarPagos(todos, f(), HOY, nombre)).sort()).toEqual([10, 20, 30]);
  });
  it("el período amplía solo a los confirmados", () => {
    expect(ids(filtrarPagos(todos, f({ periodo: "7d" }), HOY, nombre)).sort()).toEqual([10, 11, 20, 30]);
    expect(ids(filtrarPagos(todos, f({ periodo: "30d" }), HOY, nombre)).sort()).toEqual([10, 11, 13, 20, 30]);
  });
  it("filtra por estado", () => {
    expect(ids(filtrarPagos(todos, f({ estado: "por_verificar" }), HOY, nombre))).toEqual([30]);
    expect(ids(filtrarPagos(todos, f({ estado: "rechazados" }), HOY, nombre))).toEqual([20]);
    expect(ids(filtrarPagos(todos, f({ estado: "confirmados", periodo: "7d" }), HOY, nombre)).sort()).toEqual([10, 11]);
  });
  it("filtra por medio y por comprobante", () => {
    const l = [p({ id: 1, medio: "QR", evidencia_id: 5 }), p({ id: 2, medio: "EFECTIVO" })];
    expect(ids(filtrarPagos(l, f({ medio: "QR" }), HOY, nombre))).toEqual([1]);
    expect(ids(filtrarPagos(l, f({ comprobante: "con" }), HOY, nombre))).toEqual([1]);
    expect(ids(filtrarPagos(l, f({ comprobante: "sin" }), HOY, nombre))).toEqual([2]);
  });
  it("busca por cliente sin importar tildes ni mayúsculas, y por referencia", () => {
    const l = [p({ id: 1, cliente_id: 1 }), p({ id: 2, cliente_id: 2, referencia: "TRF-998" })];
    expect(ids(filtrarPagos(l, f({ busqueda: "jose" }), HOY, nombre))).toEqual([1]);
    expect(ids(filtrarPagos(l, f({ busqueda: "trf-998" }), HOY, nombre))).toEqual([2]);
  });
  it("un confirmado sin fecha de confirmación no entra", () => {
    expect(filtrarPagos([p({ id: 1, estado: "CONFIRMADO" })], f(), HOY, nombre)).toEqual([]);
  });
});

describe("ordenarPagos", () => {
  const l = [
    p({ id: 1, cliente_id: 2, monto: "50.00", creado_en: "2026-12-10T10:00:00Z" }),
    p({ id: 2, cliente_id: 3, monto: "1200.50", creado_en: "2026-12-14T10:00:00Z" }),
    p({ id: 3, cliente_id: 1, monto: "9.99", creado_en: "2026-12-12T10:00:00Z" }),
  ];
  it("por antigüedad", () => {
    expect(ids(ordenarPagos(l, "antiguos", nombre))).toEqual([1, 3, 2]);
    expect(ids(ordenarPagos(l, "recientes", nombre))).toEqual([2, 3, 1]);
  });
  it("por monto con decimales exactos", () => {
    expect(ids(ordenarPagos(l, "monto_desc", nombre))).toEqual([2, 1, 3]);
    expect(ids(ordenarPagos(l, "monto_asc", nombre))).toEqual([3, 1, 2]);
  });
  it("por cliente y desempata por id; no muta la entrada", () => {
    const copia = [...l];
    expect(ids(ordenarPagos(l, "cliente", nombre))).toEqual([1, 2, 3]); // Ana, Beto, José
    expect(l).toEqual(copia);
  });
});

import { filtrosActivos, filtrosAParams, filtrosDesdeParams } from "../pagos-filtros";

describe("filtros en la URL", () => {
  it("ida y vuelta conserva los filtros y los parámetros ajenos", () => {
    const f = f2({ busqueda: "ana", estado: "rechazados", periodo: "7d", medio: "QR", comprobante: "sin", orden: "monto_desc" });
    const p = filtrosAParams(f, new URLSearchParams("pago=12"));
    expect(p.get("pago")).toBe("12");
    expect(filtrosDesdeParams(p)).toEqual(f);
  });
  it("los valores por defecto no ensucian la URL", () => {
    expect(filtrosAParams(FILTROS_PAGOS_INICIALES, new URLSearchParams()).toString()).toBe("");
  });
  it("un valor desconocido cae al valor por defecto", () => {
    expect(filtrosDesdeParams(new URLSearchParams("estado=raro&orden=x"))).toEqual(FILTROS_PAGOS_INICIALES);
  });
  it("lista solo los filtros activos, sin la búsqueda", () => {
    const activos = filtrosActivos(f2({ busqueda: "x", medio: "QR", comprobante: "sin" }), (m) => `medio ${m}`);
    expect(activos).toEqual([{ clave: "medio", etiqueta: "medio QR" }, { clave: "comprobante", etiqueta: "Sin comprobante" }]);
  });
});
function f2(o: Partial<FiltrosPagos>): FiltrosPagos { return { ...FILTROS_PAGOS_INICIALES, ...o }; }
