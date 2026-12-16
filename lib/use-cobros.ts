"use client";

/**
 * Una sola lectura de la cartera para Pedidos, Pagos, Clientes y Resumen.
 * Cada sección falla por separado: `null` = no disponible, nunca cero.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "./supabase/client";
import { obtenerSesionHermes } from "./supabase/session";
import { useHermesRefresh } from "./supabase/use-refresh";
import { leerPaginas } from "./paginate";
import { trozos } from "./trozos";
import { pedidosEntregados } from "./documentos";
import { hoyLocal } from "./fechas";
import type { Rol } from "./roles";
import { CATEGORIAS_CONCILIADOR, type VClienteCartera } from "./types";
import { diaLaPaz, mensajeError, type RequisitoRespaldo, type ResumenRespaldo, type Seguimiento } from "./cobros";

export type Pago = {
  id: number;
  cliente_id: number;
  monto: string;
  medio: string;
  estado: string;
  referencia: string | null;
  creado_por: string;
  creado_en: string;
  confirmado_en: string | null;
  confirmado_por: string | null;
  rechazado_en: string | null;
  motivo_rechazo: string | null;
  evidencia_id: number | null;
  no_imputar: boolean;
  anticipo_motivo: string | null;
  anticipo_detalle: string | null;
};

export type Aplicacion = { pago_id: number; partida_id: number; monto: string };

export type Partida = {
  partida_id: number;
  cliente_id: number;
  pedido_id: number | null;
  referencia: string | null;
  documento_interno: string;
  estado: string;
  total: string;
  imputado: string;
  pendiente: string;
  en_revision: string;
  creado_en: string;
  fecha_entrega: string | null;
};

export type Pedido = {
  id: number;
  numero: string | null;
  categoria: string;
  estado: string;
  creado_en: string;
  cliente_id: number | null;
  total: string | null;
};

export type ClienteHermes = { id: number; nombre: string; categoria: string; pos_cliente_id: number | null };
export type Preparacion = { pedido_id: number; preparado_en: string | null; verificado_en: string | null };
export type Revision = { pedido_id: number; revisado_por: string };

export type Cobros = {
  hoy: string;
  rol: Rol | null;
  usuario: string;
  nombre: string;
  clientes: VClienteCartera[] | null;
  clientesHermes: ClienteHermes[] | null;
  partidas: Partida[] | null;
  pedidos: Pedido[] | null;
  pagos: Pago[] | null;
  aplicaciones: Aplicacion[] | null;
  autores: Record<string, string>;
  preparacion: Preparacion[];
  conNota: Set<number>;
  revisiones: Revision[] | null;
  respaldo: Map<number, ResumenRespaldo> | null;
  requisitos: Map<number, RequisitoRespaldo[]> | null;
  seguimiento: Map<number, Seguimiento> | null;
  error: string | null;
};

const VACIO: Cobros = {
  hoy: "", rol: null, usuario: "", nombre: "", clientes: null, clientesHermes: null, partidas: null, pedidos: null,
  pagos: null, aplicaciones: null, autores: {}, preparacion: [], conNota: new Set(), revisiones: null, respaldo: null,
  requisitos: null, seguimiento: null, error: null,
};

const CAMPOS_PAGO = "id, cliente_id, monto, medio, estado, referencia, creado_por, creado_en, confirmado_en, confirmado_por, rechazado_en, motivo_rechazo, evidencia_id, no_imputar, anticipo_motivo, anticipo_detalle";
const SIN_REGULARIZACION = "idempotencia_clave.is.null,idempotencia_clave.not.like.regularizacion-*";

export const EVENTO_PENDIENTES = "cobros:pendientes";

export { trozos };

/** null ante cualquier fallo: la pantalla muestra "No disponible". */
async function intentar<T>(leer: () => Promise<T>): Promise<T | null> {
  try { return await leer(); } catch { return null; }
}

async function filas<T>(consulta: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const res = await leerPaginas<T>((from, to) => consulta(from, to) as PromiseLike<{ data: T[] | null; error: { message: string } | null }>);
  if (res.error) throw res.error;
  return res.data ?? [];
}

