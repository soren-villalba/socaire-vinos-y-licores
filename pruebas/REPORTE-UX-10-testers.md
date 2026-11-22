# Reporte UX: 10 testers simulados (08/11/2026)

Método: 10 agentes (Haiku), en serie, sin contexto del sistema. Cada uno hizo de un señor de 55-66 años con apuro que sabe Excel básico. Solo recibieron la URL (modo demo local, `?demo`) y un objetivo. Máximo ~25 acciones cada uno.

Aviso: son simulaciones. Los hallazgos de "no responde / pantalla pegada" pueden venir en parte de cómo el agente hace clic o teclea. Hay que verificarlos a mano (ver sección "Por verificar").

## Resultado por tester
| # | Objetivo | Resultado |
|---|---|---|
| 1 | Qué comprar hoy y armar pedido | Parcial |
| 2 | Registrar venta 3 Don Julio + 2 Aperol | NO |
| 3 | Cotización con 5% descuento + IVA | NO |
| 4 | Ventas/utilidad del mes y comparar con mes pasado | Parcial |
| 5 | Encontrar y corregir precios de venta bajos | Parcial |
| 6 | Existencias, marcar pedido recibido | NO |
| 7 | Llegar a subir el PDF del proveedor | Parcial (no subió archivo) |
| 8 | Ver precio del 14/oct vs hoy (Aperol, Licor 43) | NO |
| 9 | Dar de alta producto nuevo + respaldo | NO |
| 10 | Cambiar margen a 18%, IVA, umbrales; usar en celular | Parcial |

Ninguno completó su objetivo al 100%.

## Problemas por frecuencia / gravedad

### A. Cifras que no cuadran entre pantallas (testers 1, 5, 6, 7)
- "Comprar (1)" vs "Importe estimado $273,840.62 / 30 producto(s) / 442 botellas" en la misma pantalla. El resumen cuenta todas las pestañas pero parece pertenecer a la pestaña visible.
- Compras del día muestra "Inversión sugerida $309,635.46" y "Comprar ya 0"; Decisiones dice $273,840.62.
- Hoy dice "Para reponer 46"; Decisiones deja 30 marcados.
- Maestro Dobel Diamante: "Pedir 280" (~$136k en una línea) sin explicar por qué; en Bacardí el detalle dice "Cantidad sugerida 16" y la tabla otro número.
- Cantidades "Pedir" ya prellenadas sin saber si son sugerencia o pedido listo.

### B. Palabras que no se entienden (casi todos)
- **NEGADO** (10/10 lo malinterpreta: creen que el proveedor negó algo). También AJUSTADO, DUDOSO, OK.
- **PEPS** (costo unit. PEPS, costo de ventas PEPS, valor del inventario PEPS).
- **IEPS, °GL, "Código repetido", "Palabra del nombre que lo distingue", "Código en la lista del proveedor"**.
- **"Margen s/costo" vs "Margen s/venta" vs "Margen bruto"**: se confunden.
- **"En camino" / "Exist. + camino" / "Tengo"**.
- **Tres precios para el mismo producto**: "Precio ref. con IVA", "Precio actual", "Precio calculado", "Precio sugerido", "Último precio de venta". Aperol mostró $327.00 / $281.90 / $259.35.
- **Tolerancia, Umbral COMPRAR, Umbral CARO, Prioridad 1/3/4, Punto de equilibrio, Rotación, Días de inventario, Señal de compra por tendencia, Precios ajustados, "REPONER MÍNIMO (precio caro)", "vs. promedio -5.9%"** (no se sabe si negativo es bueno).
- **"Importe estimado" / "Inversión (con imp.)"**: no dice si incluye IVA.
- **"Captura del día", "Folio W-MTY342", "No registra compras: esas salen del pedido"**.

### C. Fechas y periodos
- "Desde 01/11/2026 – Hasta 30/11/2026" junto a "Precios al 08/11/2026": no se sabe a qué se refiere cada una; "Hasta" define también la tabla "Por mes (12 meses…)".
- "Mes pasado" muestra todo en $0.00 sin decir "no hay ventas registradas" (parece error).
- "Fecha de la referencia 29/10/2026" sin explicar.
- "Vigencia (días) · válida hasta 11/11/2026": no queda claro.
- El historial por fecha de un producto no se encuentra (nadie pudo ver el precio del 14/oct). "Registros 6" no se puede tocar.

