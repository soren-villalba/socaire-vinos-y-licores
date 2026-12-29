# Ficha técnica · Control de precios (Grupo 10 Roduc)

Documento de referencia del producto. Fecha de corte: 10/11/2026 (inventario y código único por botella agregados ese día).
Datos tomados del código en `control-precios/` y de la base Supabase propia de Socaire (ref `pggmxujnqazylkmankar`; tablas `cp_`).

---

## 1. Identificación

| Campo | Valor |
|---|---|
| Nombre | Control de precios · Vinos y licores |
| Marca / empresa | Grupo 10 Roduc (subtítulo "Vinos y licores") |
| Tipo | Aplicación web (sitio estático, sin compilación), instalable como PWA en celular |
| Origen | Reemplaza el libro de Excel `Control_Precios_Vinos_Licores_v9` (fórmulas replicadas en `js/calc.js`) |
| Usuarios | Un solo dueño (acceso restringido por base de datos) |
| Idioma / moneda | Español de México (es-MX), pesos mexicanos (MXN) |
| Estado | Funcional en local con datos de prueba; **aún sin publicar en Netlify** |
| Tamaño del código | ~5,450 líneas (JS ≈ 4,520 · CSS ≈ 490 · pruebas ≈ 440) |

## 2. Propósito

Decidir cada día **qué comprar, a qué precio vender y cuánto ganó el negocio**, a partir de la lista de precios del proveedor (PDF Wine Club "Pedido").

Problemas que resuelve:
1. Captura diaria de precios del proveedor sin teclear (lee el PDF).
2. Señal de compra por tendencia (precio de hoy contra el promedio de N días).
3. Verifica que el precio de venta siga cubriendo el costo de hoy más el margen.
4. Pedido al proveedor con cantidades sugeridas por stock mínimo y máximo.
5. Ventas y compras con costo **PEPS** (primeras entradas, primeras salidas), existencias y utilidad.
6. Cotizaciones con folio, descuento, IVA y PDF.
7. Respaldo completo y restauración en Excel.
8. Inventario con pistola de códigos de barras y **código único por botella** con su historial (a quién se vendió, cuándo y en cuánto; merma, muestra, conteos).

## 3. Alcance funcional (módulos)

Menú de 11 entradas, agrupado en cuatro bloques. Ruta = hash `#/ruta`.

| Bloque | Pantalla | Ruta | Qué hace |
|---|---|---|---|
| Día | **Hoy** | `inicio` | Resumen, botón de subir PDF, tarjetas de pendientes (se ocultan en cero), accesos a Registrar venta y Nueva cotización |
| Día | **Captura del día** | `captura` | Sube el PDF del proveedor, revisa el estado de cada renglón y carga los precios al historial (con Deshacer) |
| Día | **Decisiones del día** | `decisiones/comprar`, `precios`, `reponer`, `todos` | Pestañas Comprar, Revisar precio, Reponer y Todos; arma y registra el pedido |
| Registros | **Ventas** | `ventas` | Ventas con varios renglones, costo PEPS y utilidad |
| Registros | **Cotizaciones** | `cotizaciones` | Folio automático, descuento por renglón, IVA opcional, PDF, "Convertir en venta" |
| Registros | **Compras** | `compras` | Compras y pedidos; estatus Por surtir / Recibido; "Recibir todo" por folio |
| Almacén | **Inventario** | `inv-existencias`, `inv-escanear`, `inv-recibir`, `inv-surtir`, `inv-traspasos`, `inv-conteo`, `inv-codigos`, `inv-etiquetas`, `inv-movimientos` | Existencias (por ubicación si hay varias), escaneo con ficha de botella (historial, deshacer venta, merma, muestra), recibir contra pedidos, surtir (etiquetar al vender), **traspasos entre ubicaciones**, conteo físico, códigos por producto, etiquetas por botella, movimientos |
| Más | **Análisis** | `resultados`, `por-producto`, `grafica` | Utilidad y márgenes, detalle por producto, gráfica de precio de 30 registros |
| Más | **Productos** | `catalogo`, `lista` | Catálogo (altas y ediciones) y lista de precios del cliente |
| Más | **Configuración** | `config` | IVA, margen, tolerancia, umbrales, IEPS, categorías, cotización |
| Más | **Datos y respaldo** | `datos` | Descargar respaldo .xlsx, importar Excel v9 o restaurar |

Pantallas "tabla completa" fuera del menú (se abren desde Decisiones): Tablero (`tablero`), Compras del día (`compras-dia`), Precios de venta (`precios`).

Funciones transversales:
- **Pegar lista** (17/11/2026): ventana que interpreta texto pegado de WhatsApp, correo, Excel o PDF (cantidad, precio y producto, con empate flexible contra el catálogo) y lo revisa el usuario antes de usarlo. Disponible en Ventas, Cotizaciones, Compras, Conteo físico, Surtir y Traspasos (`js/pegado.js`, `js/vistas/pegar.js`).
- **Buscador global** (tecla `/`) que abre la ficha del producto con acciones Vender y Cotizar.
- **Ficha de producto**: costo, venta e inventario en un panel; enlace "Ver historial de precios por fecha".
- **Selector de producto** con lista propia (por nombre o SKU, sin acentos, teclado y ratón).
- **Glosario plegable** en Decisiones, Análisis y Ventas.
- **Tema claro/oscuro** por equipo (se guarda en `localStorage` como `cp_tema`; sin elegir, sigue al sistema).
- **Reportes PDF**: Tablero, Compras del día, Precios de venta, Resultados, Por producto, Pedido y Cotización.
- **Barra móvil**: Hoy, Decisiones, Ventas, Cotizaciones y Más.