async function enTrozos<T>(ids: number[], n: number, consulta: (parte: number[]) => PromiseLike<{ data: unknown; error: unknown }>) {
  const partes = await Promise.all(trozos(ids, n).map(async (parte) => {
    const { data, error } = await consulta(parte);
    if (error) throw error;
    return (data ?? []) as T[];
  }));
  return partes.flat();
}

/** Cuánto se reutiliza lo que casi no cambia entre recargas automáticas. */
export const VIDA_CACHE_MS = 10 * 60_000;

/**
 * Lo que una recarga automática puede reutilizar de la anterior: la sesión (usuario, rol y nombre)
 * y el respaldo de los pedidos que ya estaban completos. Una recarga pedida por el usuario lo descarta.
 */
export type CacheCobros = {
  sesion?: { valor: { user: { id: string; email?: string } | null; rol: Rol | null }; nombre: string | null; en: number };
  respaldo?: { completos: Map<number, ResumenRespaldo>; en: number };
};

/** Un respaldo completo y sin pendientes no cambia salvo que se borre un documento. */
export const respaldoEstable = (r: ResumenRespaldo) => r.completo && r.pendientes === 0 && !r.espera_pago;

/**
 * `confirmadosDias` amplía la ventana de pagos confirmados (por defecto solo hoy; /pagos pide 30).
 * `cache` se lee y se actualiza en el lugar.
 */
