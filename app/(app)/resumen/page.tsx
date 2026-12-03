"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import Decimal from "decimal.js";
import { Indicadores } from "@/components/claro/Pedidos";
import { Cargando, NoDisponible, Vacio } from "@/components/claro/ui";
import { formatBs } from "@/lib/money";
import { dec } from "@/lib/cobros";
import { pagosPorVerificar, useCobros } from "@/lib/use-cobros";

export default function ResumenPage() {
  const router = useRouter();
  const { datos, cargando, recargar } = useCobros();
  const deudores = datos.clientes?.filter((c) => dec(c.saldo_confirmado).gt(0))
    .sort((a, b) => dec(b.saldo_confirmado).comparedTo(dec(a.saldo_confirmado))) ?? null;
  const mayor = deudores?.length ? dec(deudores[0].saldo_confirmado) : new Decimal(1);

  return <div className="pantalla">
    <header className="col solo-escritorio"><h1 className="h1">Resumen</h1><span className="mu">La cartera de un vistazo</span></header>
    {cargando ? <Cargando texto="Consultando la cartera…" /> : <>
      <Indicadores datos={datos} onRetry={() => void recargar()} onIr={(d) => {
        const pago = pagosPorVerificar(datos)?.[0]?.id;
        router.push(d === "pagos" ? (pago ? `/pagos?pago=${pago}` : "/pagos") : `/pedidos?vista=${d}`);
      }} />
      <section className="card ranking" aria-label="Quién nos debe">
        <strong>Quién nos debe</strong>
        {deudores === null ? <NoDisponible que="Cartera" onRetry={() => void recargar()} />
          : deudores.length === 0 ? <Vacio>Nadie nos debe.</Vacio>
          : deudores.map((c) => <Link key={c.cliente_id} href={`/clientes/${c.cliente_id}`} className="col fila-ranking">
              <span className="row entre nowrap"><span className="sm fuerte">{c.cliente}</span><strong className="sm num">{formatBs(c.saldo_confirmado)}</strong></span>
              <span className="bar gruesa" aria-hidden="true"><span style={{ width: `${dec(c.saldo_confirmado).div(mayor).times(100).toFixed(1)}%` }} /></span>
            </Link>)}
      </section>
    </>}
  </div>;
}
