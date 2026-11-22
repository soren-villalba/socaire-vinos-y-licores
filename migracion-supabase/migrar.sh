#!/usr/bin/env bash
# =====================================================================================================
# Copia TODO lo de Socaire (prefijo cp_) del proyecto Supabase VIEJO al NUEVO, sin tocar lo demás.
# Versión para Mac / Linux / Git Bash. En Windows usa migrar.ps1 (mismo procedimiento).
#
# Uso:
#   ORIGEN='postgresql://...viejo...' DESTINO='postgresql://...nuevo...' ./migrar.sh
#   (si no las pasas, el script las pide). Usa la cadena "Session pooler" de cada proyecto
#   (botón Connect en Supabase), con la contraseña ya puesta en lugar de [YOUR-PASSWORD].
#
# En el proyecto VIEJO solo LEE. En el NUEVO crea las tablas, funciones, datos, reglas de acceso
# y los usuarios dueños (mismo id y misma contraseña). Guarda todo en ./socaire-migracion-<fecha>/.
# =====================================================================================================
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"

: "${ORIGEN:=}"; : "${DESTINO:=}"
[ -n "$ORIGEN" ]  || { read -r -s -p "Cadena de conexión del proyecto VIEJO (socaire-pedidos): " ORIGEN; echo; }
[ -n "$DESTINO" ] || { read -r -s -p "Cadena de conexión del proyecto NUEVO: " DESTINO; echo; }
[ "$ORIGEN" != "$DESTINO" ] || { echo "ALTO: las dos cadenas son iguales."; exit 1; }
for v in ORIGEN DESTINO; do
  case "${!v}" in *sslmode=*) ;; *\?*) printf -v "$v" '%s&sslmode=require' "${!v}" ;; *) printf -v "$v" '%s?sslmode=require' "${!v}" ;; esac
done
export PGTZ=UTC PGCLIENTENCODING=UTF8

for t in pg_dump pg_restore psql; do command -v $t >/dev/null || { echo "Falta $t (instala PostgreSQL 17, herramientas de línea de comandos)."; exit 1; }; done
MAYOR=$(pg_dump --version | sed -E 's/[^0-9]*([0-9]+).*/\1/')
SERV=$(psql "$ORIGEN" -Atqc "show server_version_num" | cut -c1-2)
[ "$MAYOR" -ge "$SERV" ] || { echo "ALTO: pg_dump $MAYOR es más viejo que el servidor ($SERV). Instala PostgreSQL $SERV o más nuevo."; exit 1; }

CARPETA="$PWD/socaire-migracion-$(date +%Y%m%d-%H%M)"
mkdir -p "$CARPETA"; cd "$CARPETA"
echo "Carpeta de trabajo y respaldo: $CARPETA"

q() { psql "$1" -X -v ON_ERROR_STOP=1 -Atq "${@:2}"; }

echo "== 0. Revisiones de seguridad"
[ "$(q "$ORIGEN" -c "select count(*) from pg_class where relnamespace='public'::regnamespace and relname='cp_productos'")" = 1 ] \
  || { echo "ALTO: el proyecto VIEJO no tiene cp_productos. ¿Cadena equivocada?"; exit 1; }
N=$(q "$DESTINO" -c "select count(*) from pg_class where relnamespace='public'::regnamespace and relname like 'cp\_%'")
[ "$N" = 0 ] || { echo "ALTO: el proyecto NUEVO ya tiene $N objetos cp_. Para reintentar, vacíalo con 02_borrar_objetos_cp.sql (con commit)."; exit 1; }

echo "== 1. Respaldo del proyecto VIEJO (solo lectura)"
pg_dump "$ORIGEN" -Fc --schema-only -n public -f esquema_public.dump
pg_dump "$ORIGEN" -Fc --data-only -t 'public.cp_*' -f datos_cp.dump
pg_dump "$ORIGEN" -Fp --no-owner -t 'public.cp_*' -f respaldo_cp_tablas_legible.sql
q "$ORIGEN" -c "select string_agg(pg_get_functiondef(p.oid), E';\n\n') || ';' from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'cp\_%'" -o respaldo_cp_funciones_legible.sql
q "$ORIGEN" -F '|' -f "$AQUI/01_conteos_y_huellas.sql" -o conteos_viejo.txt