export async function leerCobros(supabase: ReturnType<typeof createClient>, confirmadosDias = 1, cache: CacheCobros = {}): Promise<Cobros> {
  const ahora = Date.now();
  const hoy = hoyLocal();
  const desdeHoy = `${hoy}T00:00:00-04:00`;
  const hace30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const desdeConfirmados = confirmadosDias > 1 ? new Date(Date.now() - confirmadosDias * 86400000).toISOString() : desdeHoy;

  // La sesión se valida contra el servidor como mucho cada 10 minutos; las políticas de la base siguen protegiendo cada consulta.
  const sesionGuardada = cache.sesion && ahora - cache.sesion.en < VIDA_CACHE_MS ? cache.sesion : null;
  const sesion = sesionGuardada ? sesionGuardada.valor : await intentar(async () => {
    const s = await obtenerSesionHermes(supabase);
    if (s.error) throw s.error;
    return s.data;
  });
  const leerNombre = sesionGuardada ? Promise.resolve(sesionGuardada.nombre) : sesion?.user
    ? intentar(async () => {
        const { data } = await supabase.schema("public").from("perfil").select("nombre").eq("id", sesion.user!.id).maybeSingle();
        return String((data as { nombre?: string } | null)?.nombre ?? "").trim().split(/\s+/)[0] ?? "";
      })
    : Promise.resolve(null);

  let errorCartera: string | null = null;
  const [nombre, clientes, clientesHermes, partidas, pedidos, pagos] = await Promise.all([
    leerNombre,
    intentar(() => filas<VClienteCartera>((a, b) => supabase.from("v_cliente_cartera").select("*").in("categoria", [...CATEGORIAS_CONCILIADOR]).order("cliente").order("cliente_id").range(a, b))
      .catch((e) => { errorCartera = mensajeError(e); throw e; })),
    intentar(() => filas<ClienteHermes>((a, b) => supabase.from("cliente").select("id, nombre, categoria, pos_cliente_id").order("id").range(a, b))),
    intentar(() => filas<Partida>((a, b) => supabase.from("v_partida_estado").select("partida_id, cliente_id, pedido_id, referencia, documento_interno, estado, total, imputado, pendiente, en_revision, creado_en, fecha_entrega").in("estado", ["ABIERTA", "PAGADA"]).order("partida_id").range(a, b))),
    intentar(() => filas<Pedido>((a, b) => supabase.schema("public").from("pedido").select("id, numero, categoria, estado, creado_en, cliente_id, total").in("categoria", ["INSTITUCIONAL", "CORPORATIVO", "MAYOR"]).order("id", { ascending: false }).range(a, b))),
    intentar(async () => {
      const [propuestos, confirmados, rechazados] = await Promise.all([
        filas<Pago>((a, b) => supabase.from("pago").select(CAMPOS_PAGO).eq("estado", "PROPUESTO").order("creado_en").order("id").range(a, b)),
        filas<Pago>((a, b) => supabase.from("pago").select(CAMPOS_PAGO).in("estado", ["CONFIRMADO", "ACREDITADO"]).gte("confirmado_en", desdeConfirmados).or(SIN_REGULARIZACION).order("confirmado_en", { ascending: false }).order("id").range(a, b)),
        filas<Pago>((a, b) => supabase.from("pago").select(CAMPOS_PAGO).eq("estado", "RECHAZADO").gte("creado_en", hace30).order("creado_en", { ascending: false }).order("id").range(a, b)),
      ]);
      return [...propuestos, ...confirmados, ...rechazados];
    }),
  ]);

  if (sesion?.user && !sesionGuardada) cache.sesion = { valor: sesion, nombre, en: ahora };

  const idsPagos = pagos?.map((p) => p.id) ?? [];
  // RLS solo deja ver otros perfiles al administrador; sin nombre se muestra "Seller".
  const autores: Record<string, string> = {};
  const uuids = [...new Set((pagos ?? []).map((p) => p.creado_por).filter((v) => /^[0-9a-f-]{36}$/i.test(v)))];

  const idsPedidos = pedidos?.map((p) => p.id) ?? [];
  const idsAbiertos = pedidos?.filter((p) => p.estado === "ABIERTO").map((p) => p.id) ?? [];
  // Respaldo de lo completado (ficha y tablero) y de lo entregado (pendientes).
  const entregados = pedidosEntregados(partidas ?? []);
  const idsDespachados = pedidos?.filter((p) => p.estado !== "CANCELADO" && (p.estado === "COMPLETADO" || entregados.has(p.id))).map((p) => p.id) ?? [];
  const deudores = clientes?.filter((c) => Number(c.saldo_confirmado) > 0).map((c) => c.cliente_id) ?? [];

  // Los respaldos completos de la recarga anterior no se vuelven a pedir (los despachados crecen sin parar).
  const vigentes = cache.respaldo && ahora - cache.respaldo.en < VIDA_CACHE_MS ? cache.respaldo : null;
  const porConsultar = idsDespachados.filter((id) => !vigentes?.completos.has(id));

  // Todo lo que sigue depende solo de la primera ronda: va en paralelo.
  const [aplicaciones, , preparacion, notas, revisiones, resumen, seguimiento] = await Promise.all([
    pagos === null ? Promise.resolve(null) : intentar(() =>
      enTrozos<Aplicacion>(idsPagos, 200, (ids) => supabase.from("pago_aplicacion").select("pago_id, partida_id, monto").in("pago_id", ids))),
    uuids.length ? intentar(async () => {
      const { data } = await supabase.schema("public").from("perfil").select("id, nombre").in("id", uuids);
      for (const p of (data ?? []) as { id: string; nombre: string }[]) autores[p.id] = p.nombre;
    }) : Promise.resolve(null),
    intentar(() => enTrozos<Preparacion>(idsAbiertos, 200, (ids) => supabase.schema("public").from("almacen_preparacion").select("pedido_id, preparado_en, verificado_en").in("pedido_id", ids))),
    intentar(() => filas<{ partida_id: number }>((a, b) => supabase.from("movimiento_cuenta").select("partida_id").eq("tipo", "NOTA_CREDITO").not("partida_id", "is", null).order("id").range(a, b))),
    intentar(() => enTrozos<Revision>(idsPedidos, 1000, (ids) => supabase.rpc("pedidos_revisados", { p_pedido_ids: ids }))),
    pedidos === null ? Promise.resolve(null) : intentar(async () => {
      const res = await enTrozos<ResumenRespaldo>(porConsultar, 200, (ids) => supabase.schema("public").rpc("pedido_respaldo_resumen", { p_pedido_ids: ids }));
      // Sin permiso de lectura la función devuelve vacío: no es "todo completo".
      if (porConsultar.length && !res.length) throw new Error("Sin lectura de respaldos");
      const reutilizados = idsDespachados.flatMap((id) => (vigentes?.completos.has(id) ? [vigentes.completos.get(id)!] : []));
      const completos = new Map(reutilizados.map((r) => [r.pedido_id, r]));
      for (const r of res) if (respaldoEstable(r)) completos.set(r.pedido_id, r);
      cache.respaldo = { completos, en: vigentes?.en ?? ahora };
      return [...reutilizados, ...res];
    }),
    clientes === null ? Promise.resolve(null) : intentar(() => enTrozos<Seguimiento>(deudores, 1000, (ids) => supabase.rpc("cobro_seguimiento_actual", { p_cliente_ids: ids }))),
  ]);

  const respaldo = resumen && new Map(resumen.map((r) => [r.pedido_id, r]));
  const pendientes = resumen?.filter((r) => r.pendientes > 0).map((r) => r.pedido_id) ?? [];
  const detalle = resumen === null ? null : await intentar(() =>
    enTrozos<RequisitoRespaldo>(pendientes, 200, (ids) => supabase.schema("public").rpc("pedido_respaldo_estado", { p_pedido_ids: ids })));
  let requisitos: Map<number, RequisitoRespaldo[]> | null = null;
  if (detalle) {
    requisitos = new Map();
    for (const r of detalle) requisitos.set(r.pedido_id, [...(requisitos.get(r.pedido_id) ?? []), r]);
  }

  return {
    hoy,
    rol: sesion?.rol ?? null,
    usuario: sesion?.user?.email ?? "desconocido",
    nombre: nombre ?? "",
    clientes, clientesHermes, partidas, pedidos, pagos, aplicaciones, autores,
    preparacion: preparacion ?? [],
    conNota: new Set((notas ?? []).map((n) => n.partida_id)),
    revisiones,
    respaldo: respaldo ?? null,
    requisitos,
    seguimiento: seguimiento && new Map(seguimiento.map((s) => [s.cliente_id, s])),
    error: errorCartera,
  };
}

