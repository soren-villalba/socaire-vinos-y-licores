# Prueba de flujo completo (datos de prueba, 08/11/2026)

## Qué ya está cargado en la base
- Catálogo: 52 productos, tomados del Excel v9 (mismos códigos del proveedor).
- Historial: 5 capturas de 52 precios cada una.
  - 14/10, 19/10, 24/10 y 03/11: precios de prueba (±1.2 % alrededor del real).
  - 29/10: el pedido real W-MTY316, con sus precios exactos.

## El PDF para subir
`Pedido_W-MTY342_PRUEBA_08-11-2026.pdf` — mismo formato Wine Club, folio W-MTY342, fecha 08/11/2026,
subtotal $404,655.48. Al subirlo en Captura debes ver:

- 52 renglones, cuadra contra el subtotal (diferencia $0.00), ningún SKU nuevo.
- 1 DUDOSO: LICOR 43 (+25 % contra el 03/11).
- Macallan 12/18 y JW Blue/Black se reconocen aunque el proveedor repite el código.

Después de cargarlo, en Decisiones:

| Señal | Productos |
|---|---|
| COMPRAR | Aperol (−6.8 %), Maestro Dobel Diamante 700 (−5.9 %), JW Black (−5.9 %), Don Julio 70 (−5.1 %), Cinzano Spritz (−5.0 %) |
| CARO - ESPERAR | Licor 43 (+20.2 %), Bacardí Blanco 700 (+6.6 %), Hendrick's (+5.8 %), Clase Azul Reposado (+5.0 %), Macallan 12 (+5.0 %) |
| NORMAL | Los otros 42 |

(Porcentaje = precio de hoy contra el promedio de 30 días; 6 registros por producto.)

## Para la venta
Genera el pedido en Decisiones, márcalo Recibido en Compras para que haya existencia y costo, y luego registra la venta.

## Al terminar
Correr `limpiar_datos_de_prueba.sql` en el SQL Editor de Supabase. Las 5 cargas de prueba tienen archivo `PRUEBA-historico`.
