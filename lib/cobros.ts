/**
 * Reglas de presentación de Cobros: puras, sin acceso a datos.
 * Los importes llegan de Postgres como numeric y se operan solo con Decimal.
 * `null` significa "no disponible" y nunca se convierte en cero.
 */
import Decimal from "decimal.js";
import { diasDesde, hoyLocal } from "./fechas";
import { formatBs } from "./money";

export type Tono = "amb" | "ok" | "gr" | "az" | "rj";
export type Importe = string | number;

export const dec = (v: Importe | null | undefined) => new Decimal(v ?? 0);
export const sumar = (valores: (Importe | null | undefined)[]) =>
  valores.reduce<Decimal>((t, v) => t.plus(v ?? 0), new Decimal(0)).toFixed(2);
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

// ---------- categorías y reglas de respaldo ----------

export type Categoria = "institucional" | "corporativo" | "mayoreo";

export function categoriaDe(valor: string | null | undefined): Categoria | null {
  if (valor === "INSTITUCIONAL") return "institucional";
  if (valor === "CORPORATIVO") return "corporativo";
  if (valor === "MAYOR" || valor === "MAYORISTA") return "mayoreo";
  return null;
}

export const CATEGORIA_TXT: Record<Categoria, string> = {
  institucional: "Institucional",
  corporativo: "Corporativo",
  mayoreo: "Mayoreo",
};

export const nombreCategoria = (valor: string | null | undefined) => {
  const c = categoriaDe(valor);
  return c ? CATEGORIA_TXT[c] : valor ? valor.charAt(0) + valor.slice(1).toLowerCase() : "Sin categoría";
};

export const REGLA_RESPALDO: Record<Categoria, string> = {
  institucional: "Institucional: título del proceso de compra y orden de compra obligatorios. Respaldo completo con acta de entrega firmada, constancia de recepción de la entrega, factura, solicitud de pago (cada una con su constancia de recepción) y un comprobante: cheque, voucher o pago SIGEP.",
  corporativo: "Corporativo: los mismos documentos que institucional. El título es opcional y el comprobante puede ser voucher, cheque o de otro medio de pago habilitado.",
  mayoreo: "Mayoreo: solo acta de entrega firmada y comprobante del medio de pago.",
};

// ---------- medios de pago ----------

export const MEDIO_TXT: Record<string, string> = {
  EFECTIVO: "Efectivo",
  QR: "QR",
  TRANSFERENCIA: "Transferencia",
  CHEQUE: "Cheque",
  DEPOSITO: "Voucher de depósito",
  SIGEP: "Pago SIGEP",
};
export const nombreMedio = (m: string) => MEDIO_TXT[m] ?? m;

type TipoComprobante = "comprobante_sigep" | "foto_cheque" | "voucher_pago" | "comprobante_pago";

const TIPO_DE_MEDIO: Record<string, TipoComprobante> = {
  SIGEP: "comprobante_sigep",
  CHEQUE: "foto_cheque",
  TRANSFERENCIA: "voucher_pago",
  DEPOSITO: "voucher_pago",
  QR: "comprobante_pago",
  EFECTIVO: "comprobante_pago",
};

const TIPO_TXT: Record<TipoComprobante, string> = {
  comprobante_sigep: "Comprobante de pago SIGEP",
  foto_cheque: "Foto del cheque",
  voucher_pago: "Voucher de pago",
  comprobante_pago: "Comprobante de otro medio de pago",
};

const PERMITIDOS: Record<Categoria, TipoComprobante[]> = {
  institucional: ["voucher_pago", "foto_cheque", "comprobante_sigep"],
  corporativo: ["voucher_pago", "foto_cheque", "comprobante_pago"],
  mayoreo: ["voucher_pago", "foto_cheque", "comprobante_pago"],
};

/** Tipo de respaldo que corresponde al medio; null si la categoría no lo admite. */
export function tipoComprobanteDeMedio(medio: string, categoria: Categoria): TipoComprobante | null {
  const tipo = TIPO_DE_MEDIO[medio];
  return tipo && PERMITIDOS[categoria].includes(tipo) ? tipo : null;
}