export const pagosPorVerificar = (d: Cobros) => d.pagos?.filter((p) => p.estado === "PROPUESTO") ?? null;
export const confirmadosHoy = (d: Cobros) =>
  d.pagos?.filter((p) => (p.estado === "CONFIRMADO" || p.estado === "ACREDITADO") && p.confirmado_en && diaLaPaz(p.confirmado_en) === d.hoy) ?? null;

export function useCobros(pausado = false, confirmadosDias = 1) {
  const cache = useRef<CacheCobros>({});
  const supabase = useMemo(() => createClient(), []);
  const [datos, setDatos] = useState<Cobros>(VACIO);
  const [cargando, setCargando] = useState(true);
  const enCurso = useRef<Promise<void> | null>(null);

  /** `fresco`: lo pide el usuario o una acción suya, así que no se reutiliza ningún respaldo guardado. */
  function recargar(fresco: unknown = true): Promise<void> {
    if (enCurso.current) return enCurso.current.then(() => recargar(fresco));
    if (fresco !== false) cache.current.respaldo = undefined;
    const consulta = leerCobros(supabase, confirmadosDias, cache.current)
      .then((d) => {
        setDatos(d);
        // El menú muestra el mismo número que la pantalla.
        const pendientes = pagosPorVerificar(d);
        if (pendientes) window.dispatchEvent(new CustomEvent(EVENTO_PENDIENTES, { detail: pendientes.length }));
      })
      .catch((e) => setDatos({ ...VACIO, error: mensajeError(e) }))
      .finally(() => { setCargando(false); enCurso.current = null; });
    enCurso.current = consulta;
    return consulta;
  }

  useHermesRefresh(() => enCurso.current ?? recargar(false), !cargando && !pausado, 60_000);
  useEffect(() => { void recargar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [supabase]);

  return { datos, cargando, recargar, supabase };
}
