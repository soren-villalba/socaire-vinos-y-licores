# Ideas de mejora (anotadas 2026-11-09)

- [x] Capturar copiando y pegando texto — hecho 2026-11-17 (botón "Pegar lista": Ventas, Cotizaciones, Compras, Conteo, Surtir y Traspasos)
- [x] Traspasos entre sucursales (recibo en punto A, 3 sucursales): manejar inventario y dinero — hecho 2026-11-17 (ubicaciones, traspasos con tránsito/recibo/faltantes y valor a costo)
- [x] Código de barras único por botella: al dar de alta/recibir, escanear producto (ej. Glenfiddich 12 pzas) e imprimir 12 códigos — hecho 2026-11-10 (código de 16 dígitos Code 128-C; se etiqueta al vender, con casilla opcional en Recibir y pantalla Etiquetas)
- [x] Control de inventario por peso (mapa del 21/11/2026): botella llena y cerrada → tara; shots de Wansoft → peso teórico; báscula − tara → real; merma con tolerancia — hecho 2026-11-22 (Almacén → Control por peso)
- [ ] Control por peso, siguientes pasos (pegar el reporte de Wansoft con ml por coctel: hecho 2026-12-28, Control por peso → Pesar con reporte): botellas de peso en el respaldo .xlsx; báscula conectada por USB/Bluetooth
- [x] Al levantar inventario, escanear código único y ver a quién se vendió, cuándo y en cuánto — hecho 2026-11-10 (Escanear muestra la ficha de la botella con su historial; Conteo avisa de las vendidas)

Nota: las ideas 3 y 4 ya tienen avance (código único de 16 dígitos, bitácora y etiquetar al vender, 2026-11-10). El 2026-11-17 se cerraron sus bordes: las botellas con código ahora viajan en los traspasos y saben en qué ubicación están, Conteo y Surtir respetan la ubicación, se puede deshacer merma/muestra/extravío y se quitó el letrero de demostración. Pendiente (por decisión del usuario): limpiar datos de prueba, publicar en Netlify y probar con sesión real los traspasos con botellas (sección 7 de `pruebas/GUIA-pistola-e-impresora.md`).

Revisión 2026-11-21: los hallazgos del reporte UX (`pruebas/REPORTE-UX-10-testers.md`) se verificaron en modo demo y ya están resueltos; ver la sección "Estado al 21/11/2026" de ese reporte.