export function notaRespaldo(medio: string, categoria: string | null | undefined): string | null {
  const cat = categoriaDe(categoria);
  const tipo = TIPO_DE_MEDIO[medio];
  if (!cat || !tipo) return null;
  return PERMITIDOS[cat].includes(tipo)
    ? `Después de confirmarlo, el comprobante se puede usar como respaldo del pedido (${TIPO_TXT[tipo]}).`
    : `Ojo: ${nombreMedio(medio)} no vale como respaldo de pago para un cliente ${CATEGORIA_TXT[cat].toLowerCase()}. El documento de pago seguirá pendiente.`;
}

// ---------- pedidos ----------

export type PartidaPedido = {
  partida_id: number;
  total: Importe;
  imputado: Importe;
  pendiente: Importe;
  en_revision: Importe;
  estado: string;
};

export type EstadoPedido = {
  estado: "Anulado" | "Pagado" | "Saldado con ajuste" | "Pago por verificar" | "Por cobrar" | "Sin cuenta todavía" | "No disponible";
  tono: Tono;
  /** null cuando el pedido todavía no tiene partida o no se pudo consultar. */
  total: string | null;
  pagado: string | null;
  falta: string | null;
  porVerificar: string | null;
  detalle: string;
};

export function estadoPedido(
  pedido: { estado: string; total: Importe | null },
  partidas: PartidaPedido[] | null,
  conNotaCredito = false,
): EstadoPedido {
  const base = { total: pedido.total == null ? null : dec(pedido.total).toFixed(2), pagado: null, falta: null, porVerificar: null };
  if (pedido.estado === "CANCELADO") return { ...base, estado: "Anulado", tono: "gr", detalle: "No cuenta en la deuda" };
  if (partidas === null) return { ...base, estado: "No disponible", tono: "gr", detalle: "No se pudo consultar su cuenta" };
  const vivas = partidas.filter((p) => p.estado === "ABIERTA" || p.estado === "PAGADA");
  if (!vivas.length) return { ...base, estado: "Sin cuenta todavía", tono: "gr", detalle: "Todavía no pasó a cuentas" };

  const total = sumar(vivas.map((p) => p.total));
  const pagado = sumar(vivas.map((p) => p.imputado));
  const falta = sumar(vivas.map((p) => (p.estado === "PAGADA" ? 0 : Decimal.max(0, p.pendiente).toString())));
  const porVerificar = sumar(vivas.map((p) => p.en_revision));
  const cifras = { total, pagado, falta, porVerificar };

  if (dec(falta).lte(0)) {
    return {
      ...cifras,
      estado: conNotaCredito ? "Saldado con ajuste" : "Pagado",
      tono: "ok",
      detalle: `${formatBs(pagado)} cobrados${conNotaCredito ? " · con nota de crédito" : ""}`,
    };
  }
  const enRevision = dec(porVerificar).gt(0);
  return {
    ...cifras,
    estado: enRevision ? "Pago por verificar" : "Por cobrar",
    tono: "amb",
    detalle: `Falta ${formatBs(falta)}${enRevision ? ` · ${formatBs(porVerificar)} por verificar` : ""}`,
  };
}

export const PASOS = ["Pedido", "Preparado", "Verificado", "Despachado"] as const;

/** Cuántos de los 4 pasos están hechos. */
export function pasoPedido(estado: string, preparacion?: { preparado_en: string | null; verificado_en: string | null }[]): number {
  if (estado === "COMPLETADO") return 4;
  if (preparacion?.length && preparacion.every((p) => p.verificado_en)) return 3;
  if (preparacion?.length && preparacion.every((p) => p.preparado_en || p.verificado_en)) return 2;
  return 1;
}

export const textoPaso = (paso: number, anulado: boolean) =>
  anulado ? "Anulado" : PASOS[Math.max(0, paso - 1)] + (paso < 4 ? " · en curso" : "");

// ---------- deudas ----------

export type FilaDeuda = {
  debe: string;
  porVerificar: string;
  hayPorVerificar: boolean;
  /** Lo que quedaría si se confirman los pagos propuestos. Nunca negativo. */
  queda: string;
  nPedidos: number | null;
  /** Días desde la entrega más antigua sin pagar. */
  dias: number | null;
};

