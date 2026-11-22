# Prompt para nueva sesión: código único por botella, bitácora y camino a multi-tenant

Pega todo lo de abajo como primer mensaje de la sesión nueva (carpeta de trabajo: `C:\Users\soren\OneDrive\Desktop\Socaire Vinos y Licores`).

---

Eres mi socio técnico en el proyecto **Control de precios · Grupo 10 Roduc** (carpeta `control-precios/`, app web estática con Preact + htm sin build, Supabase proyecto `tmbwhtzvexwykoccngwu` "socaire-pedidos"). Háblame en español, claro y sin jerga; yo soy el dueño del negocio, no programador. Antes de empezar lee: `control-precios/FICHA-TECNICA.md`, `control-precios/LEEME.md` y tu memoria del proyecto (archivos `codigo-unico-botella`, `inventario-escaneo`, `ideas-mejora-app`).

## 1. Dónde estamos (ya construido y probado solo en modo demo, no con sesión real, impresora ni pistola de etiquetas)

- Inventario con pistola Steren COM-599 (USB, teclado, sufijo Enter; lee 1D y también QR). Pantallas: Existencias, Escanear, Recibir, Surtir, Conteo físico, Códigos, Etiquetas, Movimientos.
- Código único por botella: tabla `cp_unidades` (RLS solo dueño), funciones `cp_crear_unidades(p_sku, p_cantidad, p_folio, p_lote, p_nota)` y `cp_ean13_interno(n)` (EAN-13: `29` + 10 dígitos de secuencia `cp_unidades_seq` + verificador). Front: `js/barras.js` (EAN-13 en SVG, probado con `tests/barras.test.mjs`), `js/vistas/inventario-etiquetas.js` (pantalla Etiquetas, tamaños 50×30, 40×25, 60×40 mm y hoja carta, imprime con iframe), casilla en Recibir, ficha de trazabilidad al escanear, Surtir marca botellas como vendidas (cliente, fecha, precio, venta_id), Conteo lista faltantes y alerta de vendidas, ninguna serie cuenta dos veces.
- Hoy hay 1 botella de prueba en `cp_unidades`, ninguna impresa: **aún se puede cambiar el formato sin migrar nada real**.
- Respaldos de código que NO se editan: `_respaldos/control-precios_estable_2026-11-09` y `_respaldos/control-precios_pre-unidades_2026-11-10`.
- Pendientes ya conocidos: incluir `cp_unidades` en el respaldo .xlsx y en `cp_reemplazar_todo`; deshacer la venta de una botella; merma/muestra por botella. Netlify sigue pendiente por decisión mía. Impresora de etiquetas aún no comprada.

## 2. Decisiones tomadas con mi equipo (no las vuelvas a discutir; pregunta solo si algo choca)

1. **Etiquetar al vender** (no al recibir), porque la etiqueta viaja con la botella al cliente y el cliente la usa para identificarla. Modelo **híbrido**: al surtir, si escaneo una botella que ya tiene código único, se marca vendida con ese código; si escaneo una sin código único (EAN de fábrica), la app le crea uno nuevo ya como vendida y lo manda a imprimir. La casilla de Recibir queda como opción, apagada por defecto (útil para botellas caras).
2. **Código con emisor y sitio.** Propuesta a validar: 16 dígitos solo numéricos en Code 128 (subset C): **cuenta (4) + sitio (2) + consecutivo (9) + verificador (1)**. Solo números para evitar problemas de teclado con la pistola. El código es un apuntador; la verdad está en la base de datos del emisor. **Probar primero con la pistola real que lee Code 128 de 16 dígitos; si falla o la etiqueta no cabe, volver a EAN-13 de 13 dígitos** (`29` + sitio + consecutivo + verificador).
3. **Un restaurante con 3 barras = una sola cuenta con 3 ubicaciones**, no 3 sistemas sincronizados. Los traspasos entre barras son documentos dentro del mismo sistema: sale de A (escaneo) → en tránsito → entra a B (escaneo); si falta una botella queda como faltante con quién, cuándo y bajo qué documento.
4. **Comunicación entre sistemas solo entre empresas distintas** (CEDIS ↔ cliente): el CEDIS manda una **remisión digital** (lista de códigos únicos que salen); el cliente recibe escaneando contra esa lista; las diferencias quedan visibles para ambos.
5. **Bitácora por botella** (append-only): cada movimiento (alta, venta, traspaso enviado/recibido, merma, muestra, conteo, apertura, lectura de peso) guarda quién, cuándo, de qué ubicación a cuál, bajo qué documento, y opcionalmente `peso_g` y `evidencia_url` (foto). La venta pasa a ser un movimiento más.
6. **Tercera fase (restaurantes con barras): control de botellas abiertas con báscula.** Fracción = (peso actual − tara) ÷ (peso lleno − tara), sin necesitar densidad; error esperado 1–2 %. El peso entra por una abstracción de "fuente de lectura": número tecleado, foto de la pantalla de la báscula (lectura asistida con confirmación y foto guardada como evidencia), y después conexión directa (Web Serial/USB en Chrome o Edge de escritorio, o Bluetooth según el modelo). No construir esto ahora; solo dejar el espacio de datos (peso_g y evidencia en la bitácora).

