# Ficha técnica · Control de precios (Grupo 10 Roduc)

Documento de referencia del producto. Fecha de corte: 08/11/2026.
Datos tomados del código en `control-precios/` y de la base Supabase `socaire-pedidos` (solo tablas `cp_`).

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
| Tamaño del código | ~4,100 líneas (JS ≈ 3,000 · CSS ≈ 455 · pruebas ≈ 215) |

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

## 3. Alcance funcional (módulos)

Menú de 10 entradas, agrupado en tres bloques. Ruta = hash `#/ruta`.

| Bloque | Pantalla | Ruta | Qué hace |
|---|---|---|---|
| Día | **Hoy** | `inicio` | Resumen, botón de subir PDF, tarjetas de pendientes (se ocultan en cero), accesos a Registrar venta y Nueva cotización |
| Día | **Captura del día** | `captura` | Sube el PDF del proveedor, revisa el estado de cada renglón y carga los precios al historial (con Deshacer) |
| Día | **Decisiones del día** | `decisiones/comprar`, `precios`, `reponer`, `todos` | Pestañas Comprar, Revisar precio, Reponer y Todos; arma y registra el pedido |
| Registros | **Ventas** | `ventas` | Ventas con varios renglones, costo PEPS y utilidad |
| Registros | **Cotizaciones** | `cotizaciones` | Folio automático, descuento por renglón, IVA opcional, PDF, "Convertir en venta" |
| Registros | **Compras** | `compras` | Compras y pedidos; estatus Por surtir / Recibido; "Recibir todo" por folio |
| Más | **Análisis** | `resultados`, `por-producto`, `grafica` | Utilidad y márgenes, detalle por producto, gráfica de precio de 30 registros |
| Más | **Productos** | `catalogo`, `lista` | Catálogo (altas y ediciones) y lista de precios del cliente |
| Más | **Configuración** | `config` | IVA, margen, tolerancia, umbrales, IEPS, categorías, cotización |
| Más | **Datos y respaldo** | `datos` | Descargar respaldo .xlsx, importar Excel v9 o restaurar |

Pantallas "tabla completa" fuera del menú (se abren desde Decisiones): Tablero (`tablero`), Compras del día (`compras-dia`), Precios de venta (`precios`).

Funciones transversales:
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
   Preact + htm (CDN)                    proyecto socaire-pedidos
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
├─ css/app.css             Estilos con variables CSS (claro/oscuro), ≈455 líneas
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
│  └─ vistas/              consulta, captura, decisiones, buscador, registros,
│                          cotizaciones, analisis, ajustes
└─ tests/                  calc.test.mjs, pdf.test.mjs, importar.test.mjs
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

Funciones (RPC): `cp_es_dueno()`, `cp_cargar_dia(...)`, `cp_reemplazar_todo(...)` (restaurar respaldo), `cp_siguiente_folio()` (folio de cotización).

Estado actual de la base: 52 productos, 312 precios de historial (6 cargas), 6 compras, 2 ventas, 1 dueño registrado; 3 tramos de IEPS. Son datos de prueba (cargas con archivo `PRUEBA-historico`).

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

## 8. Seguridad

- **Autenticación**: Supabase Auth, correo y contraseña. No hay registro público.
- **Autorización**: RLS activo en las 13 tablas `cp_`. Cada tabla tiene una política `*_dueno` (ALL) que exige estar en `cp_duenos`; `cp_duenos` solo permite SELECT del propio registro. Un usuario que entre sin estar en `cp_duenos` ve la pantalla "Sin acceso".
- **Llave pública**: `sb_publishable_…` en `config.js` es publicable por diseño; la protección es la RLS, no la llave. Verificado: sin sesión, un INSERT es rechazado por la política de seguridad por fila.
- **Cabeceras** (`netlify.toml`): `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. `robots: noindex`.
- **Mensajes**: errores de base traducidos a español sin detalle técnico.
- **Confirmaciones**: solo para borrar/deshacer y el cambio masivo de precios (ventana propia, sin `confirm()` del navegador).

## 9. Flujos clave

1. **Rutina diaria**: Captura del día (subir PDF, revisar estados, Cargar del día) → Decisiones (Comprar / Revisar precio / Reponer, Generar pedido, PDF o texto para WhatsApp) → cuando llega la mercancía, Compras → Recibir todo → Registrar ventas.
2. **Cotizar**: Nueva cotización → elegir productos → descuento → IVA → PDF → opcional Convertir en venta.
3. **Respaldo semanal**: Datos y respaldo → Descargar respaldo (.xlsx). Restaurar **reemplaza todo**.
4. **Primer uso**: crear usuario en Supabase Auth, insertarlo en `cp_duenos`, importar el Excel v9.

## 10. Identidad y experiencia de uso

- Marca "Grupo 10 Roduc": morado `#662D91`, logo de dos botellas cruzadas, Montserrat + Inter.
- UI simple, sin emojis, íconos de línea moderados; colores siempre por variables CSS (también en gráficas).
- Convenciones: acciones con `<button class="enlace">`, un solo botón primario por zona, borrar separado y con foco inicial en Cancelar, bordes de campo con contraste ≥ 3:1, textos largos en `Cab ayuda=` o `<Ayuda>`.
- En celular las tablas se vuelven tarjetas; barra de accesos inferior.
- Lenguaje simplificado: "No cubre costo" (en vez de NEGADO), "Ajuste leve", "BARATO, REVISA TU PRECIO"; los valores internos no cambiaron.