export function filaDeuda(
  saldo: { saldo_confirmado: Importe; monto_en_revision: Importe },
  partidas: { pendiente: Importe; estado: string; fecha_entrega: string | null; creado_en: string }[] | null,
): FilaDeuda {
  const debe = dec(saldo.saldo_confirmado);
  const pv = dec(saldo.monto_en_revision);
  const abiertas = partidas?.filter((p) => p.estado === "ABIERTA" && dec(p.pendiente).gt(0)) ?? null;
  const dias = abiertas?.length
    ? Math.max(0, ...abiertas.map((p) => diasDesde((p.fecha_entrega ?? p.creado_en).slice(0, 10))))
    : null;
  return {
    debe: debe.toFixed(2),
    porVerificar: pv.toFixed(2),
    hayPorVerificar: pv.gt(0),
    queda: Decimal.max(0, debe.minus(pv)).toFixed(2),
    nPedidos: abiertas ? abiertas.length : null,
    dias,
  };
}

/** Disponible = límite − deuda confirmada. Los pagos por verificar no lo suben. */
export function creditoDisponible(limite: Importe | null | undefined, saldoConfirmado: Importe) {
  if (limite == null) return null;
  const deuda = Decimal.max(0, saldoConfirmado);
  const lim = dec(limite);
  return {
    limite: lim.toFixed(2),
    disponible: Decimal.max(0, lim.minus(deuda)).toFixed(2),
    uso: lim.gt(0) ? Decimal.min(100, deuda.div(lim).mul(100)).toDecimalPlaces(0).toNumber() : deuda.gt(0) ? 100 : 0,
  };
}

// ---------- seguimiento de cobro ----------

