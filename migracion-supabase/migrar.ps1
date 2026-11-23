# =====================================================================================================
# Copia TODO lo de Socaire (prefijo cp_) del proyecto Supabase VIEJO al NUEVO, sin tocar lo demás.
# Versión para Windows (PowerShell). Mismo procedimiento que migrar.sh.
#
# Cómo correrlo (desde la carpeta migracion-supabase):
#   powershell -ExecutionPolicy Bypass -File .\migrar.ps1
# El script pide la cadena "Session pooler" de cada proyecto (botón Connect en Supabase) y su contraseña.
#
# En el proyecto VIEJO solo LEE. En el NUEVO crea las tablas, funciones, datos, reglas de acceso
# y los usuarios dueños (mismo id y misma contraseña). Guarda todo en Documentos\socaire-migracion-<fecha>\.
# =====================================================================================================
$ErrorActionPreference = 'Stop'
$Aqui = $PSScriptRoot
$Utf8 = New-Object System.Text.UTF8Encoding $false   # UTF-8 sin BOM (psql y pg_restore no aceptan BOM)

function Alto($msg) { Write-Host "ALTO: $msg" -ForegroundColor Red; exit 1 }
function Ok($msg) { Write-Host $msg -ForegroundColor Green }
function Paso($msg) { Write-Host "== $msg" -ForegroundColor Cyan }
function Ejecuta {
  param([string]$Exe, [string[]]$Argumentos)
  & $Exe @Argumentos
  if ($LASTEXITCODE -ne 0) { Alto "falló $Exe (código $LASTEXITCODE). Revisa el mensaje de arriba; no cambies la app." }
}
function Escribe($ruta, $texto) { [System.IO.File]::WriteAllText($ruta, $texto, $Utf8) }

# --- Herramientas de PostgreSQL (pg_dump, pg_restore, psql) ---------------------------------------
if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
  $bin = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue |
         Sort-Object { [int]($_.Directory.Parent.Name -replace '\D', '') } -Descending | Select-Object -First 1
  if (-not $bin) { Alto 'no encuentro PostgreSQL. Instala "PostgreSQL 17" (solo "Command Line Tools"), ver la guía, paso 3.' }
  $env:Path = "$($bin.DirectoryName);$env:Path"
}
foreach ($t in 'pg_dump', 'pg_restore', 'psql') { if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { Alto "falta $t." } }

# --- Cadenas de conexión ---------------------------------------------------------------------------
function PideConexion($cual) {
  $c = (Read-Host "Pega la cadena 'Session pooler' del proyecto $cual").Trim()
  if ($c -match '\[YOUR-(DATABASE-)?PASSWORD\]') {
    $s = Read-Host "Contraseña de la base del proyecto $cual" -AsSecureString
    $p = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
    $c = $c -replace '\[YOUR-(DATABASE-)?PASSWORD\]', [Uri]::EscapeDataString($p).Replace('$', '$$')
  }
  if ($c -notmatch 'sslmode=') { if ($c.Contains('?')) { $c += '&sslmode=require' } else { $c += '?sslmode=require' } }
  return $c
}
$Origen = if ($env:ORIGEN) { $env:ORIGEN } else { PideConexion 'VIEJO (socaire-pedidos)' }
$Destino = if ($env:DESTINO) { $env:DESTINO } else { PideConexion 'NUEVO' }
if ($Origen -eq $Destino) { Alto 'las dos cadenas son iguales.' }
$env:PGTZ = 'UTC'; $env:PGCLIENTENCODING = 'UTF8'

function Q($conn, [string[]]$mas) {
  $r = & psql $conn -X -v ON_ERROR_STOP=1 -Atq @mas
  if ($LASTEXITCODE -ne 0) { Alto "falló una consulta (código $LASTEXITCODE)." }
  return $r
}

$mayor = [int](((& pg_dump --version) -replace '^\D*(\d+).*$', '$1'))
$serv = [int]((Q $Origen @('-c', 'show server_version_num')).Substring(0, 2))
if ($mayor -lt $serv) { Alto "pg_dump $mayor es más viejo que el servidor ($serv). Instala PostgreSQL $serv o más nuevo." }

$Carpeta = Join-Path ([Environment]::GetFolderPath('MyDocuments')) ("socaire-migracion-" + (Get-Date -Format 'yyyyMMdd-HHmm'))
New-Item -ItemType Directory -Force -Path $Carpeta | Out-Null
Set-Location $Carpeta; [Environment]::CurrentDirectory = $Carpeta
Write-Host "Carpeta de trabajo y respaldo: $Carpeta"

Paso '0. Revisiones de seguridad'
if ((Q $Origen @('-c', "select count(*) from pg_class where relnamespace='public'::regnamespace and relname='cp_productos'")) -ne '1') {
  Alto 'el proyecto VIEJO no tiene cp_productos. ¿Cadena equivocada?'
}
$n = Q $Destino @('-c', "select count(*) from pg_class where relnamespace='public'::regnamespace and relname like 'cp\_%'")
if ($n -ne '0') { Alto "el proyecto NUEVO ya tiene $n objetos cp_. Para reintentar, vacíalo con 02_borrar_objetos_cp.sql (con commit)." }