## 4. Arquitectura y tecnología

```
Navegador (SPA estática)  ──HTTPS──▶  Supabase (Postgres + Auth + RLS)
   Preact + htm (CDN)                    proyecto Socaire (propio)
   ES modules, sin build                 tablas cp_*, funciones RPC cp_*
```

| Capa | Tecnología | Versión fija |
|---|---|---|
| UI | Preact + htm (estándar, sin JSX ni build) | htm@3.1.1 |
| Datos | `@supabase/supabase-js` | 2.45.4 |
| Lectura de PDF | pdf.js (`pdfjs-dist`) | 4.10.38 |
| Excel | SheetJS (`xlsx`) | 0.20.3 |
| PDF de salida | jsPDF + jsPDF-AutoTable | 2.5.2 / 3.8.4 |
| Gráficas | Chart.js | 4.4.6 |
| Fuentes | Montserrat (títulos) + Inter (texto), Google Fonts | |
| Hosting previsto | Netlify (sitio estático), publicar la carpeta tal cual | |

Notas de diseño:
- **Sin build ni `package.json`**: se publica arrastrando la carpeta. Librerías pesadas (PDF, Excel, gráficas) se cargan **bajo demanda** (`datos.js`).
- Cálculo **100 % en el cliente**: `calcularTodo(db, periodo)` recibe todas las tablas y devuelve tablero, precios de venta, compras del día, resultados, etc. Se recalcula con `useMemo` cuando cambian los datos.
- Carga de datos: `cargar()` lee cada tabla completa de 1,000 en 1,000 filas y normaliza los números (Supabase los devuelve como texto).
- Estado de navegación: hash de la URL; atajos entre pantallas con `hacer(tipo, datos)`.
- Preferencias locales: `cp_tema`, `cp_periodo` (periodo de Análisis), `cp_grafica_sku`.

### Dependencia de CDN
Todo el código de terceros viene de `cdn.jsdelivr.net` y `cdn.sheetjs.com`; sin internet no abre. Es una decisión consciente por simplicidad (ver §13).

## 5. Estructura de archivos

```
control-precios/
├─ index.html              Entrada; aplica el tema antes de pintar
├─ manifest.webmanifest    PWA (nombre, colores #662d91 / #f6f5f8, ícono)
├─ netlify.toml            Publica "."; bloquea /tests; cabeceras de seguridad
├─ LEEME.md                Guía de uso y publicación
├─ FICHA-TECNICA.md        Este documento
├─ css/app.css             Estilos con variables CSS (claro/oscuro), ≈490 líneas
├─ img/                    logo.svg, icono.svg
├─ js/
│  ├─ app.js               Login, carga de datos, menú, rutas
│  ├─ ui.js                Componentes: Tabla, Modal, Campo, NumInput, SelProducto, Badge,
│  │                       Glosario, Pestanas, Toasts, confirmar(), iconos, formatos (fmt)
│  ├─ calc.js              Todas las fórmulas (equivalentes al Excel v9)
│  ├─ captura.js           Estados del renglón al cargar el día
│  ├─ pdf-proveedor.js     Lector del PDF Wine Club (folio, fecha, renglones, subtotal)
│  ├─ respaldo.js          Importar Excel v9, armar y leer respaldo
│  ├─ reportes.js          PDFs (reportes, pedido y cotización), con el logo de Grupo 10 Roduc
│  ├─ logo-pdf.js          Logo en PNG (base64) para los PDF; jsPDF no dibuja el SVG con su tipografía
│  ├─ datos.js             Cliente Supabase, lectura, insertar/actualizar/borrar, errores en español
│  ├─ config.js            URL, llave publicable y CDN
│  ├─ barras.js            Códigos de barras en SVG: EAN-13 y Code 128-C; código único de 16 dígitos
│  ├─ bitacora.js          Nombres y armado de movimientos de la bitácora por botella
│  ├─ salida.js            Armado de una salida (Surtir) para cp_registrar_salida
│  ├─ pegado.js            Intérprete de listas pegadas y empate con el catálogo
│  ├─ ubicaciones.js       Existencia por ubicación, valor de traspasos, carga para cp_crear_traspaso
│  └─ vistas/              consulta, captura, decisiones, buscador, registros,
│                          cotizaciones, analisis, ajustes, inventario, inventario-flujo,
│                          inventario-etiquetas, pegar (ventana Pegar lista), traspasos
└─ tests/                  calc, barras, bitacora, salida, respaldo-botellas, pegado, ubicaciones,
                           respaldo-traspasos (+ pdf, importar)
```

