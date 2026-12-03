"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useHermesRefresh } from "@/lib/supabase/use-refresh";
import { EVENTO_PENDIENTES } from "@/lib/use-cobros";
import { contarPedidosPendientes, EVENTO_DOCUMENTOS } from "@/lib/documentos-datos";

const D = {
  resumen: "M4 20V10M10 20V4M16 20v-7M22 20H2", pedidos: "M3 4h2l2.4 11h11L21 8H7M9 20h.01M17 20h.01", pagos: "M3 6h18v13H3zM3 10h18M7 15h4",
  clientes: "M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5", demanda: "M4 5h16v11H9l-5 4z",
  compras: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8", precios: "M20 12l-8 8-9-9V3h8zM7.5 7.5h.01", documentos: "M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5",
  mayor: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11", incidencias: "M12 3 2 21h20ZM12 9v5M12 17v.1",
  apertura: "M12 5v14M5 12h14", mas: "M4 7h16M4 12h16M4 17h16",
} as const;
type Clave = keyof typeof D;
type Item = { clave: Clave; label: string; href?: string };

const TITULOS: [string, string][] = [
  ["/pedidos", "Pedidos y deudas"], ["/pagos", "Pagos por verificar"], ["/resumen", "Resumen"], ["/clientes/nuevo", "Nuevo cliente"],
  ["/clientes", "Clientes"], ["/compras", "Lo que nos piden"], ["/documentos", "Documentos"], ["/captura", "Documentos"], ["/mayor", "Mayor de cartera"],
  ["/incidencias", "Incidencias"], ["/apertura", "Apertura de saldos"], ["/tesoreria", "Tesorería"], ["/proveedores", "Proveedores"], ["/resultados", "Resultados"],
];

const ROLES: Record<string, string> = { admin: "Administrador", gerente: "Gerente", supervisor: "Supervisor", comercial: "Comercial", caja: "Caja", almacen: "Almacén", auditor: "Auditor" };

const Trazo = ({ d, size = 18 }: { d: string; size?: number }) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

