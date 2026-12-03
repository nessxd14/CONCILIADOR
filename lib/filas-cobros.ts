/** Cruza la lectura de cartera en las filas que muestran las pantallas. */
import { categoriaDe, estadoPedido, filaDeuda, nombreCategoria, pasoPedido, queFalta, textoRespaldo } from "./cobros";
import { calcularRangoActividad, formatFechaHora } from "./fechas";
import { diaLaPaz, horaLaPaz } from "./cobros";
import type { Cobros, Partida, Pedido } from "./use-cobros";
import { pedidosEntregados } from "./documentos";

export type Periodo = "hoy" | "7" | "30";

export function indices(d: Cobros) {
  const porPedido = new Map<number, Partida[]>();
  const porCliente = new Map<number, Partida[]>();
  for (const p of d.partidas ?? []) {
    if (p.pedido_id != null) porPedido.set(p.pedido_id, [...(porPedido.get(p.pedido_id) ?? []), p]);
    porCliente.set(p.cliente_id, [...(porCliente.get(p.cliente_id) ?? []), p]);
  }
  const cartera = new Map((d.clientes ?? []).map((c) => [c.cliente_id, c]));
  const hermes = new Map((d.clientesHermes ?? []).map((c) => [c.id, c]));
  const porPos = new Map((d.clientesHermes ?? []).filter((c) => c.pos_cliente_id != null).map((c) => [c.pos_cliente_id!, c]));
  const revisiones = new Map((d.revisiones ?? []).map((r) => [r.pedido_id, r.revisado_por]));
  const preparacion = new Map<number, Cobros["preparacion"]>();
  for (const p of d.preparacion) preparacion.set(p.pedido_id, [...(preparacion.get(p.pedido_id) ?? []), p]);
  return { porPedido, porCliente, cartera, hermes, porPos, revisiones, preparacion };
}

export const numeroPedido = (p: { id: number; numero: string | null }) => p.numero ?? `Pedido #${p.id}`;

export function filaPedido(p: Pedido, d: Cobros, ix: ReturnType<typeof indices>) {
  const partidas = d.partidas === null ? null : ix.porPedido.get(p.id) ?? [];
  const anulado = p.estado === "CANCELADO";
  const clienteId = partidas?.[0]?.cliente_id ?? (p.cliente_id != null ? ix.porPos.get(p.cliente_id)?.id : undefined) ?? null;
  const cliente = clienteId != null ? ix.cartera.get(clienteId) : undefined;
  const nombre = cliente?.cliente ?? (clienteId != null ? ix.hermes.get(clienteId)?.nombre : undefined) ?? "Cliente sin vincular";
  const estado = estadoPedido(p, partidas, Boolean(partidas?.some((x) => d.conNota.has(x.partida_id))));
  const paso = anulado ? 0 : pasoPedido(p.estado, ix.preparacion.get(p.id));
  const despachado = !anulado && paso >= 4;
  const resumen = d.respaldo?.get(p.id);
  const requisitos = d.requisitos?.get(p.id) ?? [];
  const faltan = requisitos.filter((r) => r.estado === "falta").map((r) => r.etiqueta);
  const deuda = cliente ? filaDeuda(cliente, null).debe : null;
  return {
    id: p.id,
    numero: numeroPedido(p),
    clienteId,
    cliente: nombre,
    categoria: categoriaDe(p.categoria),
    categoriaTxt: nombreCategoria(p.categoria),
    creadoEn: p.creado_en,
    hora: diaLaPaz(p.creado_en) === d.hoy ? `Hoy ${horaLaPaz(p.creado_en)}` : formatFechaHora(p.creado_en),
    anulado,
    paso,
    despachado,
    ...estado,
    deuda: anulado ? null : deuda,
    /** Deuda en otros pedidos (o saldos sin pedido). */
    otros: deuda !== null && estado.falta !== null ? Math.max(0, Number(deuda) - Number(estado.falta)).toFixed(2) : null,
    docs: textoRespaldo(anulado, despachado, resumen),
    resumen,
    faltanTxt: d.requisitos === null ? "No disponible" : queFalta(faltan),
    revisadoPor: ix.revisiones.get(p.id) ?? null,
  };
}

export type FilaPedido = ReturnType<typeof filaPedido>;

export const coincide = (texto: string, ...valores: string[]) => {
  const normal = (v: string) => v.toLocaleLowerCase("es").normalize("NFD").replace(/[̀-ͯ]/g, "");
  const q = normal(texto.trim());
  return !q || valores.some((v) => normal(v).includes(q));
};

export function pedidosDelPeriodo(pedidos: Pedido[], periodo: Periodo, hoy: string) {
  const desde = periodo === "hoy" ? `${hoy}T00:00:00-04:00`
    : periodo === "7" ? calcularRangoActividad("7d").desde
    : new Date(new Date(`${hoy}T00:00:00-04:00`).getTime() - 29 * 86400000).toISOString();
  const limite = new Date(desde).getTime();
  return pedidos.filter((p) => new Date(p.creado_en).getTime() >= limite)
    .sort((a, b) => b.creado_en.localeCompare(a.creado_en));
}

export function filasDeudas(d: Cobros, ix = indices(d)) {
  if (!d.clientes) return null;
  const entregados = pedidosEntregados(d.partidas ?? []);
  return d.clientes.filter((c) => Number(c.saldo_confirmado) > 0).map((c) => {
    const base = filaDeuda(c, d.partidas === null ? null : ix.porCliente.get(c.cliente_id) ?? []);
    const pendientes = d.respaldo && d.partidas
      ? new Set((ix.porCliente.get(c.cliente_id) ?? []).map((p) => p.pedido_id).filter((id) => id != null && entregados.has(id) && (d.respaldo!.get(id)?.pendientes ?? 0) > 0)).size
      : null;
    return {
      ...base,
      clienteId: c.cliente_id,
      cliente: c.cliente,
      categoriaTxt: nombreCategoria(c.categoria),
      docsPendientes: pendientes,
      pago: d.pagos?.find((p) => p.cliente_id === c.cliente_id && p.estado === "PROPUESTO")?.id ?? null,
      seguimiento: d.seguimiento?.get(c.cliente_id),
    };
  }).sort((a, b) => Number(b.debe) - Number(a.debe));
}

/** Pedidos despachados (con entrega registrada) y no anulados, según las reglas de respaldo. */
export function filasDespachadas(d: Cobros, ix = indices(d)) {
  if (!d.pedidos || !d.respaldo || !d.partidas) return null;
  const entregados = pedidosEntregados(d.partidas);
  return d.pedidos.filter((p) => p.estado !== "CANCELADO" && entregados.has(p.id)).map((p) => filaPedido(p, d, ix));
}

export function filasDocumentos(d: Cobros, ix = indices(d)) {
  return filasDespachadas(d, ix)?.filter((f) => (f.resumen?.pendientes ?? 0) > 0) ?? null;
}
