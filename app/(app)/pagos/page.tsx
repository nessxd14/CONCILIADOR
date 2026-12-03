import { PantallaPagos } from "@/components/claro/Pagos";

export default async function Page({ searchParams }: { searchParams: Promise<{ pago?: string }> }) {
  const id = Number((await searchParams).pago);
  return <PantallaPagos inicial={Number.isInteger(id) && id > 0 ? id : undefined} />;
}
