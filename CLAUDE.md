# Socaire Vinos y Licores · Control de precios (Grupo 10 Roduc)

Reemplaza el Excel `Control_Precios_Vinos_Licores_v9` (control de precios, compras, ventas e inventario de vinos y licores para distribuidores). Hablar con el usuario en español.

## Estructura
- `control-precios/` — la app: sitio estático sin build (Preact + htm desde CDN, módulos ES). Entrada `index.html`, lógica en `js/`, pantallas en `js/vistas/`, pruebas en `tests/`.
- `control-precios/cocina/` — Inventario de cocina: otra página del mismo sitio (`/cocina/`), con su propio acceso y tablas `coc_`. Usa `js/ui.js`, `css/app.css` y `js/wansoft.js` de Barra.
- `migraciones/` — SQL aplicado a la base real, en orden por fecha. Siempre aditivas.
- `supabase/functions/usuarios/` — función que crea cuentas y contraseñas (ver Usuarios).
- `instalador/` — instalación desde cero en un Supabase vacío: `instalar.sql` (generado con `node instalador/armar.mjs`; migración nueva = agregarla a `ORDEN` y volver a generarlo), `GUIA.md` y `estructura.sql` (solo lee; compara estructuras).
- `guia-de-uso/` — guía para el equipo y guion de inventario/códigos.
- `migracion-supabase/` — guía y scripts para pasar todo lo `cp_` a un proyecto de Supabase propio (`GUIA.md`, `migrar.ps1`/`migrar.sh`, inventario, conteos y huellas, limpieza).
- `pruebas/` — guías de prueba, datos de prueba y `limpiar_datos_de_prueba.sql`.
- `_respaldos/` — copias manuales históricas de la app (anteriores a git). No editar.
- `IDEAS.md` — backlog. `PROMPT-nueva-sesion_codigo-unico-y-multitenant.md` — plan maestro de código único / multi-tenant.
- `.claude/serve.mjs` + `.claude/launch.json` — servidor local (`control-precios`, puerto 5173).

## Datos
Supabase, proyecto propio de Socaire (ref `pggmxujnqazylkmankar`, us-east-1), desde el 22/11/2026. Antes vivía en **socaire-pedidos** (ref `tmbwhtzvexwykoccngwu`), compartido con otra app de pedidos: ahí queda una copia de respaldo de lo `cp_` (no usarla ni escribir en ella; borrarla solo después del 22/12/2026 con `migracion-supabase/02_borrar_objetos_cp.sql`) y **nunca se tocan sus tablas sin prefijo**. Todas las tablas de esta app siguen empezando con `cp_`. Solo usuarios en `cp_duenos` leen las tablas (RLS); la gente de sucursal entra por funciones (ver Usuarios). La llave publicable en `js/config.js` es pública por diseño; no poner nunca llaves `service_role`/secretas en el repo.
Las migraciones SQL se aplican a la base real con el conector/SQL de Supabase; probar funciones en transacciones revertidas (`setval` NO se revierte: regresar `cp_unidades_seq` y `cp_ventas_id_seq` a mano).

## Probar
- Servidor: `node .claude/serve.mjs control-precios 5173` (o preview `control-precios`). Modo demo: `?demo` (no guarda).
- Pruebas: `node control-precios/tests/<archivo>.test.mjs` (barras, bitacora, calc, config-barra, cocina-calc, cocina-carga, cocina-ventas, cocina-importar, mermas, pegado, peso, respaldo-*, salida, ubicaciones, wansoft). `importar` y `pdf` requieren un archivo como argumento (Excel v9 / PDF del proveedor).

