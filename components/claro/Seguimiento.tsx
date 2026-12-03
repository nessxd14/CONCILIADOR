"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { chipSeguimiento, errorFecha, fechaCorta, fechasRapidas, mensajeError, type Seguimiento } from "@/lib/cobros";
import { hoyLocal } from "@/lib/fechas";
import { puedeConfirmarPagos, type Rol } from "@/lib/roles";
import { Etiqueta, useAviso, Ventana } from "./ui";

type Cliente = { id: number; nombre: string };

/** Chip + «Ya lo gestioné» / «Deshacer» / fecha. Solo gerente y admin ven los botones. */
export function ControlesSeguimiento({ supabase, rol, cliente, fila, onCambio, sinChip = false }: {
  supabase: SupabaseClient<any, any>; rol: Rol | null; cliente: Cliente; fila: Seguimiento | undefined;
  onCambio: () => Promise<void> | void; sinChip?: boolean;
}) {
  const avisar = useAviso();
  const [ocupado, setOcupado] = useState(false);
  const [fecha, setFecha] = useState(false);
  const { chip, gestionado, botonFecha } = chipSeguimiento(fila);
  const puede = puedeConfirmarPagos(rol);

  async function llamar(rpc: string, mensaje: string) {
    setOcupado(true);
    try {
      const { error } = await supabase.rpc(rpc, { p_cliente_id: cliente.id });
      if (error) throw error;
      avisar(mensaje);
      await onCambio();
    } catch (e) { avisar(mensajeError(e)); }
    finally { setOcupado(false); }
  }

  return <div className="seguimiento">
    {!sinChip && chip && <Etiqueta tono={chip.tono}>{chip.texto}</Etiqueta>}
    {gestionado && <span className="gestionado">✓ {gestionado}
      {puede && <button type="button" className="lk xs" disabled={ocupado} onClick={() => void llamar("cobro_deshacer_gestion", "Gestión deshecha")}>Deshacer</button>}
    </span>}
    {puede && !gestionado && <div className="acciones">
      <button type="button" className="b1" disabled={ocupado} onClick={() => void llamar("cobro_marcar_gestionado", `${cliente.nombre}: gestionado hoy. La deuda sigue visible hasta que pague.`)}>Ya lo gestioné</button>
      <button type="button" className="b2" disabled={ocupado} onClick={() => setFecha(true)}>{botonFecha}</button>
    </div>}
    {fecha && <VentanaFecha supabase={supabase} cliente={cliente} inicial={fila?.proxima_fecha ?? null} onClose={() => setFecha(false)} onCambio={onCambio} />}
  </div>;
}

function VentanaFecha({ supabase, cliente, inicial, onClose, onCambio }: {
  supabase: SupabaseClient<any, any>; cliente: Cliente; inicial: string | null; onClose: () => void; onCambio: () => Promise<void> | void;
}) {
  const avisar = useAviso();
  const hoy = hoyLocal();
  const rapidas = fechasRapidas(hoy);
  const [fecha, setFecha] = useState(inicial && inicial >= hoy ? inicial : rapidas[0].fecha);
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    const invalida = errorFecha(fecha, hoy);
    if (invalida) { setError(invalida); return; }
    setGuardando(true); setError(null);
    try {
      const res = await supabase.rpc("cobro_programar", { p_cliente_id: cliente.id, p_fecha: fecha, p_nota: nota.trim() || null });
      if (res.error) throw res.error;
      avisar(`Próximo cobro a ${cliente.nombre}: ${fechaCorta(fecha)}`);
      onClose();
      await onCambio();
    } catch (e) { setError(mensajeError(e)); setGuardando(false); }
  }

  return <Ventana titulo="Próxima fecha de cobro" subtitulo={cliente.nombre} onClose={onClose} botones={<>
    <button type="button" className="b2" onClick={onClose}>Cancelar</button>
    <button type="button" className="b1" disabled={guardando} onClick={() => void guardar()}>Guardar fecha</button>
  </>}>
    <span className="sm mu">¿Cuándo le vuelves a cobrar?</span>
    <div className="row">{rapidas.map((r) => <button type="button" key={r.etiqueta} aria-pressed={fecha === r.fecha} className={`chip ${fecha === r.fecha ? "on" : ""}`} onClick={() => { setFecha(r.fecha); setError(null); }}>{r.etiqueta}</button>)}</div>
    <label className="col"><span className="campo">Otra fecha</span><input className="in" type="date" min={hoy} value={fecha} onChange={(e) => { setFecha(e.target.value); setError(null); }} /></label>
    <label className="col"><span className="campo">Nota (opcional)</span><input className="in" value={nota} maxLength={300} onChange={(e) => setNota(e.target.value)} placeholder="Ej.: dijo que paga cuando cobre" /></label>
    {error && <span role="alert" className="error">{error}</span>}
  </Ventana>;
}