/** Pagos propuestos para el número del menú; null mientras no se conozca. */
function usePendientes(preview: boolean, pathname: string) {
  const [pendientes, setPendientes] = useState<number | null>(null);
  const supabase = useMemo(() => (preview ? null : createClient()), [preview]);
  async function contar() {
    if (!supabase) return;
    try {
      const { count, error } = await supabase.from("pago").select("id", { count: "exact", head: true }).eq("estado", "PROPUESTO");
      setPendientes(error ? null : count ?? null);
    } catch { setPendientes(null); }
  }
  useHermesRefresh(contar, !preview, 60_000);
  useEffect(() => { void contar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [supabase, pathname]);
  useEffect(() => {
    const oir = (e: Event) => setPendientes((e as CustomEvent<number>).detail);
    window.addEventListener(EVENTO_PENDIENTES, oir);
    return () => window.removeEventListener(EVENTO_PENDIENTES, oir);
  }, []);
  return pendientes;
}

/** Pedidos despachados con documentos pendientes; null mientras no se conozca. */
function useDocumentosPendientes(preview: boolean) {
  const [pendientes, setPendientes] = useState<number | null>(null);
  const supabase = useMemo(() => (preview ? null : createClient()), [preview]);
  async function contar() {
    if (!supabase) return;
    try { setPendientes(await contarPedidosPendientes(supabase)); } catch { setPendientes(null); }
  }
  // Recorre todos los despachados: se refresca con menos frecuencia que los pagos.
  useHermesRefresh(contar, !preview, 300_000);
  useEffect(() => {
    void contar();
    const oir = () => void contar();
    window.addEventListener(EVENTO_DOCUMENTOS, oir);
    return () => window.removeEventListener(EVENTO_DOCUMENTOS, oir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  return pendientes;
}

export function Sidebar({ email, rol, nombre = null, preview = false }: {
  email: string; rol: string | null; nombre?: string | null; preview?: boolean;
}) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const [cerrando, setCerrando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mas, setMas] = useState(false);
  const pendientes = usePendientes(preview, pathname);
  const documentos = useDocumentosPendientes(preview);
  useEffect(() => setMas(false), [pathname]);

  const grupos: { titulo: string | null; items: Item[] }[] = [
    { titulo: null, items: [{ clave: "resumen", label: "Resumen", href: "/resumen" }] },
    { titulo: "COBROS", items: [
      { clave: "pedidos", label: "Pedidos y deudas", href: "/pedidos" },
      { clave: "pagos", label: "Pagos por verificar", href: "/pagos" },
      { clave: "clientes", label: "Clientes", href: "/clientes" },
    ] },
    { titulo: "COMPRAS Y PRECIOS", items: [
      { clave: "demanda", label: "Lo que nos piden", href: "/compras/demanda" },
      { clave: "compras", label: "Compras" },
      { clave: "precios", label: "Precios de venta" },
    ] },
    { titulo: "ADMINISTRACIÓN", items: [
      { clave: "documentos", label: "Documentos", href: "/documentos" },
      { clave: "mayor", label: "Mayor de cartera", href: "/mayor" },
      { clave: "incidencias", label: "Incidencias", href: "/incidencias" },
      ...(rol === "admin" || preview ? [{ clave: "apertura" as const, label: "Apertura de saldos", href: "/apertura" }] : []),
    ] },
  ];

  const destino = (href: string) => {
    if (!preview) return href;
    if (href === "/pedidos") return "/vista-previa";
    if (href === "/clientes") return "/vista-previa/cliente";
    return `/vista-previa${href === "/pagos" ? "/conciliacion" : href}`;
  };
  const activo = (href: string) => (preview ? pathname === destino(href) : pathname === href || pathname.startsWith(`${href}/`));
  const marca = (item: Item) => {
    const n = item.clave === "pagos" ? pendientes : item.clave === "documentos" ? documentos : null;
    return Boolean(n) && <span className="nb">{n}</span>;
  };

  const enlace = (item: Item) => item.href
    ? <Link key={item.clave} href={destino(item.href)} className={`nv ${activo(item.href) ? "on" : ""}`} aria-current={activo(item.href) ? "page" : undefined} onClick={() => setMas(false)}>
        <Trazo d={D[item.clave]} /><span className="nv-texto">{item.label}</span>{marca(item)}
      </Link>
    : <span key={item.clave} className="nv nv-prox" aria-disabled="true"><Trazo d={D[item.clave]} /><span className="nv-texto">{item.label}</span><span className="nv-nota">Próx.</span></span>;

  async function cerrarSesion() {
    setCerrando(true); setError(null);
    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;
      router.push("/login"); router.refresh();
    } catch { setError("No se pudo cerrar la sesión. Reintenta."); setCerrando(false); }
  }

  const persona = nombre?.trim().split(/\s+/)[0] || email.split("@")[0];
  const usuario = <div className="nav-usuario">
    <span className="nav-avatar" aria-hidden="true">{persona.slice(0, 1).toUpperCase()}</span>
    <div className="nav-persona"><strong>{persona}</strong><span>{(rol && ROLES[rol]) || "Sin rol asignado"}{preview && " · datos de ejemplo"}</span></div>
    {!preview && <button type="button" className="nav-salir" aria-label="Cerrar sesión" title="Cerrar sesión" disabled={cerrando} onClick={cerrarSesion}><Trazo d="M9 21H3V3h6M10 12h11M17 8l4 4-4 4" /></button>}
    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;

  const detalle = /^\/clientes\/\d+/.test(pathname);
  const titulo = detalle ? "Ficha de cliente" : TITULOS.find(([ruta]) => pathname.startsWith(ruta))?.[1] ?? "Conciliador";
  const principales: Item[] = [{ clave: "pedidos", label: "Pedidos", href: "/pedidos" }, { clave: "pagos", label: "Pagos", href: "/pagos" }, { clave: "clientes", label: "Clientes", href: "/clientes" }];
  const enMas = !principales.some((i) => activo(i.href!));

  return <>
    <aside className="sidebar" aria-label="Navegación principal">
      <Link href={destino("/pedidos")} className="nav-marca" aria-label="Conciliador, inicio">
        <span className="nav-logo" aria-hidden="true">H</span><span className="nav-persona"><strong>Conciliador</strong><span>Cobros y cuentas · ROARI</span></span>
      </Link>
      <nav>{grupos.map((g) => <div key={g.titulo ?? "inicio"} className="nav-grupo">{g.titulo && <span className="nav-titulo">{g.titulo}</span>}{g.items.map(enlace)}</div>)}</nav>
      {usuario}
    </aside>

    <header className="barra-movil">
      {detalle
        ? <button type="button" className="barra-atras" aria-label="Volver" onClick={() => router.back()}><Trazo d="M15 5l-7 7 7 7" size={20} /></button>
        : <span className="nav-logo" aria-hidden="true">H</span>}
      <strong>{titulo}</strong>
    </header>

    <nav className="nav-inferior" aria-label="Navegación">
      {principales.map((i) => <Link key={i.clave} href={destino(i.href!)} className={`bn ${!mas && activo(i.href!) ? "on" : ""}`} onClick={() => setMas(false)}>
        <Trazo d={D[i.clave]} size={20} />{i.label}{marca(i)}
      </Link>)}
      <button type="button" className={`bn ${mas || enMas ? "on" : ""}`} aria-expanded={mas} aria-controls="hoja-mas" onClick={() => setMas(!mas)}><Trazo d={D.mas} size={20} />Más</button>
    </nav>
    {mas && <div id="hoja-mas" className="hoja-mas" role="dialog" aria-label="Más secciones" onKeyDown={(e) => { if (e.key === "Escape") setMas(false); }}>
      {grupos.flatMap((g) => g.items).filter((i) => !principales.some((p) => p.clave === i.clave)).map(enlace)}
      {usuario}
    </div>}
  </>;
}