## 6. Modelo de datos (Supabase, tablas `cp_`)

Regla: **nunca tocar tablas sin prefijo `cp_`** (pertenecen a la app de pedidos de clientes que comparte proyecto).

| Tabla | Contenido y columnas principales |
|---|---|
| `cp_productos` | Catálogo. PK `sku`. `producto`, `categoria`, `marca`, `presentacion_ml`, `grado_alc`, `precio_ref_con_iva`, `fecha_ref`, `stock_min`, `stock_max`, `codigo_proveedor`, `palabra_distintiva`, `notas`, `orden` |
| `cp_historial` | Un precio de lista del proveedor por SKU y fecha: `fecha`, `sku`, `precio`, `carga_id` |
| `cp_cargas` | Cada carga del PDF: `fecha`, `folio`, `archivo`, `subtotal_pdf`, `n_precios`, `n_compras`, `estatus_compras` |
| `cp_compras` | `fecha`, `sku`, `cantidad`, `precio_lista`, `proveedor_factura` (folio del pedido), `estatus` (Recibido / Por surtir), `carga_id` |
| `cp_ventas` | `fecha`, `sku`, `cantidad`, `precio_unit`, `cliente_folio` |
| `cp_lista_precios` | Lista de precios del cliente: `grupo`, `descripcion`, `tipo`, `precio_sin_iva`, `precio_con_iva`, `sku`, `enlace` |
| `cp_cotizaciones` | `folio`, `fecha`, `cliente`, `contacto`, `entrega`, `forma_pago`, `vigencia_dias`, `sumar_iva`, `iva_tasa`, `notas` |
| `cp_cotizacion_items` | `cotizacion_id`, `orden`, `sku`, `producto`, `marca`, `cantidad`, `precio_unit`, `descuento`, `precio_manual` |
| `cp_config` | Una sola fila (`id=1`); parámetros del cálculo, datos de empresa y de cotización |
| `cp_ieps_tramos` | `grado_desde`, `tasa`, `rango` |
| `cp_categorias` | `nombre`, `orden` (15: Vino tinto, blanco, rosado, Espumoso, Tequila, Mezcal, Whisky, Ron, Vodka, Ginebra, Licor, Aperitivo, Brandy / Cognac, Cerveza, Otro) |
| `cp_palabras_categoria` | Palabras clave para sugerir categoría de un SKU nuevo |
| `cp_duenos` | `user_id`: quién puede ver y editar todo |
| `cp_accesos` | Gente de sucursal: `ubicacion_id`, `correo`, `rol` (admin / operador), `activo`. Solo se usa con las funciones `cp_usr_*` y `cp_suc_*` |
| `cp_capturas` | Pesos y conteos del operador por revisar: `ubicacion_id`, `tipo` (peso / conteo), `clave` (botella o SKU), `valor`, `correo` |
| `cp_personas` | `correo`, `nombre` para la pantalla Usuarios |
| `cp_codigos` | Códigos de barras de fábrica ligados a un producto: `sku`, `codigo`, `tipo` (botella / caja), `unidades` |
| `cp_ajustes` | Ajustes de existencia: `fecha`, `sku`, `cantidad` (con signo), `tipo` (conteo / merma / muestra / correccion), `motivo`, `lote` (en merma o muestra de una botella, su código) |
| `cp_unidades` | Una fila por botella con código único: `serie` (16 dígitos; las viejas de 13 siguen válidas), `sku`, `estado` (en_almacen / vendida / merma / muestra), `fecha_alta`, `folio_compra`, `impresa`, y si se vendió `fecha_venta`, `cliente_folio`, `precio_venta`, `venta_id` |
| `cp_unidad_movs` | Bitácora por botella, **solo se agrega** (no se edita ni se borra): `unidad_id`, `serie`, `tipo` (alta, impresion, venta, venta_deshecha, merma, muestra, conteo, no_encontrada; reservados: traspasos, apertura, lectura_peso), `fecha`, `creado`, `usuario`, `desde`, `hacia`, `documento`, `venta_id`, `cliente`, `precio`, `peso_g`, `evidencia_url`, `nota` |

| `cp_ubicaciones` | Sucursales / almacenes: `nombre` (único), `principal` (solo una), `activa`, `orden`. Sin ubicación en un registro = la principal |
| `cp_traspasos` | Documento de traspaso: `folio` (TRP-0001), `fecha`, `origen_id`, `destino_id`, `estatus` (En tránsito / Recibido / Cancelado), `nota`, `fecha_recibido`, `nota_recibo`, `usuario` |
| `cp_traspaso_items` | Renglones: `sku`, `cantidad` enviada, `cantidad_recibida`, `costo_unit` y `precio_unit` (congelados al crear) |

| `cp_traspaso_unidades` | Botellas con código que viajan en un traspaso: `traspaso_id`, `item_id`, `unidad_id`, `recibida` (null mientras viaja; true llegó; false no llegó) |

