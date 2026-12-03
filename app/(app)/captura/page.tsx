"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { leerPaginas } from "@/lib/captura/db";
import { leerCola, type ItemCola } from "@/lib/captura/queue";

/** La captura al expediente anterior se retiró: los documentos se cargan por pedido. */
export default function CapturaPage() {
  const [cola, setCola] = useState<ItemCola[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setCola(leerCola()), []);

  /** Fotos que quedaron en este equipo sin enviarse: se descargan para cargarlas en su pedido. */
  async function descargar(item: ItemCola) {
    setError(null);
    try {
      const paginas = await leerPaginas(item.id, item.paginas);
      paginas.forEach((blob, i) => {
        const url = URL.createObjectURL(blob);
        const enlace = document.createElement("a");
        enlace.href = url;
        enlace.download = `${item.partidaDocumentoInterno}-${item.documentoEtiqueta}-${i + 1}.${blob.type === "application/pdf" ? "pdf" : "jpg"}`;
        document.body.append(enlace);
        enlace.click();
        enlace.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    } catch { setError(`No se pudieron leer las fotos de ${item.partidaDocumentoInterno}.`); }
  }

  return <div className="pantalla">
    <header className="col"><h1 className="h1">Los documentos ahora se cargan por pedido</h1></header>
    <div className="regla">Cárgalos desde el pedido en el Seller o en el Conciliador: es el mismo expediente y se ve en los dos. Lo que ya estaba en el expediente anterior se conserva como historial.</div>
    <div className="row"><Link href="/documentos" className="b1 enlace-boton">Ir a Documentos</Link></div>
    {cola.length > 0 && <section className="card tarjeta" aria-label="Fotos sin enviar">
      <strong>En este equipo quedaron {cola.length === 1 ? "1 captura" : `${cola.length} capturas`} sin enviar</strong>
      <span className="sm mu">No se van a enviar solas. Descárgalas y cárgalas en el pedido que corresponda.</span>
      {cola.map((item) => <div className="row entre" key={item.id}>
        <span className="sm">{item.partidaDocumentoInterno} · {item.documentoEtiqueta} · {item.paginas === 1 ? "1 foto" : `${item.paginas} fotos`}</span>
        <button type="button" className="b2" onClick={() => void descargar(item)}>Descargar</button>
      </div>)}
      {error && <span role="alert" className="error">{error}</span>}
    </section>}
  </div>;
}