## Convenciones de la app
- Fórmulas espejo del Excel (`js/calc.js`). Única desviación aprobada: en `calcPreciosVenta`, un `precio_ref_con_iva` con `fecha_ref` posterior a la última venta manda sobre esa venta.
- Cocina tiene su propio color (terracota `#9A4A1C`, elegido por Soren) y el logo Univector: variables en `cocina/css/cocina.css`, imágenes en `cocina/img/`. El panel izquierdo se oculta con `BotonPanel` (`ui.js`) en las dos apps y se recuerda en localStorage `cp_panel`.
- Marca "Grupo 10 Roduc" (Barra): morado `#662D91`, fuentes Montserrat (títulos) + Inter. UI simple, **sin emojis**, íconos de línea moderados (`Icono` en `ui.js`). Colores solo por variables CSS (claro/oscuro; el tema se guarda en localStorage `cp_tema`).
- Acciones con `<button class="enlace">`, nunca `<a onClick>` sin href. Un solo botón primario por zona (filas: `btn mini sec`). Secciones con `Pestanas`, filtros con `Filtro`, acciones raras en `MenuMas`. Borrar va separado a la derecha con foco en Cancelar. Nada de `confirm()`/`alert()`: usar `confirmar()` solo para borrar/deshacer; validaciones con toast. Primera impresión limpia (pedido de Soren, 2026-12-31): todo texto que explica va detrás del ícono (i), nunca a la vista: `ayuda=` en `Cab`, `Campo` y `Modal`, o `<Info>` junto a un título. A la vista solo quedan datos del momento (`sub=` en `Cab`, `nota=` en `Campo`), advertencias, errores y lo que no se puede deshacer.
- Flujo de compras: Captura del PDF del proveedor SOLO carga precios. Las compras se registran al "Generar pedido" en Decisiones (Por surtir, folio PED-AAAAMMDD) y se marcan Recibido en Compras.
- Cambios grandes: dejar antes un punto de retorno (commit/tag), ya no copias en `_respaldos/`.

## Inventario y código único por botella (decisiones del usuario, no rediscutir)
- Existencia = compras recibidas − ventas ± `cp_ajustes`. Pistola Steren COM-599 (teclado, sufijo Enter), códigos 1D.
- Código único de 16 dígitos Code 128-C = cuenta(4)+sitio(2)+consecutivo(9)+verificador GS1 mod 10. Etiquetar al vender (híbrido). Si la pistola falla, volver a EAN-13 (`cp_ean13_interno`).
- Bitácora `cp_unidad_movs` append-only (inmutable). Botella con historial no se borra. Regla de oro: botella con etiqueta Socaire → escanear siempre la etiqueta.
- Traspasos entre ubicaciones (`cp_ubicaciones`, `cp_traspasos`, `cp_traspaso_items`, `cp_traspaso_unidades`); con una sola ubicación la app se ve igual.
- Comunicación entre sistemas solo entre empresas (remisión digital). Varios clientes: en un solo sistema (ver Clientes), ya no en copias del proyecto (decisión de Soren, 2026-12-30).

## Control por peso (botellas abiertas en barra, 2026-11-22; decisiones del usuario, no rediscutir)
- Lógica en `js/peso.js` (pruebas `tests/peso.test.mjs`), pantallas en `js/vistas/peso.js`, migración `migraciones/2026-11-22_control_por_peso.sql` (la base recalcula todo con disparadores).
- Alta: botella llena y cerrada; líquido = ml × densidad de la categoría (`cp_densidades`, editable en Configuración de precios → Categorías, precargada con FSANZ/OIML); tara = peso lleno − líquido.
- Shot por defecto 44 ml (750 ml = 17 shots), editable por barra en Configuración y por botella. Tolerancia 5% del líquido lleno, editable en Configuración.
- Teórico = real del pesaje anterior (o líquido lleno) − shots vendidos en Wansoft × gramos por shot. Real = báscula − tara. Fuera de tolerancia: Merma (falta) o Sobrante (sobra).
- NUNCA aceptar el alta de una botella abierta (tara y salubridad): casilla de sello obligatoria, tara mínima 50 g y tara parecida a la de otras botellas del mismo SKU.
- Pesajes append-only. No hay integración con Wansoft: los shots salen solo del Excel "Ventas por sucursal" en Pesar con reporte; nadie teclea shots, corte ni folio (pedido de Soren, 2027-01-02). Pesar botella (`js/vistas/pesar.js`, la misma tabla para operador, administrador y Control de precios) solo guarda el peso en `cp_capturas`; se vuelve pesaje al compararlo con el reporte. Migración `migraciones/2027-01-02_pesar_solo_peso.sql`: deja que Control de precios también capture.
- Reporte, items y recetas de Wansoft: `js/wansoft.js` (pruebas `tests/wansoft.test.mjs`, con datos inventados), pantallas `js/vistas/wansoft.js` (Items de Wansoft, Recetas) y `js/vistas/peso-corte.js`, migración `migraciones/2026-12-28_items_y_recetas_wansoft.sql`. Solo bebidas con licor quedan por decidir; comida, refrescos, cerveza y botellas completas no se cuentan salvo que la persona lo cambie. No se guarda ninguna venta ni importe del reporte.
- Con varias botellas del mismo SKU hay que pesarlas todas y los shots se reparten según lo que bajó cada una. No se guarda ningún pesaje mientras haya bebidas vendidas sin decidir o sin receta.
- Mermas (`js/mermas.js`, `js/vistas/mermas.js`): por periodo, barra y producto, según la fecha del pesaje. Suma todo lo que faltó, también dentro de la tolerancia; el sobrante va aparte. Sin SQL propio: el administrador usa los pesajes de `cp_suc_cargar` (sus barras, sin dinero) y solo Control de precios ve el costo. El operador nunca lo ve.
- El repositorio es público: nunca subir reportes reales de Wansoft ni sus datos.