`cp_compras`, `cp_ventas`, `cp_ajustes` y `cp_unidades` tienen además `ubicacion_id` (opcional; null = principal). `cp_unidades.estado` ahora incluye `en_transito` (va en un traspaso) y `extraviada` (no llegó); la bitácora suma los tipos `traspaso_faltante`, `traspaso_cancelado` y `baja_deshecha` (con `traspaso_enviado` y `traspaso_recibido`, que estaban reservados).

`cp_config` además guarda `cod_cuenta` (4 dígitos) y `cod_sitio` (2 dígitos) del código único.

Funciones (RPC): `cp_es_dueno()`, `cp_cargar_dia(...)`, `cp_reemplazar_todo(...)` (restaurar respaldo), `cp_siguiente_folio()` (folio de cotización), `cp_crear_unidades(...)` (códigos para botellas en almacén), `cp_codigo_unico(n)` (arma el código de 16 dígitos), `cp_registrar_salida(p)` (Surtir: venta + botellas + etiquetas en una operación), `cp_deshacer_venta_botella(id, motivo)`, `cp_baja_botella(id, merma|muestra, motivo)`. Traspasos (17/11/2026): `cp_crear_traspaso(p)` (con opción `recibir_ya`; cada renglón puede llevar `unidades`: ids de botellas con código, que pasan a `en_transito`), `cp_recibir_traspaso(id, recibidas, nota, unidades_recibidas)` (anota un ajuste de faltante en el destino si llegó menos; las botellas con código que no se escanearon pasan a `extraviada`), `cp_cancelar_traspaso(id, motivo)` y `cp_regresar_botella(id, motivo)` (deshace merma, muestra o extravío con ajuste de +1); `cp_crear_unidades` acepta `p_ubicacion`; `cp_registrar_salida` y el borrado/deshacer de ventas respetan la ubicación de la botella; `cp_ub_nombre(id)` (interna); `cp_registrar_salida` acepta `ubicacion_id` y `cp_reemplazar_todo` conserva ubicaciones (nunca se borran, por nombre) y traspasos. Disparadores: `cp_unidades_bitacora` (anota sola cada cambio de una botella), `cp_unidad_movs_inmutable` (impide editar o borrar la bitácora), `cp_ventas_botellas` (borrar una venta regresa sus botellas; no deja bajar la cantidad bajo las botellas ligadas). Migraciones de inventario guardadas en `migraciones/` (fuera de la carpeta publicada).

Desde el 17/11/2026 la base tiene además 1 ubicación ("Almacén principal"), 0 traspasos. Estado de lo demás al 10/11/2026: 52 productos, 52 precios de historial, 52 compras, 0 ventas, 693 renglones en lista de precios, 1 código de fábrica, 0 ajustes, **1 botella de prueba** (`0001010000000046`, en almacén, con su anotación de alta), 1 dueño registrado; 3 tramos de IEPS.

### Parámetros de configuración (valores actuales)

| Parámetro | Valor | Efecto |
|---|---|---|
| IVA | 16 % | Tasa |
| ¿Sumar IVA al costo? | No | Si Sí, el IVA entra antes del margen |
| ¿Sumar IEPS al precio de lista? | No | Si Sí, aplica el % por grado de alcohol |
| Margen sobre costo | 10 % | Precio calculado = costo × (1 + margen) |
| Tolerancia | 0.5 % | Cuánto puede quedar el precio por debajo antes de "No cubre costo" |
| Alerta de salto | 20 % | Un precio que cambia más se marca DUDOSO al capturar |
| Días del promedio | 30 | Ventana para el promedio |
| Registros mínimos | 5 | Menos que eso → POCOS DATOS |
| Umbral COMPRAR / CARO | 3 % / 3 % | Bajo / sobre el promedio |
| Captura: precio = importe ÷ unidades | Sí | Usa el importe del renglón |
| Captura: incluir dudosos | Sí | Los DUDOSO se cargan |
| Cotización | folio `COT-` + 3 dígitos, vigencia 3 días, sin IVA por defecto | |

IEPS por grado: hasta 14°GL = 26.5 %; más de 14 hasta 20°GL = 30 %; más de 20°GL = 53 %.

## 7. Reglas de negocio y fórmulas

Todas en `js/calc.js`; se mantienen iguales al Excel v9 con **una desviación aprobada** (ver 7.4).

### 7.1 Costo e impuestos
```
factor = (1 + IEPS_aplicado × IEPS%) × (1 + IVA_aplicado)
costo con impuestos = precio de lista × factor
```
`IEPS%` se busca por `grado_alc` (tramo más alto cuyo `grado_desde` ≤ grado). `IVA_aplicado` e `IEPS_aplicado` dependen de los interruptores de Configuración.

### 7.2 Señal de compra (Tablero)
- `hoy` = precio de la última fecha del SKU; `anterior` = de la fecha previa.
- `promedio` = promedio de los registros de los últimos `días_promedio`.
- `vs promedio = hoy / promedio − 1`.
- Señal: **POCOS DATOS** (menos registros que el mínimo) → **COMPRAR** (≤ −umbral) → **CARO - ESPERAR** (≥ +umbral) → **NORMAL**. Sin historial: **SIN DATOS**.
- `Compra si baja de = promedio × (1 − umbral_comprar) × factor`.