## 3. Plan por fases

### Fase A — ahora, en la app de Socaire (CEDIS único). Cada paso termina con pruebas y respaldo antes de tocar la base real
- **A0** Respaldo del código (carpeta nueva en `_respaldos/`, con fecha) y del estado de la base antes de cualquier migración.
- **A1** Formato de código único nuevo: ajustes en Configuración (`cuenta` de 4 dígitos y `sitio` de 2), función SQL de generación con verificador, codificador Code 128-C en `js/barras.js` con prueba de ida y vuelta (decodificar lo dibujado), actualizar las etiquetas y el reconocimiento al escanear. Decidir qué hacer con la botella de prueba existente.
- **A2** Tabla de bitácora de movimientos por botella (con `peso_g` y `evidencia_url` nulos por ahora), RLS solo dueño; que Surtir, Conteo y Etiquetas escriban ahí; mostrar el historial completo en la ficha de la botella.
- **A3** Etiquetar al vender: Surtir crea/marca la botella vendida y manda a imprimir sus etiquetas de forma atómica (venta + botellas en una sola operación); manejo del híbrido; Recibir con la casilla apagada por defecto.
- **A4** Cerrar pendientes: `cp_unidades` y bitácora dentro del respaldo .xlsx y de `cp_reemplazar_todo`; deshacer la venta de una botella; merma y muestra por botella.
- **A5** Pruebas, LEEME/FICHA-TECNICA y memoria actualizados; guía corta para probar con la pistola y la impresora cuando lleguen.

### Fase B — proyecto aparte, en una COPIA del proyecto (no tocar la versión que uso a diario)
- Multi-tenant en una sola base: tabla de cuentas, membresías, roles (dueño, almacén, barra, auditor), RLS reescrito por cuenta (hoy es "solo un dueño"), alta de cuentas nuevas.
- Ubicaciones (sitios) dentro de una cuenta y traspasos auditados con estados enviado / en tránsito / recibido y faltantes.
- Remisión digital entre cuentas distintas (CEDIS → cliente) con lista de códigos; confirmación solo del receptor.
- Módulos opcionales: el control de precios con PDF Wine Club es de Socaire; para restaurantes el núcleo es inventario, conteos, mermas y traspasos.
- Consideraciones: hosting de pago (el proyecto Supabase actual es gratuito y compartido con otra app: no tocar tablas sin prefijo `cp_`), privacidad, soporte.

### Fase C — restaurantes con barras
- Botellas abiertas con báscula (ver decisión 6): campos de tara y peso lleno por producto, estado "abierta", pesaje en conteos y en traspasos (peso al salir y al llegar), comparación contra ventas de tragos (requiere integración con la caja y recetas en ml: módulo grande, después).
- Hardware a decidir cuando llegue: báscula de 5 kg con resolución de 1 g y salida USB/serial; etiquetas sintéticas resistentes a humedad para barra.

## 4. Reglas de trabajo
- Nunca escribas en `_respaldos/`. Antes de migraciones en la base real: avisarme, hacer cambios solo aditivos cuando se pueda, y verificar después.
- Verifica en modo demo (`.claude/serve.mjs`, `?demo`, datos en `.claude/__demo.json`, fuera de la carpeta que se publica; restaura el JSON si lo modificas para probar).
- Después de editar: revisar sintaxis de los módulos, correr `node --test tests/barras.test.mjs tests/calc.test.mjs` (los tests `importar` y `pdf` ya fallaban antes y requieren argumentos), y reportarme qué probaste y qué NO.
- Plan con lista de tareas y cierre con resumen corto, explicado en palabras simples.

## 5. Empieza por
Fase A, pasos A0 y A1. Antes de escribir código, confírmame en una sola pregunta si el formato de 16 dígitos Code 128 te parece bien o si prefieres probar primero con la pistola real cómo lee ese código.
