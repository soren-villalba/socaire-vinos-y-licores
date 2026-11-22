-- Código único por botella de 16 dígitos (Code 128-C): cuenta (4) + sitio (2) + consecutivo (9) + verificador (1).
-- Solo agrega cosas: columnas nuevas en cp_config, función nueva, y cp_crear_unidades usa el formato nuevo.
-- cp_ean13_interno se queda (por si hay que volver al formato de 13 dígitos).
-- Respaldo previo: _respaldos/base_pre-codigo16_2026-11-10.md

-- 1. Cuenta y sitio en Configuración (Socaire = cuenta 0001, sitio 01)
alter table public.cp_config
  add column if not exists cod_cuenta text not null default '0001',
  add column if not exists cod_sitio  text not null default '01';
alter table public.cp_config drop constraint if exists cp_config_cod_cuenta_check;
alter table public.cp_config add constraint cp_config_cod_cuenta_check check (cod_cuenta ~ '^[0-9]{4}$');
alter table public.cp_config drop constraint if exists cp_config_cod_sitio_check;
alter table public.cp_config add constraint cp_config_cod_sitio_check check (cod_sitio ~ '^[0-9]{2}$');

-- 2. La serie puede ser de 13 (formato viejo) o 16 dígitos (nuevo)
alter table public.cp_unidades drop constraint if exists cp_unidades_serie_check;
alter table public.cp_unidades add constraint cp_unidades_serie_check check (serie ~ '^([0-9]{13}|[0-9]{16})$');

-- 3. Arma el código: mismo verificador GS1 que js/barras.js (de derecha a izquierda, pesos 3, 1, 3, 1…)
create or replace function public.cp_codigo_unico(n bigint)
returns text language plpgsql stable set search_path to 'public' as $$
declare v_cuenta text; v_sitio text; base text; s int := 0; i int; w int := 3;
begin
  select cod_cuenta, cod_sitio into v_cuenta, v_sitio from public.cp_config where id = 1;
  if v_cuenta is null or v_sitio is null then raise exception 'Falta configurar la cuenta y el sitio del código'; end if;
  if n is null or n < 1 or n > 999999999 then raise exception 'Consecutivo fuera de rango'; end if;
  base := v_cuenta || v_sitio || lpad(n::text, 9, '0');
  for i in reverse length(base)..1 loop
    s := s + substr(base, i, 1)::int * w;
    w := 4 - w;
  end loop;
  return base || ((10 - s % 10) % 10)::text;
end $$;

-- 4. Las botellas nuevas salen con el formato de 16 dígitos
create or replace function public.cp_crear_unidades(p_sku text, p_cantidad integer, p_folio text default null, p_lote text default null, p_nota text default null)
returns setof public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if p_cantidad is null or p_cantidad < 1 or p_cantidad > 500 then raise exception 'La cantidad debe estar entre 1 y 500'; end if;
  if not exists (select 1 from public.cp_productos where sku = p_sku) then raise exception 'El producto % no existe', p_sku; end if;
  return query
    insert into public.cp_unidades (serie, sku, folio_compra, lote, nota)
    select public.cp_codigo_unico(nextval('public.cp_unidades_seq')), p_sku, nullif(p_folio,''), nullif(p_lote,''), nullif(p_nota,'')
    from generate_series(1, p_cantidad)
    returning *;
end $$;

-- 5. La única botella de prueba (no impresa) pasa al formato nuevo conservando su consecutivo: 2900000000049 → 0001010000000046
update public.cp_unidades
   set serie = public.cp_codigo_unico(substr(serie, 3, 10)::bigint)
 where serie ~ '^29[0-9]{11}$' and impresa = false;
