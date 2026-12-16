/**
 * Filtros y orden de la lista de pagos: puros, sin acceso a datos.
 * Los pagos por verificar nunca se ocultan por período: siguen requiriendo acción.
 */
import Decimal from "decimal.js";
import { diaLaPaz } from "./cobros";
import type { Pago } from "./use-cobros";

export type EstadoPagoFiltro = "todos" | "por_verificar" | "confirmados" | "rechazados";
export type PeriodoConfirmados = "hoy" | "7d" | "30d";
export type ComprobanteFiltro = "todos" | "con" | "sin";
export type OrdenPagos = "antiguos" | "recientes" | "monto_desc" | "monto_asc" | "cliente";

export const ESTADO_PAGO_OPCIONES: { value: EstadoPagoFiltro; label: string }[] = [
  { value: "todos", label: "Todos los estados" },
  { value: "por_verificar", label: "Por verificar" },
  { value: "confirmados", label: "Confirmados" },
  { value: "rechazados", label: "Rechazados" },
];
export const PERIODO_OPCIONES: { value: PeriodoConfirmados; label: string }[] = [
  { value: "hoy", label: "Confirmados hoy" },
  { value: "7d", label: "Confirmados, 7 días" },
  { value: "30d", label: "Confirmados, 30 días" },
];
export const COMPROBANTE_OPCIONES: { value: ComprobanteFiltro; label: string }[] = [
  { value: "todos", label: "Con o sin comprobante" },
  { value: "con", label: "Con comprobante" },
  { value: "sin", label: "Sin comprobante" },
];
export const ORDEN_PAGOS_OPCIONES: { value: OrdenPagos; label: string }[] = [
  { value: "antiguos", label: "Más antiguos primero" },
  { value: "recientes", label: "Más recientes primero" },
  { value: "monto_desc", label: "Monto: mayor a menor" },
  { value: "monto_asc", label: "Monto: menor a mayor" },
  { value: "cliente", label: "Cliente A–Z" },
];

export type FiltrosPagos = {
  busqueda: string;
  medio: string; // "" = todos
  estado: EstadoPagoFiltro;
  periodo: PeriodoConfirmados;
  comprobante: ComprobanteFiltro;
  orden: OrdenPagos;
};

export const FILTROS_PAGOS_INICIALES: FiltrosPagos = {
  busqueda: "", medio: "", estado: "todos", periodo: "hoy", comprobante: "todos", orden: "antiguos",
};

const esConfirmado = (p: Pago) => p.estado === "CONFIRMADO" || p.estado === "ACREDITADO";

/** NFD + sin marcas de combinación: "José" y "jose" coinciden. */
export const normalizar = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("es");

/** Resta días a una fecha YYYY-MM-DD sin pasar por zonas horarias. */
function restarDias(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d - dias)).toISOString().slice(0, 10);
}

/** Fecha con la que se ordena y se acota un pago: confirmación si la tiene, si no el registro. */
const fechaDe = (p: Pago) => (esConfirmado(p) && p.confirmado_en ? p.confirmado_en : p.creado_en);

export function filtrarPagos(
  pagos: Pago[],
  f: FiltrosPagos,
  hoy: string,
  nombreCliente: (clienteId: number) => string,
): Pago[] {
  const q = normalizar(f.busqueda.trim());
  const desde = f.periodo === "hoy" ? hoy : restarDias(hoy, f.periodo === "7d" ? 6 : 29);

  return pagos.filter((p) => {
    if (f.estado === "por_verificar" && p.estado !== "PROPUESTO") return false;
    if (f.estado === "confirmados" && !esConfirmado(p)) return false;
    if (f.estado === "rechazados" && p.estado !== "RECHAZADO") return false;
    // El período acota solo a los confirmados; el resto conserva su ventana de carga.
    if (esConfirmado(p)) {
      if (!p.confirmado_en || diaLaPaz(p.confirmado_en) < desde || diaLaPaz(p.confirmado_en) > hoy) return false;
    }
    if (f.medio && p.medio !== f.medio) return false;
    if (f.comprobante === "con" && p.evidencia_id == null) return false;
    if (f.comprobante === "sin" && p.evidencia_id != null) return false;
    if (q && !normalizar(`${nombreCliente(p.cliente_id)} ${p.referencia ?? ""}`).includes(q)) return false;
    return true;
  });
}

const porId = (a: Pago, b: Pago) => a.id - b.id;