## Inventario de cocina (2026-12-29)
- Fórmulas espejo del Excel de cocina en `cocina/js/calc.js`: teórico = inicial + entradas − merma − (cocido + crudos) − ventas × receta; el % es sobre inicial + entradas. Semana de lunes a domingo; pertenece al mes en que termina.
- Migración `migraciones/2026-12-29_cocina.sql`. Los permisos viven en la base: el operador NUNCA puede leer ventas, recetas, precios, cierres ni bitácora, ni por la API. No mostrarle nada que revele cuánto debería quedar.
- Mismo diseño que la Barra de sucursal (pedido de Soren, 2027-01-02): `cocina/js/app.js` se arma como `js/sucursal.js`. El administrador tiene Inventario (con pestañas), Clientes si le toca, y Configuración; el operador, sus dos capturas. En el celular, nombre, cuenta y Barra | Cocina van arriba, sin panel que se abre. Si cambia el armado de una, cambiar la otra. Solo difieren el color y el logo.
- Captura (`cocina/js/vistas/captura.js`, pedido de Soren): una sola tabla de celdas (inicial, entrada, merma, cocido, crudo, final), con filtro por grupo; las columnas calculadas son solo del administrador. Entrada y Merma son el total de la semana: `coc_fijar_total` ajusta los registros de `coc_movimientos`.
- Recetas y precios con fecha `desde` (lunes); nunca alcanzan una semana cerrada. Al cerrar se guarda la foto en `coc_cierres` y los reportes leen de ahí. Solo se reabre la última cerrada, con motivo.
- Receta sin renglones = no lleva inventario; platillo sin ninguna versión = falta decidir. La clave del platillo es su nombre sin prefijo de canal.
- Carga: `coc_cargar` (`migraciones/2026-12-29_cocina_carga_rapida.sql`) trae todo en una consulta; sin ella, `datos.js` lee tabla por tabla. Módulo nuevo = agregarlo a `modulepreload` en `cocina/index.html` (lo revisa `tests/cocina-carga.test.mjs`). El esqueleto está en ese mismo `index.html`. Supabase va en `cocina/js/lib/`, con la versión en el nombre porque se guarda en caché para siempre.
- Práctica sin base: `/cocina/?demo` (también en las vistas previas), en `cocina/js/demo.js`, que repite las reglas del SQL: si cambia una, cambiar la otra.
- `cocina-importar.test.mjs` acepta el Excel real como argumento (con el paquete `xlsx`) y compara cada renglón. Ese archivo no se sube.