COLS_U="instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  coalesce(confirmation_token,'') as confirmation_token, coalesce(recovery_token,'') as recovery_token,
  coalesce(email_change_token_new,'') as email_change_token_new, coalesce(email_change,'') as email_change,
  last_sign_in_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at"
COLS_I="id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at"
DUENOS="(select user_id from public.cp_duenos)"
q "$ORIGEN" -c "\\copy (select $(echo $COLS_U) from auth.users where id in $DUENOS) to 'auth_usuarios.csv' csv header"
q "$ORIGEN" -c "\\copy (select $COLS_I from auth.identities where user_id in $DUENOS) to 'auth_identidades.csv' csv header"
N_DUENOS=$(($(wc -l < auth_usuarios.csv) - 1))
[ "$N_DUENOS" -ge 1 ] || { echo "ALTO: no encontré dueños (cp_duenos) con usuario de acceso. Sin ellos nadie podría entrar al proyecto nuevo."; exit 1; }
echo "   Dueños a copiar: $N_DUENOS"

echo "== 2. Lista de objetos cp_ a copiar"
pg_restore -l esquema_public.dump > lista_completa.txt
grep -E '^[0-9]+;.* public ((TABLE|FUNCTION|SEQUENCE|VIEW|MATERIALIZED VIEW) )?cp_' lista_completa.txt > lista_cp.txt
echo "   $(wc -l < lista_cp.txt) objetos de Socaire (de $(grep -cE '^[0-9]+;' lista_completa.txt) en el esquema)"

echo "== 3. Proyecto NUEVO: tablas y funciones"
pg_restore --no-owner --exit-on-error --single-transaction --section=pre-data -L lista_cp.txt -d "$DESTINO" esquema_public.dump

echo "== 4. Proyecto NUEVO: dueños (mismo id y contraseña)"
cat > auth_importar.sql <<SQL
\\set ON_ERROR_STOP 1
begin;
create temp table tmp_u as select $(echo $COLS_U) from auth.users limit 0;
\\copy tmp_u from 'auth_usuarios.csv' csv header
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select * from tmp_u on conflict do nothing;
create temp table tmp_i as select $COLS_I from auth.identities limit 0;
\\copy tmp_i from 'auth_identidades.csv' csv header
insert into auth.identities ($COLS_I) select * from tmp_i on conflict do nothing;
commit;
SQL
psql "$DESTINO" -X -q -f auth_importar.sql

echo "== 5. Proyecto NUEVO: datos"
pg_restore --no-owner --exit-on-error --single-transaction -d "$DESTINO" datos_cp.dump

echo "== 6. Proyecto NUEVO: índices, llaves, disparadores, reglas de acceso y permisos"
pg_restore --no-owner --exit-on-error --single-transaction --section=post-data -L lista_cp.txt -d "$DESTINO" esquema_public.dump

echo "== 7. Verificación: conteos y huellas VIEJO vs NUEVO"
q "$DESTINO" -F '|' -f "$AQUI/01_conteos_y_huellas.sql" -o conteos_nuevo.txt
if diff conteos_viejo.txt conteos_nuevo.txt > diferencias.txt; then
  grep '^A. Filas' conteos_nuevo.txt | awk -F'|' '{printf "   %-28s %s filas\n", $2, $3}'
  echo "   Huella global: $(grep '^Z. TOTAL' conteos_nuevo.txt | cut -d'|' -f3)"
  echo "OK: la copia es idéntica. Siguiente paso de la guía: cambiar la app al proyecto nuevo."
else
  echo "DIFERENCIAS (también en diferencias.txt). No cambies la app todavía; manda el archivo a Claude:"
  cat diferencias.txt; exit 2
fi
