# Control de precios · Vinos y licores

Versión con base de datos del Excel `Control_Precios_Vinos_Licores_v9`. Hace lo mismo que el libro
(captura del día, tablero, compras del día, precios de venta, ventas y compras con PEPS, resultados,
por producto, gráfica, lista de precios, catálogo, cotización y configuración) y además:

- Lee directo el **PDF del proveedor** (folio, fecha, renglones, subtotal y "POR SURTIR").
- Guarda las **cotizaciones** con folio y las saca en PDF.
- **Reportes en PDF** (Tablero, Compras del día, Precios de venta, Resultados, Por producto).
- **Respaldo completo** en Excel e **importación** del Excel v9 o de un respaldo.
- Sin límites de 100 productos / 20,000 registros. Funciona en celular.

## Dónde viven los datos

Supabase, proyecto propio de Socaire (ref `pggmxujnqazylkmankar`). Todas las tablas del control de precios empiezan con `cp_`
y no tocan las de la app de pedidos. Solo el usuario registrado como dueño (tabla `cp_duenos`)
puede ver o cambiar datos.

## Primer uso

1. **Crear tu usuario**: en Supabase → proyecto de Socaire → Authentication → Users → *Add user*
   (correo y contraseña, marca *Auto Confirm User*).
2. **Registrarlo como dueño** (SQL Editor, cambia el correo):
   ```sql
   insert into public.cp_duenos (user_id)
   select id from auth.users where email = 'tu-correo@ejemplo.com';
   ```
3. Abre la app, entra con ese correo y ve a **Datos y respaldo → Importar o restaurar** y elige
   `Control_Precios_Vinos_Licores_v9.xlsx` (o el .xlsm). Carga catálogo, historial, compras por
   surtir, lista de precios y configuración.

## Rutina diaria

1. **Captura del día**: subir la lista o pedido del proveedor → revisar estados → *Cargar del día*.
   Solo carga precios al Historial (y altas de productos); no registra compras.
2. **Decisiones del día**: marcar qué comprar y cuánto → *Generar pedido*. El pedido se registra en
   Compras como *Por surtir* y sale en PDF o texto para el proveedor. En *Revisar precio*, usar el
   precio sugerido donde ya no cubras el costo.
3. Cuando llegue la mercancía: Compras → *Recibir todo* el folio del pedido. Registra ventas.

## Inventario con pistola y código único por botella

Menú **Inventario**: Existencias, Escanear, Recibir, Surtir, Conteo físico, Códigos, Etiquetas y Movimientos.
Existencia = compras recibidas − ventas ± ajustes. La pistola (Steren COM-599) lee códigos 1D y QR y teclea el número seguido de Enter.
Pistola e impresora probadas el 10/11/2026. **Cómo operar día a día y qué código escanear en cada momento:** `guia-de-uso/GUION-inventario-y-codigos.md`
(fuera de esta carpeta). Regla de oro: si la botella ya tiene etiqueta Socaire, escanea siempre la etiqueta.

**El código único de cada botella**
- 16 números en Code 128: cuenta (4) + sitio (2) + consecutivo (9) + dígito de control. Ejemplo: `0001 01 000000005 3`.
- La cuenta (Socaire = 0001) y el sitio (CEDIS = 01) se cambian en Configuración; solo afecta a las etiquetas nuevas.
- Los códigos viejos de 13 números (empiezan con 29) siguen funcionando.

**Cuándo se crea la etiqueta**
- **Al vender (lo normal)**: en Surtir, con la casilla "Etiquetar al vender" (encendida). Si la botella ya tiene código, se vende con ese;
  si no (código de fábrica, caja o cantidad tecleada), recibe uno nuevo ya vendido y se abre la impresión de su etiqueta. Venta, botellas
  y códigos se guardan en una sola operación: si algo falla, no se guarda nada.
- **Al recibir (opcional, apagado)**: casilla en Recibir, útil para botellas caras. También con "+ Generar códigos" en Etiquetas.
- Etiquetas se imprimen en rollo (50×30, 40×25, 60×40 mm) o en hoja carta, desde Inventario → Etiquetas.

**Qué puedes hacer con una botella** (Inventario → Escanear → su ficha)
- Ver su historial completo: alta, etiqueta impresa, venta (a quién, cuándo, en cuánto), devoluciones, merma, muestra y conteos.
- **Deshacer la venta de esta botella**: regresa al almacén y la venta baja en 1 (si era la única, se borra).
- **Registrar merma** o **Registrar como muestra**: sale de la existencia con un ajuste.
- Borrar una venta completa en Ventas también regresa sus botellas al almacén.

**Historial (bitácora)**: la base anota sola cada movimiento con fecha, hora, usuario, sitio y documento. Nadie puede editarlo ni borrarlo,
y una botella con historial no se puede borrar. Conteo físico anota qué botellas se vieron y cuáles no aparecieron.

Una merma, muestra o extravío se deshace con **Regresar al almacén** en la ficha de la botella (ver "Sucursales y traspasos").

Tablas: `cp_codigos`, `cp_ajustes`, `cp_unidades` (botellas) y `cp_unidad_movs` (historial). Cambios de base guardados en `migraciones/`.