## Usuarios (2026-12-29)
- Una sola pantalla para los dos sistemas (`control-precios/js/usuarios.js`): Barra → Usuarios y Cocina → Configuración → Usuarios. Cada quien administra solo lo que administra.
- Barra tiene tres permisos separados (pedido de Soren): **operador** (por sucursal, solo pesa botellas), **administrador** (por sucursal: alta de botellas y de productos que falten, pesajes contra Wansoft, items, recetas y su gente) y **Control de precios** (`cp_duenos`: precios, compras, ventas, inventario de botellas cerradas y todas las sucursales). Los dos primeros viven en `cp_accesos`; `activo` prende y apaga el permiso sin perder la sucursal ni el tipo. Quitar Control de precios deja a la persona con su permiso de sucursal. Migraciones, en orden: `2026-12-29_usuarios.sql`, `2026-12-29_usuarios_barra_roles.sql`, `2026-12-29_usuarios_tres_permisos.sql`; si se repite una anterior, repetir la última.
- Existencias, conteo y traspasos son de Control de precios: el cliente aún no debe usar esa parte. No regresarlos a la gente de sucursal sin que Soren lo pida.
- Un usuario de Cocina entra a Barra SOLO si se le concede; con los dos permisos ve el cambio Barra | Cocina arriba del menú (`CambioApp` en `ui.js`), igual en las dos. Contraseña y Salir van en `MenuCuenta`, al pie del menú.
- La gente de sucursal NUNCA tiene políticas sobre tablas `cp_`: lee con `cp_suc_cargar` y guarda con las demás `cp_suc_*`, que no regresan costos, precios, clientes ni otras sucursales. Su app es `js/sucursal.js` (`insertar`/`actualizar`/`borrar` de `datos.js` se desvían con `enSucursal`). Pantalla nueva para ellos = función `cp_suc_*` nueva, no una política.
- El operador de Barra NUNCA debe poder saber cuánto debería haber: ni existencias, pesajes, ventas o mermas, ni la lista de etiquetas del almacén. Lo que pesa queda en `cp_capturas` hasta que un administrador lo compara en Pesar con reporte.
- Cuentas y contraseñas: función de Supabase `supabase/functions/usuarios` (se pega en el panel; "Verify JWT" apagado porque revisa sola con `cp_usr_puede`). No cambia la contraseña de quien también entra a algo que quien pide no administra, ni la de una cuenta que ya existía.
- Contraseña temporal: marca `cambiar_clave` en la cuenta; al entrar se pide una propia.

## Clientes (2026-12-31)
- Un solo sistema, una base y un sitio para todos: cliente → tiendas → usuarios, como Wansoft (pedido de Soren). Migración `migraciones/2026-12-31_clientes.sql`; pantalla Clientes (`js/clientes.js`), la misma en Barra y en Cocina porque un cliente puede tener solo una de las dos (pedido de Soren); solo para Control de precios. Lo que se maneje por cliente debe estar en los dos sistemas. Al agregar una tienda se propone solo el sistema en el que se está.
- `cp_clientes`; una tienda es una `cp_ubicaciones`, una `coc_cocinas` o las dos con el mismo nombre dentro del cliente. `cliente_id` es obligatorio en ambas; si falta al insertar, lo pone el disparador `cp_poner_cliente`.
- El aislamiento lo dan los permisos por tienda (`cp_accesos`, `coc_accesos`). Tabla o función nueva que se comparta entre sucursales = llevar `cliente_id` y filtrar por él. Items y recetas de Wansoft de Barra son por cliente; el catálogo de botellas y sus códigos (sin precios) es común a propósito, con revisión (ver Guía de productos).
- Los nombres de tienda en Barra son únicos en todo el sistema (el respaldo las busca por nombre); en Cocina, por cliente.
- `cp_cliente` en localStorage = cliente elegido en Items y Recetas. El reporte de Wansoft abierto es de un cliente y se cierra al cambiar a otro.

## Guía de productos (2027-01-02, pedido de Soren)
- El catálogo solo orienta: en Alta de botella la lista sale al escribir (`alEscribir` en `SelProducto`), con las presentaciones juntas. El peso inicial no se autollena: cada botella se pesa.
- Un producto nuevo lo usa de inmediato el cliente que lo dio de alta; los demás no lo ven hasta que un SUDO lo agrega en Productos → Guía de productos (`js/vistas/guia.js`). Lo que da de alta Control de precios sin ser SUDO también espera revisión; lo de un SUDO entra directo.
- Migración `migraciones/2027-01-02_guia_de_productos.sql`, tabla `cp_guia_productos` (sin llave a `cp_productos` para sobrevivir a la restauración del Excel). Qué ve cada cliente: `cp_productos_de` y `cp_codigos_de` en la base, `dbDeCliente` (`ubicaciones.js`) en la página; si cambia uno, cambiar el otro. Trae las versiones vigentes de `cp_suc_cargar`, `cp_suc_alta` y `cp_suc_producto`: si se repite una migración anterior, repetir esta.
- La clave de un producto usado en botellas de barra o recetas no se puede cambiar.

