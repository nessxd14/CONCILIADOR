"use client";

import { useEffect, useRef } from "react";

/** Al volver a la pestaña no se repite una consulta que terminó hace menos de esto. */
export const MINIMO_ENTRE_CONSULTAS_MS = 30_000;

/**
 * Consulta mientras la pantalla está visible y al volver a ella. La carga inicial pertenece a la página.
 * Cada consulta cuesta cuota de la base compartida: por defecto una por minuto, y el foco de la
 * ventana no vuelve a consultar si los datos tienen menos de 30 segundos.
 */
export function useHermesRefresh(refresh: () => Promise<void>, enabled = true, intervalMs = 60_000) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (!enabled) return;
    let pending = false;
    let active = true;
    // La carga inicial de la página cuenta como reciente.
    let ultimaOk = Date.now();
    const run = async (minimo: number) => {
      if (!active || pending || document.visibilityState !== "visible") return;
      if (Date.now() - ultimaOk < minimo) return;
      pending = true;
      try { await latest.current(); ultimaOk = Date.now(); }
      catch { /* La página presenta sus errores; un fallo no cuenta como reciente y se puede reintentar. */ }
      finally { pending = false; }
    };
    const minimoFoco = Math.min(MINIMO_ENTRE_CONSULTAS_MS, intervalMs);
    const onFocus = () => { void run(minimoFoco); };
    const onVisible = () => { if (document.visibilityState === "visible") void run(minimoFoco); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    // El temporizador no repite si el foco acaba de consultar.
    const timer = window.setInterval(() => { void run(intervalMs / 2); }, intervalMs);
    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [enabled, intervalMs]);
}
