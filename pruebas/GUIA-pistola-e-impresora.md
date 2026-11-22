# Guía corta: probar la pistola y la impresora de etiquetas

Para hacer **antes de usar el inventario con mercancía real**. Toma unos 20 minutos.
Necesitas: la pistola Steren COM-599 conectada por USB, una impresora normal (de hoja) y, cuando llegue, la de etiquetas.

> Antes de empezar: entra a la app → **Datos y respaldo → Descargar respaldo (.xlsx)**.

Para no crear botellas de más, usa la **botella de prueba** que ya existe: `0001 01 000000004 6`
(producto TEQDJA77M0070). Si la pruebas en una venta, queda en su historial para siempre; es normal.

---

## 1. La pistola, sin la app (2 min)

1. Abre el **Bloc de notas**.
2. Escanea el código de fábrica de cualquier botella.
3. Debe aparecer el número completo (13 dígitos) y el cursor debe **bajar de renglón** solo (eso es el Enter).

Si no baja de renglón, la pistola no manda Enter: hay que configurarla con los códigos de su manual (sufijo "CR" o "Enter").

## 2. Imprimir la etiqueta de prueba en hoja normal (3 min)

1. App → **Inventario → Etiquetas** → filtro **Todas**.
2. Marca la casilla de la botella `0001 01 000000004 6`.
3. En "Tamaño de etiqueta" elige **Hoja carta** → **Imprimir 1 elegidas**.
4. En la ventana de impresión: **escala 100 % / tamaño real** (no "ajustar a la página") y márgenes predeterminados.
5. Cuando pregunte "¿Se imprimieron bien?", contesta **Sí** solo si se ven las barras nítidas.
6. Repite con el tamaño **Rollo 40 × 25 mm** (sale en hoja, pero con las barras más delgadas): sirve para ver si la pistola lee la etiqueta más chica.

## 3. ¿La pistola lee el código de 16 números? (5 min) — **la prueba más importante**

1. En el **Bloc de notas**, escanea la etiqueta impresa.
2. Debe salir exactamente: `0001010000000046` (16 números, sin espacios) y bajar de renglón.
3. Prueba también:
   - la etiqueta de 40 × 25 mm;
   - de cerca (5 cm) y de lejos (20 cm);
   - un poco inclinada;
   - pegada en una botella (superficie curva).

| Resultado | Qué hacer |
|---|---|
| Sale `0001010000000046` siempre | Perfecto: se queda el código de 16 números. |
| No lee nada | Probablemente la pistola tiene apagado **Code 128**. Actívalo con el código de configuración del manual y repite. |
| Sale cortado o con números de más | Avísame qué salió exactamente (cópialo del Bloc de notas). |
| Solo falla la de 40 × 25 | Usar rollo de 50 × 30 mm o más grande. |
| Nada funciona | Plan B ya previsto: volver al código de 13 números (EAN-13). Avísame y lo cambio. |

## 4. Escanear dentro de la app (2 min)

1. App → **Inventario → Escanear**, haz clic en la casilla de código y escanea la etiqueta.
2. Debe salir el producto y la tarjeta **"Esta botella en concreto"** con su **Historial** (al menos "Alta" y, si la marcaste, "Etiqueta impresa").

## 5. La impresora de etiquetas (cuando llegue) (5 min)

1. Instala el controlador del fabricante y crea en Windows el tamaño de papel de tu rollo (por ejemplo 50 × 30 mm).
2. App → Etiquetas → elige el tamaño de tu rollo → imprime la botella de prueba.
3. En la ventana de impresión: elige la impresora de etiquetas, el tamaño de papel del rollo, **márgenes: ninguno**, **escala 100 %**,
   y quita "encabezados y pies de página".
4. Debe salir **una etiqueta por botella**, centrada y sin cortar. Escanéala como en el paso 3.

Si sale cortada o en dos etiquetas: revisa que el tamaño de papel en Windows coincida exactamente con el rollo.

## 6. Prueba completa de una venta (5 min, opcional)

Esto **sí registra una venta real**, que luego deshaces:

1. **Inventario → Surtir**: escanea la etiqueta de prueba y el código de fábrica de otra botella del mismo producto.
   Si la app dice "Código no registrado", usa **Ligarlo** para asociar ese código de fábrica al producto (solo la primera vez).
2. Cliente: `PRUEBA`. Revisa que diga "1 de 2" en "Botellas con código único" y "1" en "Etiquetas nuevas". **Registrar salida**.
3. Se abre la impresión de 1 etiqueta nueva: imprímela, **pégala en esa segunda botella** y escanéala.
4. Para deshacer: **Ventas** → abre la venta de `PRUEBA` → **Borrar**. Las 2 botellas regresan al almacén (queda en su historial).
   La segunda botella se queda con su etiqueta nueva: ya está identificada para cuando se venda de verdad.

## 7. Traspaso con botellas, con sesión real (10 min)

Los pasos 1 a 6 ya se probaron el 10/11/2026. Este es el que falta: mover botellas con etiqueta de una ubicación a otra.
Hazlo **con tu sesión real** (no en `?demo`) y descarga antes un respaldo.

1. **Configuración → Ubicaciones** → agrega una ubicación llamada `PRUEBA`.
2. **Inventario → Traspasos → + Nuevo traspaso**: sale de tu ubicación principal, llega a `PRUEBA`.
   Escanea la etiqueta de prueba `0001 01 000000004 6` y el código de fábrica de otra botella. **Registrar traspaso**.
   - Debe quedar con folio `TRP-…` y **En tránsito**.
   - En **Existencias** la botella sale de la principal, aparece en la columna **En tránsito** y el **Total empresa** no cambia.
3. Abre el traspaso → **Recibir**: escanea solo la etiqueta (no marques la otra) → **Recibir en PRUEBA**.
   - La botella con etiqueta queda en `PRUEBA`; en **Escanear** su ficha dice la ubicación y el historial muestra "Traspaso enviado" y "Traspaso recibido" con el folio.
   - La botella de fábrica cuenta según lo que capturaste en la columna "sin código".
4. Haz un segundo traspaso de regreso (`PRUEBA` → principal) con la misma etiqueta, y esta vez **no la escanees** al recibir.
   - Debe quedar **EXTRAVIADA** y contar como faltante. En su ficha usa **Regresar al almacén**: vuelve a su ubicación con un ajuste de +1.
5. Para dejar todo como estaba: traspasa a la principal lo que quede en `PRUEBA` y desactiva `PRUEBA` en Configuración → Ubicaciones
   (la app no deja desactivarla mientras tenga botellas). Todo queda en el historial de la botella; es normal.

## 8. Qué avisarme

- ¿La pistola manda Enter? (paso 1)
- ¿Lee el código de 16 números en 50 × 30 y en 40 × 25? (paso 3)
- ¿La app reconoce la botella y muestra su historial? (paso 4)
- Marca y modelo de la impresora de etiquetas, y si la etiqueta salió completa (paso 5).
- En el traspaso: ¿la botella pasó a En tránsito, llegó a `PRUEBA` y quedó como extraviada cuando no la escaneaste? (paso 7)
