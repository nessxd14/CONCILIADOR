import { obtenerSesionHermes } from "@/lib/supabase/session";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export default async function AperturaIndexPage() {
  const supabase = await createClient();
  const {
    data: { user, rol },
    error: errorSesion,
  } = await obtenerSesionHermes(supabase);

  if (errorSesion || rol !== "admin") {
    return (
      <div className="pantalla"><div className="card tarjeta angosta">
        <span>Solo el rol <b>admin</b> puede cargar saldos de apertura.</span>
      </div></div>
    );
  }

  const [{ data: clientes }, { data: aperturas }] = await Promise.all([
    supabase.from("cliente").select("id").order("nombre"),
    supabase.from("movimiento_cuenta").select("cliente_id").eq("tipo", "SALDO_APERTURA"),
  ]);

  const conApertura = new Set((aperturas ?? []).map((r) => r.cliente_id as number));
  const siguiente = (clientes ?? []).find((c) => !conApertura.has(c.id as number));

  if (!siguiente) {
    return (
      <div className="pantalla"><div className="card tarjeta angosta">
        <b>Todos los clientes tienen su saldo de apertura cargado.</b>
        <a href="/clientes" className="lk">Ir a la lista de clientes →</a>
      </div></div>
    );
  }

  redirect(`/apertura/${siguiente.id}`);
}
