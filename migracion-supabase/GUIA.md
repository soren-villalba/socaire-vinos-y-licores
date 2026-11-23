# Pasar Socaire a su propio proyecto de Supabase

Hoy la app de control de precios vive dentro del proyecto **socaire-pedidos** (ref `tmbwhtzvexwykoccngwu`), junto con la app de pedidos. Todo lo de Socaire empieza con **`cp_`** (es prefijo: va al inicio del nombre). Esta guía lo copia completo a un proyecto nuevo, lo verifica dato por dato y solo entonces cambia la app de dirección.

**En corto:** el proyecto viejo solo se **lee**; nada de la app de pedidos se toca. Si algo sale mal antes del paso 9, la app sigue funcionando como hoy. Tiempo total: alrededor de una hora; la copia en sí tarda unos minutos.

## Qué se copia y qué no

| Se copia | Detalle |
|---|---|
| Todas las tablas `cp_` (unas 20) con todos sus datos | productos, compras, ventas, ajustes, botellas (`cp_unidades`), bitácora, traspasos, ubicaciones, cotizaciones, configuración, dueños y, si ya existen, las de Control por peso |
| Contadores | folios y consecutivos de códigos de botella siguen donde van (no se repite ningún código) |
| Todas las funciones `cp_` | salida con etiquetas, traspasos, deshacer, restaurar respaldo, etc. |
| Reglas de acceso | seguridad por fila: solo los dueños (`cp_duenos`) ven y editan |
| Disparadores | bitácora automática e inmutable, regreso de botellas al borrar una venta |
| Usuarios dueños | mismo correo, **misma contraseña** y mismo id (por eso no hay que tocar nada más) |

| No hace falta copiar | Por qué |
|---|---|
| Storage (archivos) | la app no guarda archivos en Supabase; lo que haya ahí es de la app de pedidos |
| Edge Functions, Realtime, tareas programadas | la app no usa ninguna |
| Variables de entorno de Netlify | no hay: la dirección y la llave pública están en `control-precios/js/config.js` |
| Otros usuarios del proyecto viejo | solo se copian los dueños de Socaire |

## Archivos de esta carpeta

| Archivo | Para qué |
|---|---|
| `00_inventario_proyecto_viejo.sql` | Paso 1. Lista lo de Socaire y avisa si algo depende del otro sistema. Solo lectura. |
| `01_conteos_y_huellas.sql` | Verificación. Filas por tabla y una "huella" del contenido. Igual en los dos proyectos = copia idéntica. |
| `migrar.ps1` | La copia, para Windows. Respaldo, copia, dueños y verificación en un solo paso. |
| `migrar.sh` | Lo mismo para Mac, Linux o Git Bash. |
| `02_borrar_objetos_cp.sql` | Solo para reintentar (vaciar el proyecto nuevo) o, en un mes, limpiar el viejo. Por defecto no borra nada. |

El procedimiento se ensayó completo en una base de prueba con las 8 migraciones del repo aplicadas: la copia salió idéntica (mismas huellas), la bitácora siguió protegida, el siguiente código de botella continuó el consecutivo y nada del "otro sistema" de prueba se copió ni se tocó.

---

## Paso 0. Antes de empezar

1. Elige un rato en que nadie use la app (unos 30 minutos). Lo que se capture en el viejo después de la copia no pasaría al nuevo.
2. En la app, entra a **Datos y respaldo** y descarga un respaldo. Es un seguro extra, aparte del que hace el script.

## Paso 1. Inventario del proyecto viejo (solo lectura)

Supabase → proyecto **socaire-pedidos** → **SQL Editor** → pega `00_inventario_proyecto_viejo.sql` → **Run**.

Lo normal es ver:
- **A** las tablas con sus filas, **C** los contadores, **D** las funciones.
- **E1 cp_duenos → auth.users**: es esperado (se resuelve copiando a los dueños).
- **G** tu correo como dueño.
- **H** `SI` o `NO`: si ya se aplicó la migración de Control por peso.

Si aparece **cualquier otra fila que empiece con E** (E2 a E9), **para** y mándamela: significa que algo de la app de pedidos se cruza con Socaire.

## Paso 2. Crear el proyecto nuevo

1. Supabase → **New project**. Nombre sugerido: `socaire-control-precios`.
2. **Región**: la misma del viejo (en el viejo: Project Settings → General). Así la app responde igual de rápido.
3. **Database password**: una contraseña fuerte. Guárdala en tu gestor de contraseñas; la vas a usar en el paso 5.
4. Deja activada la **Data API** (la app la usa) con el esquema `public`.
5. Ya creado: **Authentication → Sign In / Providers**: deja **Email** activo y **apaga "Allow new users to sign up"**. Solo los dueños deben entrar, y ellos se copian solos.

> Plan: en el plan gratuito una organización tiene máximo 2 proyectos activos, el proyecto se pausa tras 7 días sin uso y **no hay respaldos automáticos**. Para datos reales de inventario y ventas conviene el plan Pro (respaldos diarios).

## Paso 3. Instalar las herramientas de PostgreSQL (una sola vez)

En Windows: descarga el instalador de **PostgreSQL 17** desde postgresql.org (Download → Windows). En la pantalla de componentes marca **solo "Command Line Tools"** (no hace falta el servidor). El script las encuentra solo en `C:\Program Files\PostgreSQL\17\bin`.

## Paso 4. Tener la carpeta `migracion-supabase` en tu computadora

Descarga el repo de GitHub (botón **Code → Download ZIP**) y descomprímelo, o pídeme que la copie a una carpeta de tu computadora.

## Paso 5. Copiar

