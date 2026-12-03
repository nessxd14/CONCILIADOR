// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { FilaRequisitoDoc, VentanaNoRequerido } from "@/components/claro/DocumentosPartes";
import { chipRequisito, lineaRequisito } from "@/lib/documentos";
import type { RequisitoRespaldo } from "@/lib/cobros";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const boton = (el: HTMLElement, texto: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === texto)!;

async function montar(nodo: React.ReactNode) {
  const el = document.createElement("div"); document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(nodo); });
  return { el, cerrar: () => act(async () => { root.unmount(); el.remove(); }) };
}

const requisito = (r: Partial<RequisitoRespaldo>): RequisitoRespaldo => ({
  pedido_id: 1, categoria: "INSTITUCIONAL", requisito: "orden_compra", etiqueta: "Orden de compra", obligatorio: true,
  opcional: false, estado: "falta", documentos: 0, excepcion_motivo: null, excepcion_por: null, ...r,
});
const extra = { titulo: "", documentos: 0, solicitudes: 0, conRecepcion: 0 };

describe("fila de requisito", () => {
  it.each([
    [{ estado: "cargado", documentos: 2 }, "2 documentos cargados", "✓", "Obligatorio"],
    [{ estado: "falta" }, "Falta", "", "Obligatorio"],
    [{ estado: "opcional_vacio", obligatorio: false, opcional: true }, "Opcional · no cuenta para el avance", "", "Opcional"],
    [{ estado: "espera_pago", obligatorio: false, requisito: "comprobante_pago" }, "Llega con el pago · admite Voucher de pago, Foto del cheque, Comprobante de pago SIGEP", "", null],
    [{ estado: "no_requerido", excepcion_motivo: "No lo emite", excepcion_por: "Ana" }, "No requerido · «No lo emite» · Ana", "", "No requerido"],
  ] as const)("estado %o", async (datos, linea, marca, chip) => {
    const r = requisito(datos as Partial<RequisitoRespaldo>);
    const { el, cerrar } = await montar(<ul><FilaRequisitoDoc r={r} chip={chipRequisito(r)} linea={lineaRequisito(r, "institucional", extra)} /></ul>);
    expect(el.querySelector(`.estado-${r.estado}`)?.textContent).toBe(linea);
    expect(el.querySelector(".caja")?.textContent).toBe(marca);
    expect(el.querySelector(".pill")?.textContent ?? null).toBe(chip);
    await cerrar();
  });
});

describe("aviso «No se requiere»", () => {
  const abrir = (obligatorio: boolean, onConfirmar = vi.fn().mockResolvedValue(undefined)) => montar(
    <VentanaNoRequerido requisito={{ etiqueta: "Factura", obligatorio }} numero="PED-00831" subtitulo="x" categoriaTxt="Corporativo" onCancelar={() => {}} onConfirmar={onConfirmar} />);

  it("exige motivo antes de llamar y envía el elegido", async () => {
    const onConfirmar = vi.fn().mockResolvedValue(undefined);
    const { el, cerrar } = await abrir(false, onConfirmar);
    expect(el.textContent).toContain("Vas a marcar «Factura» como no requerido");
    await act(async () => { boton(el, "Sí, no se requiere").click(); });
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("Escribe el motivo: queda registrado");
    expect(onConfirmar).not.toHaveBeenCalled();
    await act(async () => { boton(el, "Se entregó con otro pedido").click(); });
    await act(async () => { boton(el, "Sí, no se requiere").click(); });
    expect(onConfirmar).toHaveBeenCalledWith("Se entregó con otro pedido");
    await cerrar();
  });
  it("si el requisito es obligatorio, agrega la línea roja y el botón rojo", async () => {
    const opcional = await abrir(false);
    expect(opcional.el.querySelector(".aviso-rojo")).toBeNull();
    expect(boton(opcional.el, "Sí, no se requiere").className).toBe("b1");
    await opcional.cerrar();
    const obligatorio = await abrir(true);
    expect(obligatorio.el.querySelector(".aviso-rojo")?.textContent).toContain("obligatorio para clientes corporativos");
    expect(boton(obligatorio.el, "Sí, no se requiere").className).toBe("bd");
    await obligatorio.cerrar();
  });
  it("muestra en español el rechazo de la base", async () => {
    const { el, cerrar } = await abrir(false, vi.fn().mockRejectedValue({ code: "42501", message: "denied" }));
    await act(async () => { boton(el, "Acordado con el cliente").click(); });
    await act(async () => { boton(el, "Sí, no se requiere").click(); });
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("Tu rol no permite esta acción.");
    expect(boton(el, "Sí, no se requiere").disabled).toBe(false);
    await cerrar();
  });
});
