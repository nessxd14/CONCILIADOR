import { describe, expect, it } from "vitest";
import { leerCobros, VIDA_CACHE_MS, type CacheCobros } from "../use-cobros";

/** Base simulada: registra cada tabla, vista o función consultada y responde con datos fijos. */
function baseFalsa(completos: number[], incompletos: number[]) {
  const llamadas: { que: string; args?: unknown }[] = [];
  let getUser = 0;
  const pedidos = [...completos, ...incompletos].map((id) => ({ id, numero: `P-${id}`, categoria: "MAYOR", estado: "COMPLETADO", creado_en: "2026-12-01T12:00:00Z", cliente_id: 1, total: "10" }));
  const datos: Record<string, unknown[]> = { pedido: pedidos };
  const respuesta = (que: string, args?: unknown) => {
    llamadas.push({ que, args });
    if (que === "rol_actual") return { data: "gerente", error: null };
    if (que === "pedido_respaldo_resumen") {
      const ids = (args as { p_pedido_ids: number[] }).p_pedido_ids;
      return { data: ids.map((id) => ({ pedido_id: id, total: 2, cumplidos: completos.includes(id) ? 2 : 1, completo: completos.includes(id), falta_obligatorio: false, pendientes: completos.includes(id) ? 0 : 1, espera_pago: false })), error: null };
    }
    if (["pedidos_revisados", "pedido_respaldo_estado", "cobro_seguimiento_actual"].includes(que)) return { data: [], error: null };
    return { data: que === "perfil" ? { nombre: "Néstor Meneses" } : datos[que] ?? [], error: null };
  };
  const consulta = (que: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "in", "eq", "not", "gte", "or", "order", "range"]) b[m] = () => b;
    b.maybeSingle = () => Promise.resolve(respuesta(que));
    b.then = (ok: (v: unknown) => unknown, mal: (e: unknown) => unknown) => Promise.resolve(respuesta(que)).then(ok, mal);
    return b;
  };
  const rpc = (nombre: string, args?: unknown) => Promise.resolve(respuesta(nombre, args));
  const cliente = {
    auth: { getUser: async () => { getUser++; return { data: { user: { id: "u1", email: "n@cation.bo" } }, error: null }; } },
    from: consulta, rpc, schema: () => ({ from: consulta, rpc }),
  };
  return { cliente: cliente as never, llamadas, getUser: () => getUser };
}

const idsPedidosAResumen = (llamadas: { que: string; args?: unknown }[]) =>
  llamadas.filter((l) => l.que === "pedido_respaldo_resumen").flatMap((l) => (l.args as { p_pedido_ids: number[] }).p_pedido_ids).sort((a, b) => a - b);

describe("leerCobros con caché", () => {
  it("la segunda recarga no valida otra vez la sesión ni pide los respaldos ya completos", async () => {
    const base = baseFalsa([1, 2, 3], [4]);
    const cache: CacheCobros = {};
    const primera = await leerCobros(base.cliente, 1, cache);
    expect(base.getUser()).toBe(1);
    expect(idsPedidosAResumen(base.llamadas)).toEqual([1, 2, 3, 4]);
    expect(primera.nombre).toBe("Néstor");
    expect(primera.rol).toBe("gerente");

    base.llamadas.length = 0;
    const segunda = await leerCobros(base.cliente, 1, cache);
    expect(base.getUser()).toBe(1);
    expect(base.llamadas.some((l) => l.que === "rol_actual" || l.que === "perfil")).toBe(false);
    expect(idsPedidosAResumen(base.llamadas)).toEqual([4]);
    // El resultado es el mismo que con la consulta completa.
    expect([...segunda.respaldo!.keys()].sort()).toEqual([1, 2, 3, 4]);
    expect(segunda.respaldo!.get(2)!.completo).toBe(true);
    expect(segunda.nombre).toBe("Néstor");
    expect(segunda.rol).toBe("gerente");
  });

  it("sin caché, o con la caché vencida, vuelve a consultarlo todo", async () => {
    const base = baseFalsa([1, 2], [3]);
    const cache: CacheCobros = {};
    await leerCobros(base.cliente, 1, cache);
    cache.respaldo!.en -= VIDA_CACHE_MS + 1;
    cache.sesion!.en -= VIDA_CACHE_MS + 1;
    base.llamadas.length = 0;
    await leerCobros(base.cliente, 1, cache);
    expect(base.getUser()).toBe(2);
    expect(idsPedidosAResumen(base.llamadas)).toEqual([1, 2, 3]);
  });
});
