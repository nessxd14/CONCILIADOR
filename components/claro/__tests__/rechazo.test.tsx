// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { VentanaRechazo } from "@/components/claro/Pagos";

const boton = (el: HTMLElement, texto: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === texto)!;

describe("diálogo de rechazo", () => {
  it("no envía sin motivo y envía el motivo rápido elegido", async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const onRechazar = vi.fn().mockResolvedValue(undefined);
    const el = document.createElement("div"); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<VentanaRechazo subtitulo="Cliente · Bs 10.00" onClose={() => {}} onRechazar={onRechazar} />); });

    await act(async () => { boton(el, "Rechazar pago").click(); });
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("Escribe el motivo del rechazo");
    expect(onRechazar).not.toHaveBeenCalled();

    await act(async () => { boton(el, "El monto no coincide").click(); });
    await act(async () => { boton(el, "Rechazar pago").click(); });
    expect(onRechazar).toHaveBeenCalledWith("El monto no coincide");
    await act(async () => { root.unmount(); });
  });

  it("muestra en español el error de la base y deja reintentar", async () => {
    const onRechazar = vi.fn().mockRejectedValue({ code: "42501", message: "permission denied" });
    const el = document.createElement("div"); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<VentanaRechazo subtitulo="x" onClose={() => {}} onRechazar={onRechazar} />); });
    await act(async () => { boton(el, "Comprobante ilegible").click(); });
    await act(async () => { boton(el, "Rechazar pago").click(); });
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("Tu rol no permite esta acción.");
    expect(boton(el, "Rechazar pago").disabled).toBe(false);
    await act(async () => { root.unmount(); });
  });
});
