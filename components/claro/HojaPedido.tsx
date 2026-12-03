"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mensajeError, textoPaso } from "@/lib/cobros";
import type { FilaPedido } from "@/lib/filas-cobros";
import { formatBs } from "@/lib/money";
import { puedeConfirmarPagos, type Rol } from "@/lib/roles";
import { Pill, useAviso, Ventana } from "./ui";

const bs = (v: string | null) => (v === null ? "—" : formatBs(v));

export async function marcarRevisado(supabase: SupabaseClient<any, any>, pedidoId: number) {
  const { error } = await supabase.rpc("marcar_pedido_revisado", { p_pedido_id: pedidoId });
  if (error) throw error;
}

export function HojaPedido({ fila, rol, supabase, onClose, onDocumentos, onCambio }: {
  fila: FilaPedido; rol: Rol | null; supabase: SupabaseClient<any, any>;
  onClose: () => void; onDocumentos: () => void; onCambio: () => Promise<void> | void;
}) {
  const router = useRouter();
  const avisar = useAviso();
  const [titulo, setTitulo] = useState<string | null>(null);
  const [partida, setPartida] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let activo = true;
    void (async () => {
      try {
        const [t, p] = await Promise.all([
          supabase.schema("public").rpc("pedido_adjuntos_titulo_proceso", { p_pedido_id: fila.id }),
          supabase.from("partida_abierta").select("id").eq("pedido_id", fila.id).neq("estado", "ANULADA").order("id").limit(1),
        ]);
        if (!activo) return;
        if (typeof t.data === "string") setTitulo(t.data.trim() || null);
        setPartida((p.data as { id: number }[] | null)?.[0]?.id ?? null);
      } catch { /* Son datos secundarios: la hoja sirve sin ellos. */ }
    })();
    return () => { activo = false; };
  }, [fila.id, supabase]);

  async function revisar() {
    setGuardando(true);
    try {
      await marcarRevisado(supabase, fila.id);
      avisar(`${fila.numero} marcado como revisado`);
      onClose();
      await onCambio();
    } catch (e) { avisar(mensajeError(e)); setGuardando(false); }
  }

  return <Ventana titulo={fila.numero} subtitulo={`${fila.cliente} · ${fila.hora}`} onClose={onClose} botones={<>
    {fila.clienteId != null && <button type="button" className="b2" onClick={() => { onClose(); router.push(`/clientes/${fila.clienteId}`); }}>Ir al cliente</button>}
    {fila.despachado && <button type="button" className="b2" onClick={onDocumentos}>Documentos</button>}
    {puedeConfirmarPagos(rol) && !fila.anulado && !fila.revisadoPor && <button type="button" className="b1" disabled={guardando} onClick={() => void revisar()}>Marcar revisado</button>}
  </>}>
    <div className="row entre"><Pill tono={fila.tono}>{fila.estado}</Pill><span className="sm mu">{textoPaso(fila.paso, fila.anulado)}</span></div>
    <div className="card tres">
      <div className="col"><span className="xs mu">Total</span><strong className="num">{bs(fila.total)}</strong></div>
      <div className="col"><span className="xs mu">Pagado</span><strong className="num">{bs(fila.pagado)}</strong></div>
      <div className="col"><span className="xs mu">Falta</span><strong className="num">{bs(fila.falta)}</strong></div>
    </div>
    <div className="row entre sm"><span>Documentos: <strong>{fila.docs}</strong></span><span className="mu">{fila.categoriaTxt}</span></div>
    {titulo && <span className="sm mu">Título: «{titulo}»</span>}
    {fila.revisadoPor && <span className="gestionado">✓ Revisado por {fila.revisadoPor}</span>}
    {partida !== null && fila.clienteId != null && <button type="button" className="lk" onClick={() => router.push(`/clientes/${fila.clienteId}/expediente/${partida}`)}>Abrir expediente</button>}
  </Ventana>;
}
