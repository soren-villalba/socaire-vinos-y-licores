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

Supabase, proyecto **socaire-pedidos**. Todas las tablas del control de precios empiezan con `cp_`
y no tocan las de la app de pedidos. Solo el usuario registrado como dueño (tabla `cp_duenos`)
puede ver o cambiar datos.

## Primer uso

1. **Crear tu usuario**: en Supabase → proyecto socaire-pedidos → Authentication → Users → *Add user*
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

## Inventario con pistola (versión de demostración)

Menú **Inventario**: Existencias, Escanear, Recibir, Surtir, Conteo físico, Códigos y Movimientos. Existencia = compras recibidas − ventas ± ajustes. La pistola debe leer códigos 1D (EAN-13 / Code 128). **Aún no se ha probado con la pistola real ni con mercancía real**; la app lo avisa en pantalla. Tablas: `cp_codigos` y `cp_ajustes`.

**Etiquetas (código único por botella):** pestaña Inventario → Etiquetas. Cada botella recibe un código propio de 16 números en Code 128: cuenta (4) + sitio (2) + consecutivo (9) + dígito de control (ej. `0001 01 000000005 3`). La cuenta y el sitio se ponen en Configuración. Lo genera la función `cp_crear_unidades` en la base (tabla `cp_unidades`); los códigos viejos de 13 dígitos (prefijo 29) siguen funcionando. Se crean al recibir mercancía (casilla en Recibir) o con "+ Generar códigos", y se imprimen en rollo (50×30, 40×25, 60×40 mm) o en hoja carta. Escanear, Conteo, Recibir y Surtir reconocen estos códigos como una botella del producto y no cuentan dos veces la misma. **Surtir (etiquetar al vender):** al registrar la salida, cada botella escaneada con código único queda marcada como vendida (cliente, fecha, precio y venta); con la casilla "Etiquetar al vender" (encendida por defecto), cada botella que sale sin código recibe uno nuevo ya vendido y se abre la impresión de sus etiquetas. Todo se guarda en una sola operación (función `cp_registrar_salida`): si algo falla, no se guarda nada. En Recibir, crear códigos es opcional y viene apagado. **Escanear:** muestra la ficha de esa botella (cuándo llegó, de qué pedido y, si se vendió, a quién, cuándo y en cuánto). **Conteo:** lista las botellas con código que no escaneaste y avisa de las que figuran como vendidas o merma. **Bitácora por botella** (tabla `cp_unidad_movs`): cada movimiento de una botella con código (alta, etiqueta impresa, venta, venta deshecha, merma, muestra, visto o no encontrado en conteo) queda anotado con fecha, hora, usuario, sitio y documento; la base lo anota sola en la misma operación y nadie puede editarlo ni borrarlo. La ficha de la botella (al escanearla) muestra su historial completo. **Pendiente:** que el respaldo .xlsx y `cp_reemplazar_todo` incluyan `cp_unidades`; deshacer una venta de botella; probar con sesión real, impresora y pistola.

## Respaldo

Datos y respaldo → **Descargar respaldo (.xlsx)**. Se recomienda una vez por semana.
El respaldo incluye los códigos de barras y ajustes de inventario. Restaurar un respaldo **reemplaza todo** lo que hay en la base (un respaldo anterior al inventario no toca los códigos ni ajustes actuales).

**Requiere internet**: las librerías se descargan al abrir; sin conexión la página avisa que no pudo abrir.

## Publicar en Netlify (cuando quieras)

Es un sitio estático, no necesita compilar:

1. Entra a <https://app.netlify.com/drop>.
2. Arrastra la carpeta `control-precios` completa.
3. Netlify te da una dirección tipo `https://nombre.netlify.app`. Ábrela en la computadora o el celular
   (en el celular puedes "Agregar a pantalla de inicio").

`netlify.toml` ya trae la configuración (la carpeta `tests` no se publica).

## Probar en esta computadora

- Pruebas de cálculo: `node tests/calc.test.mjs`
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
| `js/vistas/*.js` | Pantallas |
