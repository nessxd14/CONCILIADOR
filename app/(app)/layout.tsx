import { obtenerSesionHermes } from "@/lib/supabase/session";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AccessNotice } from "@/components/AccessNotice";
import { Sidebar } from "@/components/Sidebar";
import { Avisos } from "@/components/claro/ui";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user, rol },
    error: errorSesion,
  } = await obtenerSesionHermes(supabase);

  if (!user) {
    redirect("/login");
  }


  if (errorSesion || !rol) {
    return <AccessNotice message={errorSesion
      ? "No pudimos validar tu acceso a Hermes. Intenta nuevamente."
      : "Tu cuenta no tiene acceso a Hermes. Solicita la habilitación al administrador."} />;
  }

  // Solo para saludar en el menú; si falla se usa el correo.
  const { data: perfil } = await supabase.schema("public").from("perfil").select("nombre").eq("id", user.id).maybeSingle();

  return (
    <div className="shell cz"><a className="skip-link" href="#contenido">Ir al contenido</a>
      <Sidebar
        email={user.email ?? ""}
        nombre={(perfil as { nombre?: string } | null)?.nombre ?? null}
        rol={rol}
      />
      <Avisos><main id="contenido" className="content">{children}</main></Avisos>
    </div>
  );
}
