/** Datos que acompañan la ficha de un cliente; cada uno puede faltar sin tumbar la pantalla. */
import type { createClient } from "./supabase/client";
import type { RequisitoRespaldo, ResumenRespaldo, Seguimiento } from "./cobros";
import { trozos, type Aplicacion, type Pago, type Pedido, type Preparacion, type Revision } from "./use-cobros";

export type ExtraFicha = {
  pedidos: Pedido[] | null;
  pagos: Pago[] | null;
  aplicaciones: Aplicacion[] | null;
  contacto: { telefono: string | null; creado_en: string | null; pos_cliente_id: number | null } | null;
  respaldo: Map<number, ResumenRespaldo> | null;
  requisitos: Map<number, RequisitoRespaldo[]> | null;
  revisiones: Revision[] | null;
  preparacion: Preparacion[];
  conNota: Set<number>;
  /** null = no se pudo consultar. */
  seguimiento: Seguimiento | null | undefined;
};

export const SIN_EXTRA: ExtraFicha = {
  pedidos: null, pagos: null, aplicaciones: null, contacto: null, respaldo: null, requisitos: null,
  revisiones: null, preparacion: [], conNota: new Set(), seguimiento: undefined,
};

export async function intentar<T>(leer: () => Promise<T>): Promise<T | null> {
  try { return await leer(); } catch { return null; }
}

async function datos<T>(consulta: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await consulta;
  if (error) throw error;
  return data as T;
}

const CAMPOS_PEDIDO = "id, numero, categoria, estado, creado_en, cliente_id, total";

export async function leerExtra(
  supabase: ReturnType<typeof createClient>,
  clienteId: number,
  partidas: { partida_id: number; pedido_id: number | null }[] | null,
): Promise<ExtraFicha> {
  const hermes = await intentar(() => datos<{ pos_cliente_id: number | null } | null>(supabase.from("cliente").select("pos_cliente_id").eq("id", clienteId).maybeSingle()));
  const pos = hermes?.pos_cliente_id ?? null;
  const contacto = pos == null ? null : await intentar(() => datos<{ telefono: string | null; creado_en: string | null } | null>(supabase.schema("public").from("cliente").select("telefono, creado_en").eq("id", pos).maybeSingle()));

  const idsConPartida = [...new Set((partidas ?? []).map((p) => p.pedido_id).filter((v): v is number => v != null))];
  const pedidos = await intentar(async () => {
    const delCliente = pos == null ? [] : await datos<Pedido[]>(supabase.schema("public").from("pedido").select(CAMPOS_PEDIDO).eq("cliente_id", pos).order("id", { ascending: false }).limit(500));
    const faltan = idsConPartida.filter((id) => !delCliente.some((p) => p.id === id));
    const resto = faltan.length ? await datos<Pedido[]>(supabase.schema("public").from("pedido").select(CAMPOS_PEDIDO).in("id", faltan)) : [];
    return [...delCliente, ...resto].sort((a, b) => b.creado_en.localeCompare(a.creado_en));
  });

  const pagos = await intentar(() => datos<Pago[]>(supabase.from("pago").select("*").eq("cliente_id", clienteId).order("creado_en", { ascending: false }).limit(100)));
  const aplicaciones = pagos === null ? null : await intentar(async () =>
    pagos.length ? datos<Aplicacion[]>(supabase.from("pago_aplicacion").select("pago_id, partida_id, monto").in("pago_id", pagos.map((p) => p.id))) : []);

  const ids = pedidos?.map((p) => p.id) ?? [];
  const despachados = pedidos?.filter((p) => p.estado === "COMPLETADO").map((p) => p.id) ?? [];
  const resumen = pedidos === null ? null : await intentar(async () => {
    const filas = (await Promise.all(trozos(despachados, 200).map((x) => datos<ResumenRespaldo[]>(supabase.schema("public").rpc("pedido_respaldo_resumen", { p_pedido_ids: x }))))).flat();
    // Sin permiso de lectura la función devuelve vacío: no es "todo completo".
    if (despachados.length && !filas.length) throw new Error("Sin lectura de respaldos");
    return filas;
  });
  const requisitos = resumen === null ? null : await intentar(async () => {
    const pendientes = resumen.filter((r) => r.pendientes > 0).map((r) => r.pedido_id);
    const filas = (await Promise.all(trozos(pendientes, 200).map((x) => datos<RequisitoRespaldo[]>(supabase.schema("public").rpc("pedido_respaldo_estado", { p_pedido_ids: x }))))).flat();
    const mapa = new Map<number, RequisitoRespaldo[]>();
    for (const r of filas) mapa.set(r.pedido_id, [...(mapa.get(r.pedido_id) ?? []), r]);
    return mapa;
  });

  const revisiones = await intentar(async () => ids.length ? datos<Revision[]>(supabase.rpc("pedidos_revisados", { p_pedido_ids: ids })) : []);
  const abiertos = pedidos?.filter((p) => p.estado === "ABIERTO").map((p) => p.id) ?? [];
  const preparacion = abiertos.length ? await intentar(() => datos<Preparacion[]>(supabase.schema("public").from("almacen_preparacion").select("pedido_id, preparado_en, verificado_en").in("pedido_id", abiertos))) : [];
  const notas = await intentar(() => datos<{ partida_id: number | null }[]>(supabase.from("movimiento_cuenta").select("partida_id").eq("cliente_id", clienteId).eq("tipo", "NOTA_CREDITO")));
  const seguimiento = await intentar(async () => ({ fila: (await datos<Seguimiento[]>(supabase.rpc("cobro_seguimiento_actual", { p_cliente_ids: [clienteId] })))[0] }));

  return {
    pedidos, pagos, aplicaciones,
    contacto: pos == null ? null : { telefono: contacto?.telefono ?? null, creado_en: contacto?.creado_en ?? null, pos_cliente_id: pos },
    respaldo: resumen && new Map(resumen.map((r) => [r.pedido_id, r])),
    requisitos, revisiones, preparacion: preparacion ?? [],
    conNota: new Set((notas ?? []).map((n) => n.partida_id).filter((v): v is number => v != null)),
    seguimiento: seguimiento === null ? null : seguimiento.fila,
  };
}