### 7.3 Compras y ventas con PEPS
- Existencia = compras Recibidas − ventas. Las "Por surtir" cuentan aparte como **en camino**.
- Cada venta consume primero las compras más antiguas recibidas hasta su fecha; si no alcanza, queda **sin costo** ("falta registrar compra").
- Utilidad = ingreso − costo PEPS. **Margen sobre costo** = utilidad / costo. **Margen sobre venta** = utilidad / ingreso.

### 7.4 Precio de venta ("¿sigo siendo competitivo?")
```
precio calculado = costo con impuestos × (1 + margen)
precio actual (base) = última venta | referencia del catálogo | costo anterior + margen
```
Estatus (internos → etiqueta en pantalla):
- `NEGADO` → **No cubre costo**: calculado > base × (1 + tolerancia).
- `AJUSTADO` → **Ajuste leve**: calculado > base, dentro de la tolerancia.
- `VENDER`: calculado ≤ base. `SIN DATOS`: falta costo o base.

**Desviación aprobada del Excel:** si `precio_ref_con_iva` tiene `fecha_ref` posterior a la última venta, la referencia manda sobre esa venta (lo usa el botón "Usar precio sugerido", que redondea al peso hacia arriba y también actualiza `cp_lista_precios`).

### 7.5 Compras del día (prioridades)
| Nivel | Prioridad | Condición |
|---|---|---|
| 1 | COMPRAR YA | Señal COMPRAR y existencia + camino < máximo |
| 2 | REVISAR PRECIO DE VENTA | Igual, pero el precio de venta no cubre costo |
| 3 | REPONER (bajo mínimo) | Existencia + camino < stock mínimo, precio no caro |
| 4 | REPONER MÍNIMO (precio caro) | Igual, pero señal CARO - ESPERAR |

Cantidad sugerida: niveles 1-2 → máximo − existencia con camino; nivel 3 → máximo (o mínimo si no hay máximo); nivel 4 → solo hasta el mínimo. Inversión = cantidad × costo con impuestos.

### 7.6 Captura del día (estado de cada renglón del PDF)
`OK`, `DUDOSO` (salto > alerta), `SKU NUEVO`, `YA CARGADO` (el SKU ya tiene precio ese día), `DUPLICADO`, `IGNORAR`, `PRECIO INVÁLIDO`, `FALTA FECHA`. Solo OK (y DUDOSO si se permite) se cargan. **La captura solo carga precios**: no registra compras. Las compras nacen únicamente al **Generar pedido** en Decisiones (folio `PED-AAAAMMDD`, con `-2`, `-3`… si hay varios el mismo día) y se marcan **Recibido** en Compras.

### 7.7 Resultados (periodo Desde–Hasta)
Ingresos, costo de ventas (PEPS), utilidad bruta, gastos operativos (capturados a mano), utilidad operativa, márgenes, punto de equilibrio, rotación, días de inventario, valor del inventario (PEPS), compras del periodo, utilidad por botella, productos bajo el margen objetivo, desglose por mes (12 meses), categoría y top 10 / peores 5 productos.

### 7.8 Cotización
Importe = cantidad × precio × (1 − descuento). Con "Sumar IVA" activado se agrega la tasa al total. "Convertir en venta" aplica precio × (1 − desc) × IVA si `sumar_iva`. Advierte cuando el margen queda bajo el objetivo o la cantidad excede la existencia (configurable).

### 7.9 Inventario y código único por botella
- Existencia = compras recibidas − ventas ± ajustes (en botellas).
- **Código único**: 16 dígitos solo numéricos en Code 128 (subset C) = cuenta (4) + sitio (2) + consecutivo (9) + verificador GS1 módulo 10 (pesos 3, 1 de derecha a izquierda). Ej. `0001 01 000000005 3`. El código solo apunta a la base: la verdad está en `cp_unidades` y su bitácora. Los códigos viejos EAN-13 con prefijo 29 se siguen leyendo.
- **Etiquetar al vender** (Surtir, casilla encendida por defecto): una botella con código se vende con ese código; una sin código (EAN de fábrica, caja o cantidad tecleada) recibe uno nuevo ya vendido y se imprime su etiqueta. Todo en una operación (`cp_registrar_salida`): si algo falla, no se guarda nada. Recibir puede crear códigos por adelantado (opcional, apagado).
- **Bitácora**: la base anota sola alta, impresión, venta, venta deshecha, merma y muestra, en la misma operación que el cambio; Conteo físico anota vistas y no encontradas. Nadie puede editar ni borrar una anotación, ni borrar una botella que ya tiene historial.
- **Deshacer venta de una botella**: regresa al almacén y su venta baja en 1 (si era la única, se borra). **Merma / muestra**: la botella cambia de estado y se registra un ajuste de −1 con su código en `lote`.
- **Restaurar respaldo**: conserva el número de cada venta; las botellas y su bitácora nunca se borran (solo se agregan las que falten); los contadores de ventas y de códigos nunca retroceden; si el respaldo no trae hojas de códigos o ajustes, se conservan los actuales.