## SUDO (2026-12-31, nombre y regla de Soren)
- Migración `migraciones/2026-12-31_sudo.sql`, tabla `cp_sudo`. SUDO incluye Control de precios y administrador en todas las cocinas, también las nuevas. Nadie puede quitarle el acceso, bajarlo ni cambiar su contraseña.
- Hay un solo SUDO principal (Soren): solo él nombra o quita a otros y a él no lo quita nadie. Lo cuidan los disparadores `cp_proteger_sudo` en `cp_duenos`, `coc_accesos` y `cp_personas`; no saltarlos con funciones nuevas. Su correo no va en el repositorio.

## Aviso de pago (2026-12-31, pedido de Soren)
- Migración `migraciones/2026-12-31_aviso_de_pago.sql`, tabla `cp_cobros` (un aviso por cliente), pantallas en `js/cobros.js`. A propósito no es automático: un SUDO pone monto y fecha de corte en Clientes (Barra o Cocina) y lo quita cuando pagan. Solo avisa, no bloquea el sistema.
- Lo ven al entrar los administradores de las tiendas del cliente (Barra o Cocina); el operador, Control de precios y SUDO no. Lo decide la base en `cp_aviso_pago`.

## Configuración de Barra y altas nuevas (2026-12-31, pedido de Soren)
- Barra → Configuración (`js/vistas/config-barra.js`) es de cada barra y funciona como la de Cocina: nombre, shot, tolerancia, usuarios y bitácora. La usan su administrador y Control de precios. Lo de precios (IVA, IEPS, margen, cotización, códigos, categorías y densidades) está en Configuración de precios (`ajustes.js`), solo para Control de precios.
- Migración `migraciones/2026-12-31_configuracion_de_barra.sql`. Shot y tolerancia viven en `cp_ubicaciones`: en pantallas usar `cfgDeBarra`/`cfgDeCliente` (`ubicaciones.js`), nunca `cp_config`. El shot de una botella se congela en su alta.
- Los administradores NO crean barras ni cocinas (Soren y su socio, 2026-12-31): solo Control de precios y SUDO, en Clientes. Lo impide el disparador `cp_exigir_alta` (`migraciones/2026-12-31_altas_solo_control_de_precios.sql`). El sistema se cobra por cada una: el disparador `cp_avisar_alta` lo anota en `cp_avisos` y los SUDO lo ven al entrar (`js/avisos.js`), menos quien la creó.
- `cp_bitacora` se llena por disparadores y solo se lee con `cp_suc_bitacora`; el operador nunca.
- En Usuarios, con varios clientes las tiendas se asignan con buscador (`BuscarTienda`), no con listas.

## Respaldo completo (2026-12-31)
- Datos y respaldo → Respaldo completo: un JSON con todas las tablas `cp_` y `coc_` (las nuevas entran solas), solo para SUDO. Restaurar: solo el SUDO principal y solo en una instalación recién hecha; no quitar esa condición. El Excel sigue siendo solo de precios e inventario de Barra.
- Plan Pro de Supabase: hasta el primer pago del cliente (Soren). Mientras, no hay respaldos automáticos. No crear proyectos ni nada con costo.
- Por la API, Supabase rechaza `delete` sin `where`: dentro de funciones usar `where true`.

## Pendiente (por decisión del usuario: esperar)
- Aplicar `migraciones/2027-01-02_guia_de_productos.sql` (sin ella todo sigue como antes: lo nuevo les aparece a todos). Y `migraciones/2027-01-02_pesar_solo_peso.sql` (sin ella Control de precios no puede guardar pesos en Pesar botella; la gente de sucursal sí). Las anteriores ya están en la base real.
- Confirmar que la función `usuarios` está instalada en Supabase (sin ella no se crean cuentas).
- Limpiar datos de prueba (`pruebas/limpiar_datos_de_prueba.sql`, o importar el Excel v9 real en Datos y respaldo).
- Publicar en Netlify (`control-precios/netlify.toml` ya listo; carpeta a publicar: `control-precios`).
- Probar con pistola/impresora y sesión real los traspasos con botellas (guía: sección 7 de `pruebas/GUIA-pistola-e-impresora.md`).
- Limpiar lo `cp_` del proyecto viejo socaire-pedidos: no antes del 22/12/2026 (`migracion-supabase/GUIA.md`, paso 12).
