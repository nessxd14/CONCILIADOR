"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mensajeError } from "@/lib/cobros";
import { formatBs, parseMontoInput } from "@/lib/money";
import type { ClienteCredito } from "@/lib/types";
import { useAviso, Ventana } from "./ui";

type Props = {
  supabase: SupabaseClient<any, any>;
  cliente: { id: number; nombre: string };
  onClose: () => void;
  onCambio: () => Promise<void> | void;
};

/** Por cliente, como la registra hermes.registrar_nota_credito. Solo admin. */
export function VentanaNotaCredito({ supabase, cliente, onClose, onCambio }: Props) {
  const avisar = useAviso();
  const [monto, setMonto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    const valor = parseMontoInput(monto);
    if (!valor || !valor.gt(0)) { setError("Escribe un monto mayor a cero"); return; }
    if (!motivo.trim()) { setError("Escribe el motivo"); return; }
    setGuardando(true); setError(null);
    try {
      const res = await supabase.rpc("registrar_nota_credito", { p_cliente_id: cliente.id, p_monto: valor.toFixed(2), p_motivo: motivo.trim() });
      if (res.error) throw res.error;
      avisar(`Nota de crédito de ${formatBs(valor.toFixed(2))} registrada`);
      onClose();
      await onCambio();
    } catch (e) { setError(mensajeError(e)); setGuardando(false); }
  }

  return <Ventana titulo="Nota de crédito" subtitulo={cliente.nombre} onClose={onClose} botones={<>
    <button type="button" className="b2" onClick={onClose}>Cancelar</button>
    <button type="button" className="b1" disabled={guardando} onClick={() => void guardar()}>Registrar nota</button>
  </>}>
    <span className="sm mu">Rebaja la deuda del cliente sin entrada de dinero (descuento, redondeo, devolución).</span>
    <label className="col"><span className="campo">Monto (Bs)</span><input className="in" inputMode="decimal" value={monto} onChange={(e) => { setMonto(e.target.value); setError(null); }} placeholder="0.00" /></label>
    <label className="col"><span className="campo">Motivo</span><input className="in" value={motivo} onChange={(e) => { setMotivo(e.target.value); setError(null); }} placeholder="Ej.: redondeo acordado con el cliente" /></label>
    {error && <span role="alert" className="error">{error}</span>}
  </Ventana>;
}

const PLAZOS = [0, 15, 30, 60];
const textoPlazo = (d: number) => (d === 0 ? "Contado" : `${d} días`);

/** hermes.actualizar_credito_cliente: solo gerente, con motivo cuando cambia. */
export function VentanaCredito({ supabase, cliente, credito, onClose, onCambio }: Props & { credito: ClienteCredito }) {
  const avisar = useAviso();
  const [limite, setLimite] = useState(String(credito.limite_credito ?? ""));
  const [plazo, setPlazo] = useState(credito.plazo_dias);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const plazos = PLAZOS.includes(credito.plazo_dias) ? PLAZOS : [...PLAZOS, credito.plazo_dias].sort((a, b) => a - b);

  async function guardar() {
    // Vacío = sin límite registrado; nunca se convierte en cero.
    const valor = limite.trim() ? parseMontoInput(limite) : null;
    if (limite.trim() && (!valor || valor.lt(0))) { setError("Escribe un límite válido"); return; }
    if (!motivo.trim()) { setError("Escribe el motivo del cambio"); return; }
    setGuardando(true); setError(null);
    try {
      const res = await supabase.rpc("actualizar_credito_cliente", {
        p_cliente_id: cliente.id, p_sector: credito.sector, p_limite_credito: valor ? valor.toFixed(2) : null,
        p_plazo_dias: plazo, p_motivo: motivo.trim(),
      });
      if (res.error) throw res.error;
      avisar("Crédito actualizado");
      onClose();
      await onCambio();
    } catch (e) { setError(mensajeError(e)); setGuardando(false); }
  }

  return <Ventana titulo="Editar crédito" subtitulo={cliente.nombre} onClose={onClose} botones={<>
    <button type="button" className="b2" onClick={onClose}>Cancelar</button>
    <button type="button" className="b1" disabled={guardando} onClick={() => void guardar()}>Guardar</button>
  </>}>
    <label className="col"><span className="campo">Límite de crédito (Bs)</span><input className="in" inputMode="decimal" value={limite} onChange={(e) => { setLimite(e.target.value); setError(null); }} /></label>
    <label className="col"><span className="campo">Plazo</span><select className="in" value={plazo} onChange={(e) => setPlazo(Number(e.target.value))}>{plazos.map((d) => <option key={d} value={d}>{textoPlazo(d)}</option>)}</select></label>
    <label className="col"><span className="campo">Motivo del cambio</span><input className="in" value={motivo} onChange={(e) => { setMotivo(e.target.value); setError(null); }} placeholder="Queda en el historial del crédito" /></label>
    <span className="xs mu">El disponible es el límite menos lo que debe confirmado. Los pagos por verificar no lo aumentan.</span>
    {error && <span role="alert" className="error">{error}</span>}
  </Ventana>;
}