### 7.10 Ubicaciones y traspasos
- Existencia de una ubicación = compras recibidas − ventas ± ajustes de esa ubicación − enviado en traspasos no cancelados + recibido en traspasos recibidos. La existencia total de la empresa (§7.9) **no cambia** con un traspaso.
- **En tránsito** = ya salió del origen y aún no entra al destino: no está en ninguna ubicación pero sí en el total de la empresa (`calc.porUbicacion.transito`).
- **Recibir**: `cantidad_recibida` ≤ `cantidad` enviada. Si es menor, la base anota un ajuste `correccion` de −(diferencia) en el destino con el folio en `lote` y motivo "Faltante en traspaso …": el destino queda con lo recibido y el total baja por lo perdido. (Ojo: deshacer ese ajuste en Movimientos desajusta la cuenta.)
- **Valor**: costo con impuestos y precio de venta de hoy, congelados por renglón al crear; se muestra el valor a costo, a precio de venta y el costo de lo faltante.
- **Botellas con código**: una botella solo se puede enviar si está `en_almacen` en el origen (sin ubicación = principal); mientras viaja es `en_transito` y no se puede surtir ni contar. Al recibir, las escaneadas quedan `en_almacen` en el destino y las demás `extraviada` en el destino. Cancelar las regresa al origen. Surtir exige que la botella esté en la ubicación de la salida. Un renglón puede mezclar botellas con y sin código: la cantidad recibida de un renglón = las escaneadas + las sin código que llegaron (nunca menos que las escaneadas ni más que enviadas − las con código no escaneadas).
- Con una sola ubicación la interfaz no muestra nada de esto. Con varias, Recibir/Surtir/Ventas/Compras/Movimientos/Conteo piden la ubicación y Existencias muestra una columna por ubicación. Decisiones, Catálogo, mínimos y máximos siguen sobre el total.
- **Pegar lista** (`pegado.js`): quita viñetas y numeración; toma la cantidad de "3x", "x3", "3 pzas", "cant: 3", un número al inicio o al final (si es ambiguo, gana la lectura que mejor empata con el catálogo: "Glenfiddich 12" sigue siendo el producto, "Aperol 9" es 9 botellas); el precio de `$950` o `@950`; "3 litros" = 3000 ml. El empate usa palabras del nombre, marca y palabra distintiva; un número que el producto no tiene (Glenfiddich 18) lo descarta. Confianza: seguro / probable / dudoso / sin producto; saludos y encabezados se ignoran.

## 8. Seguridad

- **Autenticación**: Supabase Auth, correo y contraseña. No hay registro público.
- **Autorización**: RLS activo en todas las tablas `cp_` (16, con ubicaciones y traspasos desde el 17/11/2026). Cada tabla tiene una política `*_dueno` (ALL) que exige estar en `cp_duenos`; `cp_duenos` solo permite SELECT del propio registro. Un usuario que entre sin estar en `cp_duenos` ve la pantalla "Sin acceso".
- **Llave pública**: `sb_publishable_…` en `config.js` es publicable por diseño; la protección es la RLS, no la llave. Verificado: sin sesión, un INSERT es rechazado por la política de seguridad por fila.
- **Cabeceras** (`netlify.toml`): `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. `robots: noindex`.
- **Funciones con permisos elevados** (`security definer`): cada una revisa `cp_es_dueno()` al inicio; ninguna se puede llamar sin sesión, y las de disparador no se pueden llamar desde la API.
- **Bitácora por botella inmutable**: RLS solo permite leer y agregar; un disparador bloquea cualquier edición o borrado. Variables de sesión internas `cp.restaurando` (apaga anotaciones automáticas al restaurar) y `cp.motivo` (lleva el motivo a la anotación), válidas solo dentro de la operación.
- **Mensajes**: errores de base traducidos a español sin detalle técnico.
- **Confirmaciones**: solo para borrar/deshacer y el cambio masivo de precios (ventana propia, sin `confirm()` del navegador).

## 9. Flujos clave

1. **Rutina diaria**: Captura del día (subir PDF, revisar estados, Cargar del día) → Decisiones (Comprar / Revisar precio / Reponer, Generar pedido, PDF o texto para WhatsApp) → cuando llega la mercancía, Compras → Recibir todo → Registrar ventas.
2. **Cotizar**: Nueva cotización → elegir productos → descuento → IVA → PDF → opcional Convertir en venta.
3. **Respaldo semanal**: Datos y respaldo → Descargar respaldo (.xlsx). Restaurar **reemplaza todo**, salvo las botellas con código y su historial (solo se agregan).
4. **Primer uso**: crear usuario en Supabase Auth, insertarlo en `cp_duenos`, importar el Excel v9.
5. **Salida con etiquetas**: Inventario → Surtir → escanear → cliente → Registrar salida → imprimir etiquetas nuevas → pegarlas antes de entregar.
6. **Devolución o error**: Inventario → Escanear la botella → Deshacer la venta de esta botella (con motivo).

## 10. Identidad y experiencia de uso

- Marca "Grupo 10 Roduc": morado `#662D91`, logo de dos botellas cruzadas, Montserrat + Inter.
- UI simple, sin emojis, íconos de línea moderados; colores siempre por variables CSS (también en gráficas).
- Convenciones: acciones con `<button class="enlace">`, un solo botón primario por zona, borrar separado y con foco inicial en Cancelar, bordes de campo con contraste ≥ 3:1, textos largos en `Cab ayuda=` o `<Ayuda>`.
- En celular las tablas se vuelven tarjetas; barra de accesos inferior.
- Lenguaje simplificado: "No cubre costo" (en vez de NEGADO), "Ajuste leve", "BARATO, REVISA TU PRECIO"; los valores internos no cambiaron.

