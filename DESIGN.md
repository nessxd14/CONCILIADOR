---
name: "Conciliador"
description: "Azul Claro: cobros y cuentas por cobrar, claro y sobrio."
colors:
  pagina: "#F4F7FB"
  carta: "#FFFFFF"
  borde: "#DCE5F0"
  borde-control: "#C7D5E6"
  tinta: "#0F2A4A"
  secundario: "#2E4766"
  apagado: "#4A6385"
  azul: "#1259B8"
  azul-hover: "#0B4A9E"
  azul-suave: "#E6F1FE"
  ambar-fondo: "#FFF1D6"
  ambar: "#8A4B00"
  calido: "#FFFAF0"
  calido-borde: "#F0C877"
  verde-fondo: "#E3F4EA"
  verde: "#146C3A"
  rojo-fondo: "#FDECEA"
  rojo: "#A8261B"
  gris-fondo: "#EEF1F5"
  gris: "#4F5F73"
  banner: "#0F2A4A"
  banner-campana: "#FFD98A"
typography:
  fontFamily: "\"Inter Variable\", \"Segoe UI\", system-ui, sans-serif"
  numeros: "tabular-nums"
rounded:
  control: "8px"
  panel: "12px"
  ventana: "14px"
---

# Design System: Conciliador

## Overview

**Azul Claro.** Fondo claro, tarjetas blancas con borde fino, azul para actuar. El dinero y su estado mandan. La dirección de cristal oscuro quedó retirada por decisión de Ness (2/12/2026); `.impeccable/dark-glass-direction.md` es historia.

La referencia de disposición, textos y comportamiento es la maqueta «Conciliador» (artefacto `DwKwrGLj8fSkREpFfTvzBd`).

## Colors

Los valores del encabezado son normativos y viven como variables en `app/claro.css`.

- **Azul:** acción principal y selección. Azul suave para la opción activa del menú y avisos de regla.
- **Ámbar:** por verificar, cobrar hoy. La tarjeta cálida marca lo que todavía no baja la deuda.
- **Verde:** confirmado, gestionado, completo.
- **Rojo:** rechazo, error, falta obligatoria.
- **Gris:** anulado u opcional.

Todo estado se escribe: nunca solo color.

## Typography

Inter Variable (`@fontsource-variable/inter`). Todo importe usa cifras tabulares. Título de página 28px/700; cuerpo 14px; auxiliar 13px y 12px.

## Layout

- Escritorio: menú lateral de 248px agrupado en Resumen, Cobros, Compras y precios, y Administración.
- Teléfono (< 768px): barra superior con título (flecha en las fichas), navegación inferior Pedidos / Pagos / Clientes / Más. Las tablas de cobros pasan a tarjetas.
- Controles táctiles de al menos 44px en teléfono.

## Components

Las clases de las pantallas de cobros se limitan a `.pantalla` en `app/claro.css`: tarjeta (`.card`), botones (`.b1`, `.b2`, `.bd`, `.lk`), etiquetas (`.pill`, `.tag`), filtros (`.chip`, `.pp`), indicadores (`.kp`), banner, pestañas, tabla (`.t`) y ventana (`<dialog>`, hoja inferior en teléfono). Cada acción responde con un aviso abajo al centro (`role="status"`, unos 3 s).

## Cascada

`globals.css`, `anticipos.css`, `despacho.css`, `redesign.css`, `cobro-trazabilidad.css` y al final `claro.css`. Las primeras visten las pantallas anteriores con la misma paleta.

## Do's and Don'ts

- **Do** mostrar «No disponible» y «Reintentar» cuando falta un dato; nunca cero.
- **Do** distinguir por verificar de confirmado.
- **Don't** usar degradados, desenfoques ni resplandores.
- **Don't** compensar el crédito de un cliente contra la deuda de otro.