export type Seguimiento = {
  cliente_id: number;
  proxima_fecha: string | null;
  gestionado_hoy_en: string | null;
  ultimo_contacto_en: string | null;
  ultima_nota: string | null;
  toca_hoy: boolean;
};

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const fechaCorta = (iso: string) => {
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MESES[m - 1]}`;
};
export const horaLaPaz = (iso: string) =>
  new Intl.DateTimeFormat("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/La_Paz" }).format(new Date(iso));
export const diaLaPaz = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/La_Paz" }).format(new Date(iso));
export const cuandoFue = (iso: string, hoy = hoyLocal()) => (diaLaPaz(iso) === hoy ? `hoy ${horaLaPaz(iso)}` : fechaCorta(diaLaPaz(iso)));

export function chipSeguimiento(fila: Seguimiento | undefined, hoy = hoyLocal()) {
  const gestionado = fila?.gestionado_hoy_en ? `Gestionado hoy · ${horaLaPaz(fila.gestionado_hoy_en)}` : null;
  let chip: { texto: string; tono: Tono } | null = null;
  if (!gestionado && fila) {
    if (fila.toca_hoy) chip = { texto: "Cobrar hoy", tono: "amb" };
    else if (fila.proxima_fecha && fila.proxima_fecha > hoy) chip = { texto: `Programado · ${fechaCorta(fila.proxima_fecha)}`, tono: "az" };
  }
  const programada = Boolean(fila?.proxima_fecha && fila.proxima_fecha > hoy);
  return { chip, gestionado, botonFecha: programada ? "Cambiar fecha" : "Otra fecha" };
}

export function ultimoContacto(fila: Seguimiento | undefined, hoy = hoyLocal()) {
  if (!fila?.ultimo_contacto_en && !fila?.ultima_nota) return "sin registro";
  return [fila.ultimo_contacto_en ? cuandoFue(fila.ultimo_contacto_en, hoy) : null, fila.ultima_nota ? `«${fila.ultima_nota}»` : null]
    .filter(Boolean).join(" · ");
}

const sumarDias = (iso: string, n: number) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
};

export function fechasRapidas(hoy = hoyLocal()) {
  const nombres = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const dia = (f: string) => new Date(`${f}T12:00:00Z`).getUTCDay();
  const conNombre = (f: string) => ({ etiqueta: `${nombres[dia(f)]} ${Number(f.slice(8, 10))}`, fecha: f });
  let viernes = sumarDias(hoy, 2);
  while (dia(viernes) !== 5) viernes = sumarDias(viernes, 1);
  let lunes = sumarDias(hoy, 2);
  while (dia(lunes) !== 1) lunes = sumarDias(lunes, 1);
  return [
    { etiqueta: "Mañana", fecha: sumarDias(hoy, 1) },
    ...[viernes, lunes].sort().map(conNombre),
    { etiqueta: "En 2 semanas", fecha: sumarDias(hoy, 14) },
  ];
}

export function errorFecha(fecha: string, hoy = hoyLocal()) {
  if (!fecha) return "Elige una fecha";
  if (fecha < hoy) return "La fecha no puede ser anterior a hoy";
  return null;
}

// ---------- rechazo ----------

export const MOTIVOS_RECHAZO = ["No llegó al banco", "El monto no coincide", "Comprobante ilegible"];

/** Mismos límites que hermes.rechazar_pago. */
export function errorMotivoRechazo(motivo: string) {
  const limpio = motivo.trim();
  if (!limpio) return "Escribe el motivo del rechazo";
  if (limpio.length < 3 || limpio.length > 300) return "El motivo debe tener entre 3 y 300 caracteres";
  return null;
}

// ---------- aviso del día ----------

export type ConteosBanner = { pagos: number | null; cobros: number | null; documentos: number | null };

export function textoBanner(nombre: string, c: ConteosBanner) {
  const partes: string[] = [];
  if (c.pagos) partes.push(plural(c.pagos, "pago por verificar", "pagos por verificar"));
  if (c.cobros) partes.push(plural(c.cobros, "cobro", "cobros"));
  if (c.documentos) partes.push(plural(c.documentos, "pedido con documentos", "pedidos con documentos"));
  const saludo = nombre ? `${nombre}, ` : "";
  const incompleto = c.pagos === null || c.cobros === null || c.documentos === null;
  const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  if (!partes.length) {
    return { texto: mayuscula(incompleto ? `${saludo}no pudimos revisar todos los pendientes de hoy.` : `${saludo}por hoy está todo al día.`), boton: null };
  }
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}` : partes[0];
  return {
    texto: mayuscula(`${saludo}hoy revisa: ${lista}`) + (incompleto ? " (hay datos no disponibles)" : ""),
    boton: c.pagos ? "Revisar pagos" as const : c.cobros ? "Ver cobros" as const : "Ver documentos" as const,
  };
}

// ---------- documentos ----------

export type ResumenRespaldo = {
  pedido_id: number;
  total: number;
  cumplidos: number;
  completo: boolean;
  falta_obligatorio: boolean;
  pendientes: number;
  espera_pago: boolean;
};

export type RequisitoRespaldo = {
  pedido_id: number;
  categoria: string;
  requisito: string;
  etiqueta: string;
  obligatorio: boolean;
  opcional: boolean;
  estado: "cargado" | "falta" | "no_requerido" | "opcional_vacio" | "espera_pago";
  documentos: number;
  excepcion_motivo: string | null;
  excepcion_por: string | null;
  excepcion_en?: string | null;
};

export function queFalta(etiquetas: string[]) {
  return etiquetas.slice(0, 3).join(" · ") + (etiquetas.length > 3 ? ` y ${etiquetas.length - 3} más` : "");
}

export function textoRespaldo(anulado: boolean, despachado: boolean, resumen: ResumenRespaldo | undefined) {
  if (anulado) return "—";
  if (!despachado) return "Al despachar";
  if (!resumen) return "No disponible";
  return resumen.completo ? "Completo" : `${resumen.cumplidos} de ${resumen.total}`;
}

// ---------- errores de la base ----------

export function mensajeError(error: unknown): string {
  const e = (error ?? {}) as { code?: string; message?: string };
  if (e.code === "42501") return "Tu rol no permite esta acción.";
  if (e.code === "PT409") return `Alguien ya cambió este registro. Actualiza y revisa.${e.message ? ` (${e.message})` : ""}`;
  if (!e.message || /fetch|network/i.test(e.message)) return "No se pudo conectar. Reintenta.";
  return e.message;
}