### D. Flujos que se atoran
- **Buscador de producto en "Registrar venta" y "Nueva cotización" no muestra lista** (testers 2 y 3, sin éxito con nombre ni SKU). Además "Don Julio 70" no se relaciona con "DON JULIO AÑEJO 70 700 ML".
- **Precio unitario en cotización** es sin IVA mientras el catálogo muestra "con IVA"; casilla "Sumar IVA (16%)" desmarcada por defecto sin aclarar.
- **Marcar compra como Recibida**: en Compras todo ya sale Recibido y "Por surtir" vacío; no hay botón visible (probablemente solo falta contexto, pero el tester no encontró dónde).
- **"Generar pedido"** da miedo: dice que "cuenta como en camino"; no queda claro si es irreversible o a quién se manda.
- **Guardar sin confirmación clara**: en Configuración no sale "Guardado"; en Revisar precio salen a la vez "Precio actualizado" y "Modo demo: no se guardan cambios".
- **Error técnico**: `new row violates row-level security policy for table "cp_productos"` al guardar producto (en demo; igual conviene traducirlo).
- Botón "Usar $185.00" en la tabla se ve apagado; solo funcionó dentro de la ficha.
- Selector de Categoría no se queda al elegir con mouse (testers 9).
- Configuración: los desplegables "¿Sumar IVA al costo?", "¿Sumar IEPS…?", etc. se ven vacíos; el aviso de que cambiar el margen afecta lo ya registrado está escondido en ⓘ.
- En celular: "Registrar venta" de Hoy lleva a la lista de Ventas, no al formulario; pestañas de Decisiones cortadas a la derecha.
- "//Tota" visible en la tabla de Ventas (texto roto).
- El botón "+ Registrar venta" queda sobre una fila y abre "Editar venta" de otra si se pulsa mientras carga.

### E. Por verificar a mano (posibles bugs reales)
1. Menú lateral: en testers 8 y 9 la URL cambió (`#/datos`, Hoy, Compras…) pero la pantalla se quedó en Catálogo hasta recargar. Tester 1 vio algo similar con las pestañas de Decisiones.
2. Buscador de producto en Registrar venta / Nueva cotización sin lista de sugerencias.
3. Pestañas "Reponer (46)" que no cambian la tabla al primer clic.
4. Texto "//Tota" en Ventas.

## Lo que sí funcionó (mencionado por los testers)
- Pestaña "Decisiones del día", "Comprar ya" en verde, texto "Qué significa" bajo la tabla.
- Tarjetas de Hoy con números grandes, menú lateral con nombres simples, barra inferior en celular.
- Enlaces "Qué significa" y "Cómo funciona el pedido".
- Botón "+ Producto", textos de ayuda bajo cada campo de Configuración.

## Mejoras sugeridas por los "señores" (resumen)
1. Reemplazar NEGADO por "No cubre el costo" (o similar). Glosario corto con ⓘ para PEPS, IEPS, margen s/costo vs s/venta, En camino.
2. Un solo precio por producto con fecha escrita y etiqueta clara (¿con o sin IVA?).
3. Cuadrar totales con la pestaña activa, o rotularlos "todas las pestañas".
4. Confirmaciones visibles: "Guardado" / "No guardado" tras cada acción. Mensajes de error en español sencillo.
5. Unidades en todos los números (botellas, $, %, días).
6. Estado vacío explícito: "No hay ventas registradas en octubre".
7. Historial de precios por producto con fechas y botón "Ver historial".
8. Pasos de 3 puntos en Captura ("1 Subo, 2 Reviso, 3 Pido") y aviso claro de qué hace "Generar pedido".
9. Ganancia en pesos por botella, y una línea grande "Ganancia de noviembre después de gastos".

## Estado al 21/11/2026

Revisado en modo demo (`?demo`), en escritorio (1280 px) y en celular (390 px), con el navegador automatizado.

| Hallazgo | Estado |
|---|---|
| E1. Menú lateral: cambia la dirección pero no la pantalla | Ya no pasa: Datos, Hoy, Compras, Decisiones, Ventas, Catálogo, Existencias y Resultados abren su pantalla al primer clic (también desde la barra inferior del celular) |
| E2. Buscador de producto sin lista en Registrar venta y Nueva cotización | Resuelto: lista propia con todas las palabras en nombre o SKU, sin importar acentos. "don julio 70" propone DON JULIO AÑEJO 70 700 ML primero |
| E3. Pestañas de Decisiones que no cambian la tabla al primer clic | Resuelto: Comprar, Revisar precio, Reponer y Todos cambian la tabla y la dirección al primer clic |
| E4. Texto "//Tota" en Ventas | Ya no aparece; el pie de la tabla dice "Total" |
| D. "Registrar venta" de Hoy lleva a la lista y no al formulario | Resuelto: abre el formulario de venta; "Nueva cotización" abre la cotización nueva |
| D. Error de RLS en inglés | Resuelto: se traduce a "No se pudo guardar: tu sesión no tiene permiso…" |
| D. Configuración sin aviso de guardado | Resuelto: sale "Configuración guardada" |
| B. NEGADO y palabras técnicas | Resuelto: "No cubre costo", "Ajuste leve", glosario plegable en Decisiones, Ventas y Análisis |
| C. Historial de precios por fecha | Resuelto: "Ver historial de precios por fecha" en la ficha del producto |
| D. Pestañas de Decisiones cortadas en celular | Se desplazan de lado dentro de su barra; la página ya no se sale de la pantalla |

Sin errores en la consola durante la revisión.