## Pegar una lista (en vez de teclear)

El botón **Pegar lista** (o **Pegar pedido**) está en: Ventas (+ Registrar venta), Cotizaciones (editor), Compras, Inventario → Conteo físico, Inventario → Surtir y Traspasos (nuevo).

1. Copia la lista donde la tengas (WhatsApp, correo, Excel, PDF) y pégala en la ventana. Un producto por renglón.
2. **Interpretar**: la app saca la cantidad, el precio (si trae `$` o `@`) y busca el producto en tu catálogo. Entiende, por ejemplo, `3 Glenfiddich 12`, `Aperol x6`, `Don Julio Blanco - 4`, `Aperol 9`, `2 Hendricks $950`, `3 litros` (= 3000 ml), un SKU, o filas copiadas de Excel.
3. Revisa la tabla: cada renglón dice **Seguro / Probable / Revisa / Sin producto**. Corrige el producto o la cantidad, o quita el renglón con la ×. Los saludos y encabezados se ignoran solos; lo que no tiene producto no se agrega.
4. **Agregar**: pasa los renglones a la pantalla donde estabas. Nada se guarda hasta que guardes ahí (venta, cotización, compra, conteo…).

Un mismo producto en dos renglones se suma. En Cotizaciones el precio pegado se toma como precio manual sin IVA; en Ventas, si no trae precio, se pone tu precio de hoy; en Compras, el precio de lista de hoy.

## Sucursales y traspasos

**Activarlo**: Configuración (o Inventario → Traspasos) → *Ubicaciones* → agrega tu segunda sucursal o almacén. Mientras tengas **una sola** ubicación, la app se ve igual que siempre.

- **La principal** es donde cae todo lo que ya tenías (compras, ventas y ajustes sin ubicación). Se puede renombrar; no se puede desactivar.
- Con 2 o más ubicaciones aparecen selectores **"Recibir en"** (Recibir y Compras), **"Sale de"** (Surtir y Ventas), **"En qué ubicación"** (Movimientos) y **"Ubicación que estás contando"** (Conteo físico, que compara contra lo que hay en ESA ubicación).
- **Existencias** muestra una columna por ubicación, **En tránsito** y **Total empresa**. Decisiones, Catálogo y mínimos/máximos siguen usando el total de la empresa.
- **Traspaso** (Inventario → Traspasos → + Nuevo traspaso): eliges de dónde sale y a dónde llega, agregas productos (a mano o con *Pegar lista*) y se registra con folio `TRP-0001`. Queda **En tránsito**: ya salió del origen, aún no entra al destino, y sigue contando en el total de la empresa.
  - **Recibir**: abres el traspaso y confirmas cuántas botellas llegaron (por defecto, todas). Si llegó menos, la diferencia queda como **faltante**: baja la existencia de la empresa y se anota un ajuste en Movimientos con el folio. No se puede recibir más de lo enviado (el sobrante se registra aparte).
  - **Recibir de inmediato**: casilla para cuando la mercancía ya está en el destino y no hubo viaje.
  - **Cancelar**: solo mientras está en tránsito; las botellas siguen en el origen.
  - **Dinero**: el costo con impuestos de cada botella se congela al crear el traspaso; se ve el valor a costo, el valor a precio de venta y lo que costó lo faltante.
- Si pides más de lo que hay en el origen, la app avisa y te deja continuar (queda negativo, como en Surtir).
- **Botellas con código único** (etiqueta Socaire) viajan con su código:
  - Cada botella con código sabe **en qué ubicación está** (se ve en su ficha y en Etiquetas). Las nuevas quedan donde las recibes (Recibir → "Recibir en") o donde las generas (Etiquetas → "Están en").
  - **Enviar**: en el traspaso nuevo escanea las botellas con la pistola. Una etiqueta Socaire viaja con su código; un código de fábrica solo suma cantidad. La app no deja enviar una botella que no está en el origen, que ya va en otro traspaso o que figura vendida, merma o extraviada.
  - **Recibir**: abre el traspaso y escanea las botellas con código que llegaron (o "Marcar todas como llegadas"). Las **sin código** se capturan en su columna. Las botellas con código que no escaneas quedan **EXTRAVIADAS** en el destino, con quién, cuándo y bajo qué folio en su historial, y cuentan como faltante.
  - **Cancelar**: las botellas con código regresan a su lugar con una anotación.
  - **Surtir** solo vende botellas que están en la ubicación de "Sale de". **Conteo físico** de una sucursal compara contra lo que hay en ESA ubicación: una botella escaneada que figura en otra ubicación, vendida, en tránsito o extraviada se avisa y no se cuenta.
  - **Regresar al almacén**: en la ficha de una botella con merma, muestra o extravío aparece el botón para deshacerlo. La botella vuelve al almacén (a su ubicación) y se anota un ajuste de +1; el ajuste original no se borra, así todo queda en el historial.
  - **Código de fábrica de una botella que ya tiene etiqueta**: en Surtir, Conteo físico y Traspasos, si lees un código de fábrica y de ese producto hay botellas etiquetadas en esa ubicación, la app pregunta si la botella trae etiqueta; si sí, quita la lectura para que escanees la etiqueta (así no se cuenta dos veces ni se crea una segunda etiqueta).

