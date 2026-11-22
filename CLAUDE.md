# Socaire Vinos y Licores · Control de precios (Grupo 10 Roduc)

Reemplaza el Excel `Control_Precios_Vinos_Licores_v9` (control de precios, compras, ventas e inventario de vinos y licores para distribuidores). Hablar con el usuario en español.

## Estructura
- `control-precios/` — la app: sitio estático sin build (Preact + htm desde CDN, módulos ES). Entrada `index.html`, lógica en `js/`, pantallas en `js/vistas/`, pruebas en `tests/`.
- `migraciones/` — SQL aplicado a la base real, en orden por fecha. Siempre aditivas.
- `guia-de-uso/` — guía para el equipo y guion de inventario/códigos.
- `pruebas/` — guías de prueba, datos de prueba y `limpiar_datos_de_prueba.sql`.
- `_respaldos/` — copias manuales históricas de la app (anteriores a git). No editar.
- `IDEAS.md` — backlog. `PROMPT-nueva-sesion_codigo-unico-y-multitenant.md` — plan maestro de código único / multi-tenant.
- `.claude/serve.mjs` + `.claude/launch.json` — servidor local (`control-precios`, puerto 5173).

## Datos
Supabase, proyecto **socaire-pedidos** (ref `tmbwhtzvexwykoccngwu`). Todas las tablas de esta app empiezan con `cp_`; **nunca tocar tablas sin ese prefijo** (son de otra app de pedidos). Solo usuarios en `cp_duenos` acceden (RLS). La llave publicable en `js/config.js` es pública por diseño; no poner nunca llaves `service_role`/secretas en el repo.
Las migraciones SQL se aplican a la base real con el conector/SQL de Supabase; probar funciones en transacciones revertidas (`setval` NO se revierte: regresar `cp_unidades_seq` y `cp_ventas_id_seq` a mano).

## Probar
- Servidor: `node .claude/serve.mjs control-precios 5173` (o preview `control-precios`). Modo demo: `?demo` (no guarda).
- Pruebas: `node control-precios/tests/<archivo>.test.mjs` (barras, bitacora, calc, pegado, respaldo-*, salida, ubicaciones). `importar` y `pdf` requieren un archivo como argumento (Excel v9 / PDF del proveedor).

## Convenciones de la app
- Fórmulas espejo del Excel (`js/calc.js`). Única desviación aprobada: en `calcPreciosVenta`, un `precio_ref_con_iva` con `fecha_ref` posterior a la última venta manda sobre esa venta.
- Marca "Grupo 10 Roduc": morado `#662D91`, fuentes Montserrat (títulos) + Inter. UI simple, **sin emojis**, íconos de línea moderados (`Icono` en `ui.js`). Colores solo por variables CSS (claro/oscuro; el tema se guarda en localStorage `cp_tema`).
- Acciones con `<button class="enlace">`, nunca `<a onClick>` sin href. Un solo botón primario por zona (filas: `btn mini sec`). Secciones con `Pestanas`, filtros con `Filtro`, acciones raras en `MenuMas`. Borrar va separado a la derecha con foco en Cancelar. Nada de `confirm()`/`alert()`: usar `confirmar()` solo para borrar/deshacer; validaciones con toast. Textos largos en `Cab ayuda=` o `<Ayuda>`.
- Flujo de compras: Captura del PDF del proveedor SOLO carga precios. Las compras se registran al "Generar pedido" en Decisiones (Por surtir, folio PED-AAAAMMDD) y se marcan Recibido en Compras.
- Cambios grandes: dejar antes un punto de retorno (commit/tag), ya no copias en `_respaldos/`.

## Inventario y código único por botella (decisiones del usuario, no rediscutir)
- Existencia = compras recibidas − ventas ± `cp_ajustes`. Pistola Steren COM-599 (teclado, sufijo Enter), códigos 1D.
- Código único de 16 dígitos Code 128-C = cuenta(4)+sitio(2)+consecutivo(9)+verificador GS1 mod 10. Etiquetar al vender (híbrido). Si la pistola falla, volver a EAN-13 (`cp_ean13_interno`).
- Bitácora `cp_unidad_movs` append-only (inmutable). Botella con historial no se borra. Regla de oro: botella con etiqueta Socaire → escanear siempre la etiqueta.
- Traspasos entre ubicaciones (`cp_ubicaciones`, `cp_traspasos`, `cp_traspaso_items`, `cp_traspaso_unidades`); con una sola ubicación la app se ve igual.
- Comunicación entre sistemas solo entre empresas (remisión digital). Báscula/botellas abiertas: fase C. Multi-tenant: fase B, en COPIA del proyecto.

## Pendiente (por decisión del usuario: esperar)
- Limpiar datos de prueba (`pruebas/limpiar_datos_de_prueba.sql`, o importar el Excel v9 real en Datos y respaldo).
- Publicar en Netlify (`control-precios/netlify.toml` ya listo; carpeta a publicar: `control-precios`).
- Probar con pistola/impresora y sesión real los traspasos con botellas (guía: sección 7 de `pruebas/GUIA-pistola-e-impresora.md`).
