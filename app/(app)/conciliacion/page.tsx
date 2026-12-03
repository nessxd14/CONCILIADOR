import { redirect } from "next/navigation";

export default async function Page({ searchParams }: { searchParams: Promise<{ pago?: string }> }) {
  const { pago } = await searchParams;
  redirect(pago && /^\d+$/.test(pago) ? `/pagos?pago=${pago}` : "/pagos");
}