Tablas: `cp_ubicaciones`, `cp_traspasos`, `cp_traspaso_items`, `cp_traspaso_unidades` (botellas con código de cada traspaso) y la columna `ubicacion_id` (opcional) en `cp_compras`, `cp_ventas`, `cp_ajustes` y `cp_unidades`.

## Control por peso con el reporte de Wansoft

**Una sola vez: qué se cuenta**

1. En Wansoft descarga **Ventas por sucursal** en Excel. En Control por peso → **Items de Wansoft**, súbelo: la app trae el menú y separa las bebidas con licor.
2. *Revisar y aceptar* las copas que reconoció en tu Catálogo. En las demás, abre el item y escribe su receta, o usa *No contar*. Con un grupo elegido puedes quitar todos juntos.
3. En **Recetas** ves y corriges qué licores y cuántos ml lleva cada bebida. Sin ml, es un shot.

Cuando el menú cambie, sube otro reporte: solo se agregan los items nuevos.

**En cada corte** (Control por peso → **Pesar con reporte**)

1. Sube el Excel con el periodo **desde el pesaje anterior**. La app avisa si las fechas no coinciden.
2. Escribe lo que marca la báscula en cada botella. Si hay varias del mismo producto, pésalas todas: los shots se reparten según lo que bajó cada una.
3. *Guardar pesajes* guarda juntas las que dicen Listo. Si una falla, no se guarda ninguna.

**Mermas** (Control por peso → **Mermas**): cuánto se perdió en un periodo, por barra y por producto, con PDF. Toca un producto para ver sus pesajes. El costo solo lo ve Control de precios.

Tablas: `cp_wansoft_items` y `cp_wansoft_recetas`.

## Respaldo

Datos y respaldo → **Descargar respaldo completo** (solo SUDO): todo Barra y Cocina en un archivo. Se recomienda una vez por semana.
Solo se restaura en una instalación nueva: ver `instalador/GUIA.md`.

Para precios e inventario de Barra: **Descargar respaldo (.xlsx)**.
El Excel incluye los códigos de barras, ajustes de inventario, botellas con código y su historial, además de las ubicaciones y los traspasos (las ubicaciones van por nombre). Restaurar un respaldo **reemplaza todo** lo que hay en la base, salvo las botellas con código y su historial, que nunca se borran (solo se agregan las que falten). Un respaldo anterior al inventario no toca los códigos ni ajustes actuales.

**Requiere internet**: las librerías se descargan al abrir; sin conexión la página avisa que no pudo abrir.

## Publicar en Netlify (cuando quieras)

Es un sitio estático, no necesita compilar:

1. Entra a <https://app.netlify.com/drop>.
2. Arrastra la carpeta `control-precios` completa.
3. Netlify te da una dirección tipo `https://nombre.netlify.app`. Ábrela en la computadora o el celular
   (en el celular puedes "Agregar a pantalla de inicio").

`netlify.toml` ya trae la configuración (la carpeta `tests` no se publica).

## Probar en esta computadora

- Pruebas (cálculo, códigos de barras, bitácora, salida, respaldo, pegado de listas y traspasos):
  `node --test tests/barras.test.mjs tests/calc.test.mjs tests/bitacora.test.mjs tests/salida.test.mjs tests/respaldo-botellas.test.mjs tests/pegado.test.mjs tests/ubicaciones.test.mjs tests/respaldo-traspasos.test.mjs`
- Lector de PDF e importador: necesitan `pdfjs-dist@4.10.38` y `xlsx`; ver el encabezado de cada archivo en `tests/`.

## Archivos

| Archivo | Qué hace |
|---|---|
| `js/calc.js` | Todas las fórmulas del Excel (tablero, PEPS, precios de venta, compras del día, resultados, cotización) |
| `js/captura.js` | Estados de la captura (OK, DUDOSO, SKU NUEVO, YA CARGADO, DUPLICADO…) y armado de la carga |
| `js/pdf-proveedor.js` | Lector del PDF del proveedor |
| `js/respaldo.js` | Importar Excel v9, respaldo y restauración |
| `js/reportes.js` | PDF de reportes y de cotización |
| `js/datos.js`, `js/config.js` | Conexión a Supabase |
| `js/barras.js` | Códigos de barras (EAN-13 y Code 128) y el código único de 16 dígitos |
| `js/bitacora.js` | Historial por botella (nombres de movimientos, anotaciones del conteo) |
| `js/salida.js` | Arma la salida de Surtir (botellas con código y etiquetas nuevas) |
| `js/pegado.js` | Interpreta una lista pegada (cantidad, precio, producto) y la empata con el catálogo |
| `js/ubicaciones.js` | Existencia por ubicación, valor de un traspaso y armado de la carga |
| `js/mermas.js` | Suma la merma de los pesajes por periodo, producto y barra |
| `js/wansoft.js` | Lee el Excel de Wansoft, clasifica los items, aplica recetas y reparte los shots entre las botellas en barra |
| `js/vistas/*.js` | Pantallas |
