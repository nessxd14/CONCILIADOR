import { PantallaPedidos, type Pestana } from "@/components/claro/Pedidos";

export default async function Page({ searchParams }: { searchParams: Promise<{ vista?: string }> }) {
  const { vista } = await searchParams;
  const inicial: Pestana = vista === "deudas" || vista === "documentos" ? vista : "actividad";
  return <PantallaPedidos key={inicial} inicial={inicial} />;
}