export function ordenarPagos(pagos: Pago[], orden: OrdenPagos, nombreCliente: (clienteId: number) => string): Pago[] {
  const cmp: Record<OrdenPagos, (a: Pago, b: Pago) => number> = {
    antiguos: (a, b) => Date.parse(fechaDe(a)) - Date.parse(fechaDe(b)) || porId(a, b),
    recientes: (a, b) => Date.parse(fechaDe(b)) - Date.parse(fechaDe(a)) || porId(a, b),
    monto_desc: (a, b) => new Decimal(b.monto).comparedTo(a.monto) || porId(a, b),
    monto_asc: (a, b) => new Decimal(a.monto).comparedTo(b.monto) || porId(a, b),
    cliente: (a, b) => nombreCliente(a.cliente_id).localeCompare(nombreCliente(b.cliente_id), "es", { sensitivity: "base" }) || porId(a, b),
  };
  return [...pagos].sort(cmp[orden] ?? cmp.antiguos);
}

/* ---------- filtros en la URL ---------- */

const CLAVES_URL: Record<Exclude<keyof FiltrosPagos, "busqueda">, string> = {
  estado: "estado", periodo: "periodo", medio: "medio", comprobante: "comprobante", orden: "orden",
};

const valida = <T extends string>(v: string | null, opciones: { value: T }[], porDefecto: T): T =>
  opciones.some((o) => o.value === v) ? (v as T) : porDefecto;

/** Lee los filtros de la URL; un valor desconocido vuelve a su valor por defecto. */
export function filtrosDesdeParams(p: URLSearchParams): FiltrosPagos {
  const d = FILTROS_PAGOS_INICIALES;
  return {
    busqueda: p.get("q") ?? d.busqueda,
    estado: valida(p.get("estado"), ESTADO_PAGO_OPCIONES, d.estado),
    periodo: valida(p.get("periodo"), PERIODO_OPCIONES, d.periodo),
    medio: p.get("medio") ?? d.medio,
    comprobante: valida(p.get("comprobante"), COMPROBANTE_OPCIONES, d.comprobante),
    orden: valida(p.get("orden"), ORDEN_PAGOS_OPCIONES, d.orden),
  };
}

/** Escribe los filtros sobre los parámetros actuales: conserva los ajenos (como ?pago=) y omite los valores por defecto. */
export function filtrosAParams(f: FiltrosPagos, actuales: URLSearchParams): URLSearchParams {
  const p = new URLSearchParams(actuales.toString());
  const d = FILTROS_PAGOS_INICIALES;
  const poner = (clave: string, valor: string, porDefecto: string) => (valor === porDefecto ? p.delete(clave) : p.set(clave, valor));
  poner("q", f.busqueda.trim() ? f.busqueda : "", "");
  for (const k of Object.keys(CLAVES_URL) as (keyof typeof CLAVES_URL)[]) poner(CLAVES_URL[k], f[k], d[k]);
  return p;
}

/** Filtros distintos del valor por defecto, para mostrarlos como chips que se quitan (la búsqueda no cuenta). */
export function filtrosActivos(f: FiltrosPagos, nombreMedio: (m: string) => string): { clave: Exclude<keyof FiltrosPagos, "busqueda">; etiqueta: string }[] {
  const d = FILTROS_PAGOS_INICIALES;
  const etiqueta = <T extends string>(opciones: { value: T; label: string }[], v: T) => opciones.find((o) => o.value === v)?.label ?? v;
  const out: { clave: Exclude<keyof FiltrosPagos, "busqueda">; etiqueta: string }[] = [];
  if (f.estado !== d.estado) out.push({ clave: "estado", etiqueta: etiqueta(ESTADO_PAGO_OPCIONES, f.estado) });
  if (f.periodo !== d.periodo) out.push({ clave: "periodo", etiqueta: etiqueta(PERIODO_OPCIONES, f.periodo) });
  if (f.medio !== d.medio) out.push({ clave: "medio", etiqueta: nombreMedio(f.medio) });
  if (f.comprobante !== d.comprobante) out.push({ clave: "comprobante", etiqueta: etiqueta(COMPROBANTE_OPCIONES, f.comprobante) });
  if (f.orden !== d.orden) out.push({ clave: "orden", etiqueta: etiqueta(ORDEN_PAGOS_OPCIONES, f.orden) });
  return out;
}