Paso '1. Respaldo del proyecto VIEJO (solo lectura)'
Ejecuta pg_dump @($Origen, '-Fc', '--schema-only', '-n', 'public', '-f', 'esquema_public.dump')
Ejecuta pg_dump @($Origen, '-Fc', '--data-only', '-t', 'public.cp_*', '-f', 'datos_cp.dump')
Ejecuta pg_dump @($Origen, '-Fp', '--no-owner', '-t', 'public.cp_*', '-f', 'respaldo_cp_tablas_legible.sql')
Q $Origen @('-c', "select string_agg(pg_get_functiondef(p.oid), E';\n\n') || ';' from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'cp\_%'", '-o', 'respaldo_cp_funciones_legible.sql') | Out-Null
Q $Origen @('-F', '|', '-f', (Join-Path $Aqui '01_conteos_y_huellas.sql'), '-o', 'conteos_viejo.txt') | Out-Null

$ColsU = "instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, coalesce(confirmation_token,'') as confirmation_token, coalesce(recovery_token,'') as recovery_token, coalesce(email_change_token_new,'') as email_change_token_new, coalesce(email_change,'') as email_change, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at"
$ColsI = 'id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at'
$Duenos = '(select user_id from public.cp_duenos)'
Q $Origen @('-c', "\copy (select $ColsU from auth.users where id in $Duenos) to 'auth_usuarios.csv' csv header") | Out-Null
Q $Origen @('-c', "\copy (select $ColsI from auth.identities where user_id in $Duenos) to 'auth_identidades.csv' csv header") | Out-Null
$nDuenos = (Get-Content auth_usuarios.csv -Encoding UTF8).Count - 1
if ($nDuenos -lt 1) { Alto 'no encontré dueños (cp_duenos) con usuario de acceso. Sin ellos nadie podría entrar al proyecto nuevo.' }
Write-Host "   Dueños a copiar: $nDuenos"

Paso '2. Lista de objetos cp_ a copiar'
Ejecuta pg_restore @('-l', '-f', 'lista_completa.txt', 'esquema_public.dump')
$todo = Get-Content lista_completa.txt -Encoding UTF8 | Where-Object { $_ -match '^\d+;' }
$cp = $todo | Where-Object { $_ -cmatch '^\d+;.* public ((TABLE|FUNCTION|SEQUENCE|VIEW|MATERIALIZED VIEW) )?cp_' }
Escribe (Join-Path $Carpeta 'lista_cp.txt') (($cp -join "`n") + "`n")
Write-Host "   $($cp.Count) objetos de Socaire (de $($todo.Count) en el esquema)"

Paso '3. Proyecto NUEVO: tablas y funciones'
Ejecuta pg_restore @('--no-owner', '--exit-on-error', '--single-transaction', '--section=pre-data', '-L', 'lista_cp.txt', '-d', $Destino, 'esquema_public.dump')

Paso '4. Proyecto NUEVO: dueños (mismo id y contraseña)'
$authSql = @"
\set ON_ERROR_STOP 1
begin;
create temp table tmp_u as select $ColsU from auth.users limit 0;
\copy tmp_u from 'auth_usuarios.csv' csv header
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select * from tmp_u on conflict do nothing;
create temp table tmp_i as select $ColsI from auth.identities limit 0;
\copy tmp_i from 'auth_identidades.csv' csv header
insert into auth.identities ($ColsI) select * from tmp_i on conflict do nothing;
commit;
"@
Escribe (Join-Path $Carpeta 'auth_importar.sql') ($authSql -replace "`r`n", "`n")
Ejecuta psql @($Destino, '-X', '-q', '-f', 'auth_importar.sql')

Paso '5. Proyecto NUEVO: datos'
Ejecuta pg_restore @('--no-owner', '--exit-on-error', '--single-transaction', '-d', $Destino, 'datos_cp.dump')

Paso '6. Proyecto NUEVO: índices, llaves, disparadores, reglas de acceso y permisos'
Ejecuta pg_restore @('--no-owner', '--exit-on-error', '--single-transaction', '--section=post-data', '-L', 'lista_cp.txt', '-d', $Destino, 'esquema_public.dump')

Paso '7. Verificación: conteos y huellas VIEJO vs NUEVO'
Q $Destino @('-F', '|', '-f', (Join-Path $Aqui '01_conteos_y_huellas.sql'), '-o', 'conteos_nuevo.txt') | Out-Null
$v = Get-Content conteos_viejo.txt -Encoding UTF8
$w = Get-Content conteos_nuevo.txt -Encoding UTF8
$dif = Compare-Object $v $w
if (-not $dif) {
  $w | Where-Object { $_ -like 'A. Filas|*' } | ForEach-Object { $c = $_.Split('|'); Write-Host ('   {0,-28} {1} filas' -f $c[1], $c[2]) }
  Write-Host "   Huella global: $(($w | Where-Object { $_ -like 'Z. TOTAL|*' }).Split('|')[2])"
  Ok 'OK: la copia es idéntica. Siguiente paso de la guía: cambiar la app al proyecto nuevo.'
} else {
  $dif | Format-Table -AutoSize | Out-String -Width 300 | Tee-Object -FilePath diferencias.txt
  Write-Host 'DIFERENCIAS (guardadas en diferencias.txt). No cambies la app todavía; manda el archivo a Claude.' -ForegroundColor Yellow
  exit 2
}
