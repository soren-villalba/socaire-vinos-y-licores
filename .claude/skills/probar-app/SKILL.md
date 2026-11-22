---
name: probar-app
description: Corre las pruebas unitarias de control-precios y levanta el servidor local para verificar un cambio. Úsalo después de editar js/ o antes de un punto de retorno.
---

1. Desde la raíz del repo corre cada prueba que no requiera argumentos:
   `Get-ChildItem control-precios\tests\*.test.mjs | Where-Object { $_.Name -notin 'importar.test.mjs','pdf.test.mjs' } | ForEach-Object { node $_.FullName }`
   Reporta cuáles pasan y cuáles fallan, con la salida de las que fallen.
2. `importar.test.mjs` y `pdf.test.mjs` necesitan una ruta (Excel v9 / PDF del proveedor): córrelas solo si el usuario da el archivo.
3. Para ver la app: `preview_start` con el nombre `control-precios` (puerto 5173); `?demo` en la URL usa datos simulados que no se guardan. Revisa consola y red por errores.
4. No escribas en la base real (Supabase `cp_*`) para probar; usa modo demo o transacciones revertidas.