## 11. Verificación y calidad

- `node --test tests/barras.test.mjs tests/calc.test.mjs tests/bitacora.test.mjs tests/salida.test.mjs tests/respaldo-botellas.test.mjs`: 23 pruebas (cálculo; EAN-13 y Code 128 con decodificador independiente; código de 16 dígitos igual al de la base; bitácora del conteo; armado de la salida y aviso de botellas etiquetadas; ida y vuelta del respaldo con botellas). Resultado al 10/11/2026: 23 de 23. Desde el 17/11/2026 se suman `tests/pegado.test.mjs` (intérprete de listas pegadas), `tests/ubicaciones.test.mjs` (existencia por ubicación, tránsito, faltantes, valor) y `tests/respaldo-traspasos.test.mjs` (ida y vuelta con ubicaciones y traspasos): 60 de 60 en total. Al 21/11/2026 las 8 pruebas sin argumentos suman 67 de 67. Las funciones de base de traspasos (crear, recibir con faltante, cancelar, `recibir_ya`, rechazo de origen = destino y de recibir de más, restaurar un respaldo nuevo y uno viejo) se probaron el 17/11/2026 como dueño dentro de una transacción revertida; el contador `cp_traspasos_seq` no se revierte y se regresó a mano.
- Funciones de base del inventario probadas el 10/11/2026 como dueño dentro de transacciones revertidas (venta, deshacer, merma, borrar venta, restaurar). **Ojo**: los contadores (`cp_unidades_seq`, `cp_ventas_id_seq`) no se revierten con la transacción; regresarlos a mano tras una prueba.
- `tests/pdf.test.mjs` y `tests/importar.test.mjs`: necesitan `pdfjs-dist@4.10.38` y `xlsx` locales (ver encabezados).
- Prueba de uso con **20 sesiones simuladas** (2 rondas × 10 perfiles de usuario sin contexto) el 08/11/2026. Hallazgos y mejoras en `pruebas/REPORTE-UX-10-testers.md`. En la ronda 2, 2 de 10 lograron su objetivo completo y 7 parcial (la ronda 1: ninguno); varios "parcial" se debieron a que el modo demo no guarda.
- Revisión del 21/11/2026 en modo demo (escritorio y celular): los posibles bugs del reporte UX (menú lateral que no cambiaba de pantalla, buscador sin sugerencias en Registrar venta y Nueva cotización, pestañas de Decisiones que no respondían al primer clic, texto "//Tota" en Ventas, "Registrar venta" de Hoy que no abría el formulario) ya no se reproducen. Detalle en la sección "Estado al 21/11/2026" del reporte.
- Archivos de prueba: `pruebas/Pedido_W-MTY342_PRUEBA_08-11-2026.pdf`, `pruebas/GUIA-prueba.md`, `pruebas/limpiar_datos_de_prueba.sql`.

## 12. Modo demo (solo desarrollo)

`http://localhost:5173/?demo` con servidor local (`.claude/serve.mjs`): entra sin sesión y lee `.claude/__demo.json` (copia de los datos de prueba, **fuera** de la carpeta que se publica; el servidor lo sirve en `/__demo.json`). Solo funciona en `localhost` o `127.0.0.1`. **No guarda nada** (los intentos muestran "Copia de práctica: aquí no se guardan cambios").

## 13. Riesgos, limitaciones y pendientes

