"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { Tono } from "@/lib/cobros";

export const Pill = ({ tono, children }: { tono: Tono; children: React.ReactNode }) => <span className={`pill bg-${tono}`}>{children}</span>;
export const Etiqueta = ({ tono, children }: { tono: Tono; children: React.ReactNode }) => <span className={`tag bg-${tono}`}>{children}</span>;
export const Barra = ({ porcentaje }: { porcentaje: number }) => <div className="bar" aria-hidden="true"><span style={{ width: `${porcentaje}%` }} /></div>;

export function NoDisponible({ que, onRetry }: { que?: string; onRetry: () => void }) {
  return <div className="no-disponible" role="alert">
    <span>{que ? `${que}: no disponible` : "No disponible"}</span>
    <button type="button" className="lk" onClick={onRetry}>Reintentar</button>
  </div>;
}

export const Cargando = ({ texto = "Consultando…" }: { texto?: string }) => <div className="card vacio" role="status">{texto}</div>;
export const Vacio = ({ children }: { children: React.ReactNode }) => <div className="card vacio">{children}</div>;

export function Buscador({ valor, onChange, etiqueta }: { valor: string; onChange: (v: string) => void; etiqueta: string }) {
  return <label className="buscador">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
    <input type="search" value={valor} onChange={(e) => onChange(e.target.value)} placeholder={etiqueta} aria-label={etiqueta} />
    {valor && <button type="button" className="lk" onClick={() => onChange("")}>Limpiar</button>}
  </label>;
}

/** true en teléfonos (< 768 px): las tablas pasan a tarjetas. */
export function useCompacto() {
  return useSyncExternalStore(
    (avisar) => {
      const m = window.matchMedia?.("(max-width: 767px)");
      m?.addEventListener("change", avisar);
      return () => m?.removeEventListener("change", avisar);
    },
    () => Boolean(window.matchMedia?.("(max-width: 767px)").matches),
    () => false,
  );
}

export function Ventana({ titulo, subtitulo, onClose, botones, children }: {
  titulo: string; subtitulo?: string; onClose: () => void; botones?: React.ReactNode; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d || d.open) return;
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }, []);
  return <dialog ref={ref} className="ventana" aria-labelledby={id}
    onCancel={(e) => { e.preventDefault(); onClose(); }}
    onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="ventana-panel">
      <div className="ventana-cabeza">
        <div className="col"><strong id={id}>{titulo}</strong>{subtitulo && <span className="xs mu">{subtitulo}</span>}</div>
        <button type="button" className="ventana-cerrar" aria-label="Cerrar" onClick={onClose}>✕</button>
      </div>
      <div className="ventana-cuerpo">{children}</div>
      {botones && <div className="ventana-pie">{botones}</div>}
    </div>
  </dialog>;
}

const ContextoAviso = createContext<(mensaje: string) => void>(() => {});
export const useAviso = () => useContext(ContextoAviso);

export function Avisos({ children }: { children: React.ReactNode }) {
  const [mensaje, setMensaje] = useState("");
  const reloj = useRef<ReturnType<typeof setTimeout>>(undefined);
  const avisar = useCallback((m: string) => {
    clearTimeout(reloj.current);
    setMensaje(m);
    reloj.current = setTimeout(() => setMensaje(""), 3000);
  }, []);
  useEffect(() => () => clearTimeout(reloj.current), []);
  return <ContextoAviso.Provider value={avisar}>
    {children}
    <div role="status" aria-live="polite" className={mensaje ? "aviso" : "sr-only"}>{mensaje}</div>
  </ContextoAviso.Provider>;
}