1. En cada proyecto (viejo y nuevo): botón **Connect** (arriba) → cuadro **Direct** ("Connection string") → en **Method** elige **Session pooler** → copia la cadena. Se ve así: `postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-0-<región>.pooler.supabase.com:5432/postgres` (a veces dice `[YOUR-DATABASE-PASSWORD]`; da igual). Debe terminar en `:5432/postgres`; la del puerto 6543 no sirve. Otra opción: en la pestaña ORM (Prisma), el renglón `DIRECT_URL`. Usa la de "Session pooler", no la "Direct connection" (esa no funciona en la mayoría de las redes de casa).
2. Abre PowerShell en la carpeta `migracion-supabase` y corre:
   ```
   powershell -ExecutionPolicy Bypass -File .\migrar.ps1
   ```
3. Pega la cadena del **viejo**, luego su contraseña; después la del **nuevo** y su contraseña. Las contraseñas no se muestran ni se guardan.

> **Contraseña del proyecto viejo:** si no la recuerdas, **no la cambies sin revisar antes** que la app de pedidos no se conecte con ella (casi siempre usan las llaves de la API, pero confírmalo). Cambiarla podría tumbar al otro sistema.

El script avanza en 7 pasos y se detiene con **ALTO** ante cualquier problema, sin cambiar la app:

| Paso | Qué hace |
|---|---|
| 0 | Revisa que el viejo sea el correcto y que el nuevo esté vacío |
| 1 | Respaldo del viejo (solo lectura) en `Documentos\socaire-migracion-<fecha>\` |
| 2 | Arma la lista de objetos `cp_` |
| 3 | Crea tablas y funciones en el nuevo |
| 4 | Copia a los dueños con su misma contraseña |
| 5 | Copia los datos |
| 6 | Crea índices, llaves, disparadores, reglas de acceso y permisos |
| 7 | Compara conteos y huellas del viejo y del nuevo |

Al final debe decir **"OK: la copia es idéntica"**, con las filas por tabla y la huella global.

**Si dice ALTO o DIFERENCIAS:** la app sigue en el viejo y no pasa nada. Mándame el mensaje (o `diferencias.txt`). Para reintentar, vacía el nuevo con `02_borrar_objetos_cp.sql` en el SQL Editor del **nuevo** (cambiando la última línea a `commit;`) y vuelve a correr el script.

## Paso 6. Segunda verificación (opcional, recomendada)

Pega `01_conteos_y_huellas.sql` en el SQL Editor del viejo y del nuevo. La última fila, **Z. TOTAL / huella global**, debe ser idéntica en los dos. Hazlo **antes** del paso 7, que agrega tablas al nuevo.

## Paso 7. Control por peso

Si el inventario (paso 1, fila H) dijo `NO`: en el SQL Editor del **nuevo** pega `migraciones/2026-11-22_control_por_peso.sql` → Run. Ya no se aplica en el viejo. Si dijo `SI`, ya viene copiada y no hay que hacer nada.

## Paso 8. Guardar el respaldo

La carpeta `Documentos\socaire-migracion-<fecha>\` tiene la copia completa de los datos y los archivos de acceso de los dueños (`auth_*.csv`, con la contraseña cifrada). Guárdala en un lugar seguro, no la subas a GitHub ni la compartas. Cuando la app ya funcione en el nuevo, puedes borrar los dos `auth_*.csv`.

## Paso 9. Cambiar la app al proyecto nuevo

En el proyecto nuevo: **Project Settings → API Keys** (y **Data API** para la dirección). Copia:
- **Project URL**: `https://<ref-nuevo>.supabase.co`
- **Publishable key**: `sb_publishable_...`

Mándamelas: son públicas por diseño (la protección es la seguridad por fila). Yo cambio `control-precios/js/config.js` y las referencias en la documentación en un PR. **Nunca** pegues la `secret` ni la `service_role`.

Netlify: todavía no está publicada; cuando se publique tomará `config.js` tal cual, sin variables que configurar. Si ya estuviera publicada, el cambio llega solo con el siguiente despliegue.

## Paso 10. Prueba rápida en el nuevo

1. Abre la app: pedirá entrar de nuevo (la sesión guardada era del viejo). Usa **el mismo correo y contraseña**.
2. Revisa que estén tus productos, compras, ventas y existencias.
3. Revisa en Configuración que la empresa, el IVA y el siguiente folio sean los de siempre.
4. Si tienes botellas con código: escanea una y revisa su historial.

## Paso 11. Convivencia de 30 días

El proyecto viejo queda intacto como respaldo. No lo uses para Socaire. La app de pedidos sigue igual.

## Reversa (cómo regresar)

| Momento | Qué hacer |
|---|---|
| Antes del paso 9 | Nada: la app nunca dejó el viejo. Si quieres, borra el proyecto nuevo. |
| Después del paso 9 | 1) En la app (ya en el nuevo), **Datos y respaldo → descargar respaldo**, para no perder lo capturado desde el cambio. 2) Regresar `config.js` a la dirección y llave viejas (revertir el PR). 3) En la app, ya en el viejo, **restaurar** ese respaldo si hubo movimientos nuevos. |

## Paso 12. Limpieza final (en un mes, opcional)

Cuando lleves al menos 30 días operando bien en el nuevo y tengas la carpeta de respaldo:
1. SQL Editor del **viejo** → pega `02_borrar_objetos_cp.sql` → Run. Así como viene **no borra nada**: solo muestra qué borraría.
2. Si la lista es solo de Socaire, cambia la última línea `rollback;` por `commit;` y vuelve a correrlo.

El script compara una huella de todo lo que **no** es de Socaire antes y después de borrar; si algo de la app de pedidos se fuera a afectar, se cancela solo y no borra nada. El usuario dueño en el Auth del viejo se deja, por si también entra a la app de pedidos.