| Tema | Detalle | Acción sugerida |
|---|---|---|
| Datos de prueba | Productos, historial y compras de prueba; 1 botella de prueba | Ejecutar `pruebas/limpiar_datos_de_prueba.sql` antes de producción |
| `__demo.json` | ~~Estaba dentro de la carpeta publicable~~ **Resuelto:** movido a `.claude/` | Ninguna |
| `cp_ieps_tramos` | ~~Tramos duplicados (6 filas)~~ **Resuelto:** quedan 3 filas y la base tiene restricción única por `grado_desde` (migración `cp_ieps_tramos_grado_unico`). Un tramo repetido en Configuración ahora da error en vez de duplicarse | Ninguna |
| Dependencia de CDN | Sin internet o si el CDN cae, no abre; sin copia local de librerías | Evaluar empaquetar las librerías al publicar |
| Un solo usuario | RLS pensada para un dueño; sin roles. Solo las botellas con código tienen bitácora | Multi-cuenta y roles: fase B, en una copia del proyecto |
| Solo formato Wine Club | El lector de PDF espera Artículo / Nombre / U.med. / Unidades / Precio / Descto. / Importe | Otro proveedor requiere ajustar `pdf-proveedor.js` |
| Sin escritura simultánea | Dos pestañas pueden pisarse datos (se recarga por grupos tras guardar) | Uso de una sola persona |
| Base compartida | Comparte proyecto con la app de pedidos (límite de 2 proyectos gratuitos) | No alterar tablas sin `cp_` |
| Historial por fecha | Disponible en Análisis > Gráfica (30 últimos registros por producto); no hay exportación por fecha | Mejora futura |
| Inventario y código único | Pantallas probadas en modo `?demo`; funciones de base probadas en transacciones revertidas. **Pistola e impresora probadas por el usuario el 10/11/2026** (guía `pruebas/GUIA-pistola-e-impresora.md`): la pistola manda Enter, lee el Code 128 de 16 dígitos en 50×30 y 40×25 mm, la app reconoce la botella y la etiqueta sale completa | Operar siguiendo `guia-de-uso/GUION-inventario-y-codigos.md` |
| Botella etiquetada leída por su código de fábrica | En Surtir se le crearía una segunda etiqueta (la app no sabe cuál botella es). **Mitigado:** Surtir muestra un aviso si el producto tiene botellas etiquetadas en almacén (`etiquetadasEnAlmacen` en `js/salida.js`); en Conteo no hay aviso | Pegar la etiqueta Socaire encima del código de fábrica; regla de oro en el guion |
| Ventas (registro manual) no marca botellas | Una venta registrada en Ventas no sabe qué botella salió. **Mitigado:** en *+ Registrar venta* el buscador acepta la pistola (código de fábrica o caja → producto; etiqueta Socaire → aviso y botón a Surtir) y avisa si el producto tiene botellas etiquetadas en almacén (`onCodigo` de `SelProducto`) | Vender botellas físicas en Surtir |
| ~~Traspasos y botellas con código~~ | **Resuelto 17/11/2026:** cada botella con código guarda su ubicación (`cp_unidades.ubicacion_id`), viaja en el traspaso (`cp_traspaso_unidades`), la bitácora anota enviado / recibido / faltante / cancelado con ubicaciones y folio, y Conteo y Surtir respetan la ubicación. Falta probarlo con sesión real, pistola e impresora | Seguir la sección 7 de `pruebas/GUIA-pistola-e-impresora.md` |
| Deshacer el ajuste de un faltante | Borrar en Movimientos el ajuste "Faltante en traspaso …" desajusta el total contra el traspaso | No borrarlo; para una botella con código que aparece, usar "Regresar al almacén" |
| Botella extraviada que nunca aparece | Queda como `extraviada` (no cuenta en ninguna ubicación) | Sin acción; su historial muestra el traspaso |
| Corregir la ubicación de una botella | No hay pantalla para mover una botella sin traspaso (p. ej. se registró mal al recibir) | Hacer un traspaso entre las dos ubicaciones |
| Recibir todo / Recibir de Compras | Los botones "Recibir" de la pantalla Compras dejan la mercancía en la ubicación principal; para elegir otra, usa Inventario → Recibir | Aceptado |
| ~~Deshacer merma o muestra~~ | **Resuelto 17/11/2026:** botón "Regresar al almacén" en la ficha (`cp_regresar_botella`: la botella vuelve al almacén y se anota un ajuste de +1; también deshace un extravío) | Ninguna |
| ~~Botella etiquetada leída por su código de fábrica~~ | **Mitigado en los 3 lugares:** Surtir, Conteo físico y Traspasos preguntan si la botella trae etiqueta cuando hay botellas etiquetadas de ese producto en esa ubicación; si sí, quitan la lectura | Regla de oro del guion: escanear siempre la etiqueta |
| Letrero "Inventario en versión de demostración" | Quitado el 17/11/2026 (pistola e impresora ya probadas) | Ninguna |
| Botella de prueba | `0001010000000046` tiene historial y la base no deja borrarlo | Sección opcional de `pruebas/limpiar_datos_de_prueba.sql` |
| Despliegue | Netlify pendiente | Arrastrar la carpeta en app.netlify.com/drop tras limpiar los datos de prueba |

## 14. Glosario operativo

| Término | Significado |
|---|---|
| SKU | Clave del producto del proveedor |
| Precio de lista | Precio del proveedor, sin impuestos |
| Costo con impuestos | Precio de lista × IEPS e IVA si están activados |
| PEPS | Primeras entradas, primeras salidas: se vende primero lo más viejo para calcular el costo |
| IEPS | Impuesto especial sobre bebidas alcohólicas, por grado (°GL) |
| Por surtir / En camino | Pedido registrado y aún no recibido; no cuenta como existencia |
| Existencia | Compras recibidas menos ventas |
| Stock mínimo / máximo | Rango objetivo en botellas; guía la cantidad a pedir |
| vs. promedio | Precio de hoy contra el promedio reciente (− = más barato) |
| Margen sobre costo / sobre venta | Utilidad entre costo / entre precio de venta |
| Tolerancia | Margen de error aceptado antes de marcar "No cubre costo" |
| Folio | Número del pedido (PED-AAAAMMDD) o cotización (COT-001) |
