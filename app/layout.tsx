import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import "./anticipos.css";
import "./despacho.css";
import "./redesign.css";
import "./cobro-trazabilidad.css";
import "./claro.css";

export const metadata: Metadata = {
  title: "Conciliador",
  description: "Cobros y cuentas · ROARI",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-BO">
      <body>{children}</body>
    </html>
  );
}
