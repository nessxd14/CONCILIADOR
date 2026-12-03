# Product
<!-- impeccable:product-schema 1 -->

## Platform
web

## Users
Usuarios de administración, gerencia, comercial, caja y almacén con permisos diferenciados. Trabajan con cobros, pedidos y documentación por cliente.

## Product Purpose
Hermes es el libro auxiliar de cuentas por cobrar de ROARI/Cation. Permite consultar rápidamente saldos y movimientos, revisar pagos y resolver documentos que frenan el cobro. La visión general reúne la cartera y su revisión; las vistas de tesorería, proveedores y resultados expresan su cobertura pendiente hasta disponer de fuentes completas.

## Capabilities and Constraints
Next.js y Supabase. Hermes y Seller/Cation ya comparten la misma base y autenticación: POS/almacén en `public`, cartera en `hermes`. Se preservan RPC, autorización, RLS y trazabilidad. Dinero con Decimal.js; partidas, anticipos, mayor auxiliar, siguen sus flujos existentes. Los documentos de respaldo son los del Seller (bucket `pedido-adjuntos`); el expediente documental anterior queda como historial.

La cartera confirmada por cobrar y el saldo a favor se suman por separado, sin compensar crédito entre clientes. `PROPUESTO` es un pago recibido/registrado pendiente de verificar. Solo gerente/admin verifican mediante el RPC existente; la conciliación bancaria requiere una fuente adicional. Los saldos confirmado y provisional conservan etiquetas distintas. Una fuente ausente o una consulta fallida se muestran como no disponibles, no como cero.

El rediseño se integra localmente. No publica producción, no modifica el esquema o permisos, no añade cronjobs y no cambia Seller. La consulta de próximos vencimientos permanece pendiente de integrar. Caja, bancos, obligaciones de proveedores, ingresos, costos y gastos no se inventan para completar las vistas financieras.

## Brand Commitments
Nombre visible en el menú: Conciliador («Cobros y cuentas · ROARI»). Desde el 2/12/2026 Ness retiró el cristal oscuro: la interfaz usa **Azul Claro**, claro y sobrio, con Inter y cifras tabulares. El sistema implementado se registra en `DESIGN.md`.

## Evidence on Hand
Código de CONCILIADOR, documentación de la base compartida con Cation y la maqueta aprobada de Azul Claro. La revisión visual del rediseño se hizo en local con datos inventados; falta el recorrido autenticado con registros reales.

## Product Principles
Priorizar la consulta rápida de saldos y movimientos. Distinguir recepción registrada, verificación contable y conciliación bancaria. Distinguir dato desconocido de saldo cero. Conservar controles contables, permisos y trazabilidad. Permitir operar desde escritorio, tablet y móvil.