## 11. Verificación y calidad

- `node tests/calc.test.mjs`: 37 comprobaciones de cálculo (resultado: "Todo bien").
- `tests/pdf.test.mjs` y `tests/importar.test.mjs`: necesitan `pdfjs-dist@4.10.38` y `xlsx` locales (ver encabezados).
- Prueba de uso con **20 sesiones simuladas** (2 rondas × 10 perfiles de usuario sin contexto) el 08/11/2026. Hallazgos y mejoras en `pruebas/REPORTE-UX-10-testers.md`. En la ronda 2, 2 de 10 lograron su objetivo completo y 7 parcial (la ronda 1: ninguno); varios "parcial" se debieron a que el modo demo no guarda.
- Archivos de prueba: `pruebas/Pedido_W-MTY342_PRUEBA_08-11-2026.pdf`, `pruebas/GUIA-prueba.md`, `pruebas/limpiar_datos_de_prueba.sql`.

## 12. Modo demo (solo desarrollo)

`http://localhost:5173/?demo` con servidor local (`.claude/serve.mjs`): entra sin sesión y lee `.claude/__demo.json` (copia de los datos de prueba, **fuera** de la carpeta que se publica; el servidor lo sirve en `/__demo.json`). Solo funciona en `localhost` o `127.0.0.1`. **No guarda nada** (los intentos muestran "Copia de práctica: aquí no se guardan cambios").

## 13. Riesgos, limitaciones y pendientes

| Tema | Detalle | Acción sugerida |
|---|---|---|
| Datos de prueba | 52 productos con historial `PRUEBA-historico` y 2 ventas, 6 compras de prueba | Ejecutar `pruebas/limpiar_datos_de_prueba.sql` antes de producción |
| `__demo.json` | ~~Estaba dentro de la carpeta publicable~~ **Resuelto:** movido a `.claude/` | Ninguna |
| `cp_ieps_tramos` | ~~Tramos duplicados (6 filas)~~ **Resuelto:** quedan 3 filas y la base tiene restricción única por `grado_desde` (migración `cp_ieps_tramos_grado_unico`). Un tramo repetido en Configuración ahora da error en vez de duplicarse | Ninguna |
| Dependencia de CDN | Sin internet o si el CDN cae, no abre; sin copia local de librerías | Evaluar empaquetar las librerías al publicar |
| Un solo usuario | RLS pensada para un dueño; sin roles ni bitácora de cambios | Aceptable por ahora |
| Solo formato Wine Club | El lector de PDF espera Artículo / Nombre / U.med. / Unidades / Precio / Descto. / Importe | Otro proveedor requiere ajustar `pdf-proveedor.js` |
| Sin escritura simultánea | Dos pestañas pueden pisarse datos (se recarga por grupos tras guardar) | Uso de una sola persona |
| Base compartida | Comparte proyecto con la app de pedidos (límite de 2 proyectos gratuitos) | No alterar tablas sin `cp_` |
| Historial por fecha | Disponible en Análisis > Gráfica (30 últimos registros por producto); no hay exportación por fecha | Mejora futura |
| Inventario | Entregado como **demostración**: `js/vistas/inventario.js` e `inventario-flujo.js` (tablas `cp_codigos`, `cp_ajustes`). Solo probado en modo `?demo`; sin probar con pistola ni base real. El respaldo y `cp_reemplazar_todo` ya lo incluyen (solo reemplazan si el respaldo trae esas hojas) | Probar con pistola antes de operar con él |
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
