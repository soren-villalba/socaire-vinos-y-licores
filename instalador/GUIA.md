# Instalar Barra y Cocina desde cero

Para montar el sistema en un proyecto de Supabase **nuevo y vacío**: sin ventas, precios, usuarios ni sucursales de prueba. Toma unos 30 minutos.

**Hoy no hace falta.** El sistema actual ya separa a cada cliente, así que un cliente nuevo se da de alta en Clientes (en Barra o en Cocina). Esto sirve si algún día quieres empezar en limpio, cambiar de cuenta o recuperarte de un problema.

## Qué necesitas

- El archivo `instalar.sql` de esta carpeta.
- `supabase/functions/usuarios/index.ts`, la función que crea cuentas.
- Un espacio de proyecto en Supabase. El plan gratis permite 2 proyectos activos, los pausa tras una semana sin uso y no incluye respaldos automáticos ([precios](https://supabase.com/pricing)).

## Paso 1. Crear el proyecto

1. Supabase → **New project**. Región: `us-east-1`, la misma de hoy.
2. Guarda la contraseña de la base en tu gestor de contraseñas.
3. Deja activa la **Data API**.
4. En **Authentication → Sign In / Providers**, deja **Email** activo y apaga **Allow new users to sign up**. Las cuentas se crean solo desde la pantalla Usuarios.

## Paso 2. Crear tu cuenta

**Authentication → Users → Add user → Create new user**: tu correo, una contraseña y **Auto Confirm User** marcado. Es la única cuenta que se crea a mano.

## Paso 3. Correr el instalador

1. Abre `instalar.sql` y cambia `ESCRIBE_AQUI_TU_CORREO` por el correo del paso 2. Está al inicio.
2. Copia todo el archivo, pégalo en **SQL Editor** y presiona **Run**. Si Supabase avisa que el texto trae operaciones delicadas, es normal: confirma.
3. Al final debe salir **Instalado**, con tu correo como `sudo_principal` y 45 tablas.

Es todo o nada. Si sale un error, no se guardó ningún cambio: corrige lo que dice y vuelve a correrlo. Si la base ya tiene Barra o Cocina, se detiene sin tocarla.

## Paso 4. Instalar la función `usuarios`

1. **Edge Functions → Deploy a new function → Via Editor**. Nombre exacto: `usuarios`.
2. Borra el ejemplo, pega `supabase/functions/usuarios/index.ts` y publícala.
3. En los detalles de la función, apaga **Verify JWT**. La función revisa por su cuenta quién la llama.

No hay que copiar ninguna llave: Supabase se la da a la función.

## Paso 5. Conectar la página

En **Project Settings → API Keys** copia la **Publishable key** (`sb_publishable_…`), y en **Data API** la **Project URL**. Van en `control-precios/js/config.js`, en `SUPABASE_KEY` y `SUPABASE_URL`. Las dos son públicas por diseño. **Nunca** pongas ahí la `secret` ni la `service_role`.

Ojo: ese archivo decide a qué base entra la página. Si lo cambias en `main`, la página actual deja de usar la base de hoy.

## Paso 6. Publicar en Netlify

- **Misma página:** al fusionar el cambio de `config.js`, Netlify publica solo.
- **Página aparte:** en Netlify, **Add new site → Import an existing project**, este repositorio, la rama que tenga el nuevo `config.js` y `control-precios` como carpeta base.

## Paso 7. Comprobar

1. Entra con tu cuenta. El menú debe mostrar **Clientes**, **Usuarios** y **Datos y respaldo**, y todo debe estar vacío.
2. En **Clientes**, crea un cliente con una tienda en Barra y Cocina. Antes de la primera tienda, Cocina dice "Sin acceso": es normal.
3. En **Usuarios**, crea un operador y entra con esa cuenta en otra ventana. Solo debe poder pesar botellas y capturar cocina, sin precios.

Queda un cliente "Socaire" con un "Almacén principal": el sistema lo necesita y no se puede borrar.

## Pasar los datos de un sistema a otro

1. En el sistema con datos: **Datos y respaldo → Descargar respaldo completo**. Solo aparece si eres SUDO.
2. En el sistema recién instalado, antes de capturar nada: **Datos y respaldo → Restaurar un respaldo completo**. Solo aparece al SUDO principal y mientras no haya datos.
3. La página te dirá a quién le falta cuenta. Las contraseñas no viajan: ponles una nueva en **Usuarios**. Quien tenía Control de precios o SUDO y no tenía cuenta ahí debe recibirlo otra vez.

Mientras uses el plan gratis, descarga el respaldo completo **cada semana**, y siempre antes de ejecutar un SQL o borrar datos. Trae la información de todos los clientes: no lo subas a GitHub ni lo mandes por chat.

## Para quien desarrolla

- `instalar.sql` se genera: `00_inicio.sql` + `01_base_barra.sql` + todas las migraciones en orden + `99_cierre.sql`. No editarlo a mano.
- Migración nueva: agregarla al final de `ORDEN` en `armar.mjs` y correr `node instalador/armar.mjs`. `--revisar` dice si quedó al día. Si crea tablas, debe traer sus `grant` a `authenticated`.
- `estructura.sql` (solo lee) saca la estructura de una base, sin datos, para compararla con otra.
