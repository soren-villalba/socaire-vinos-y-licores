-- =====================================================================================================
-- INSTALADOR DE BARRA Y COCINA EN UN PROYECTO DE SUPABASE NUEVO Y VACÍO
--
-- Antes: crea tu cuenta en Supabase > Authentication > Users > Add user (con "Auto Confirm User").
-- 1. Cambia el correo de la línea de abajo por el de esa cuenta. Quedará como SUDO principal.
-- 2. Pega todo este archivo en SQL Editor y presiona Run.
--
-- Es todo o nada: si algo falla, no se guarda ningún cambio. No corre en una base que ya tenga Barra o Cocina.
-- Este archivo se arma solo con "node instalador/armar.mjs": no lo edites a mano, salvo el correo al usarlo.
-- =====================================================================================================
begin;

select set_config('socaire.sudo', 'ESCRIBE_AQUI_TU_CORREO', true);

do $$
declare v_correo text := lower(trim(current_setting('socaire.sudo')));
begin
  if exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and (c.relname like 'cp\_%' or c.relname like 'coc\_%')) then
    raise exception 'Este proyecto ya tiene Barra o Cocina. El instalador es solo para un proyecto vacío. No se cambió nada.';
  end if;
  if v_correo not like '%@%' then
    raise exception 'Falta tu correo: cambia ESCRIBE_AQUI_TU_CORREO al inicio del archivo. No se cambió nada.';
  end if;
  if not exists (select 1 from auth.users where lower(email) = v_correo and email_confirmed_at is not null) then
    raise exception 'No hay una cuenta confirmada con el correo %. Créala en Authentication > Users > Add user, con Auto Confirm User. No se cambió nada.', v_correo;
  end if;
end $$;

-- ########## base inicial de Barra ##########
-- Tablas y funciones con las que nació Barra (antes del 10/11/2026). Se crearon directo en Supabase y no tenían archivo: esto es una
-- reconstrucción comparada el 31/12/2026 contra la base real con instalador/estructura.sql: tablas, llaves, índices, políticas y funciones iguales.
-- Diferencias a propósito: el nombre de empresa por defecto, y que sin sesión no hay ningún permiso (en la real los detiene la seguridad por fila).
-- Solo la usa el instalador. NO ejecutar en una base que ya existe.

create table public.cp_duenos (
  user_id uuid primary key references auth.users(id) on delete cascade,
  creado timestamptz not null default now()
);
CREATE OR REPLACE FUNCTION public.cp_es_dueno()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.cp_duenos where user_id = auth.uid());
$function$;

create table public.cp_config (
  id integer primary key default 1 check (id = 1),
  iva_tasa numeric not null default 0.16,
  sumar_iva boolean not null default false,
  sumar_ieps boolean not null default false,
  margen numeric not null default 0.10,
  tolerancia numeric not null default 0.005,
  alerta_salto numeric not null default 0.20,
  dias_promedio integer not null default 30,
  umbral_comprar numeric not null default 0.03,
  umbral_caro numeric not null default 0.03,
  min_registros integer not null default 5,
  empresa text not null default 'GRUPO 10 RODUC',
  subtitulo text not null default 'Vinos y licores',
  atiende text not null default '',
  cot_vigencia_dias integer not null default 3,
  cot_sumar_iva boolean not null default true,
  cot_folio_prefijo text not null default 'COT-',
  cot_folio_siguiente integer not null default 1,
  cot_folio_digitos integer not null default 3,
  cot_notas text not null default 'Precios en pesos mexicanos (MXN). Los precios del proveedor cambian a diario, por lo que esta cotización es válida únicamente hasta la fecha indicada y está sujeta a disponibilidad de existencias.',
  cap_usar_importe boolean not null default true,
  cap_incluir_dudosos boolean not null default true,
  actualizado timestamptz not null default now()
);
create table public.cp_ieps_tramos (
  id bigint generated always as identity primary key,
  grado_desde numeric not null unique,
  tasa numeric not null,
  rango text not null default ''
);
create table public.cp_categorias (
  nombre text primary key,
  orden integer not null default 0
);
create table public.cp_palabras_categoria (
  id bigint generated always as identity primary key,
  palabra text not null,
  categoria text not null,
  orden integer not null default 0
);

create table public.cp_productos (
  sku text primary key,
  producto text not null,
  categoria text not null default 'Otro',
  marca text,
  presentacion_ml numeric,
  grado_alc numeric,
  precio_ref_con_iva numeric,
  fecha_ref date,
  stock_min numeric,
  stock_max numeric,
  notas text,
  codigo_proveedor text,
  palabra_distintiva text,
  orden bigint generated always as identity,
  creado timestamptz not null default now()
);
create table public.cp_cargas (
  id bigint generated always as identity primary key,
  fecha date not null,
  folio text,
  archivo text,
  subtotal_pdf numeric,
  n_precios integer not null default 0,
  n_compras integer not null default 0,
  estatus_compras text,
  creado timestamptz not null default now()
);
create table public.cp_historial (
  id bigint generated always as identity primary key,
  fecha date not null,
  sku text not null references public.cp_productos(sku) on update cascade on delete restrict,
  precio numeric not null check (precio > 0),
  carga_id bigint references public.cp_cargas(id) on delete set null,
  creado timestamptz not null default now(),
  unique (sku, fecha)
);
create table public.cp_compras (
  id bigint generated always as identity primary key,
  fecha date not null,
  sku text not null references public.cp_productos(sku) on update cascade on delete restrict,
  cantidad numeric not null check (cantidad > 0),
  precio_lista numeric not null check (precio_lista >= 0),
  proveedor_factura text,
  estatus text not null default 'Recibido' check (estatus in ('Recibido', 'Por surtir')),
  carga_id bigint references public.cp_cargas(id) on delete set null,
  creado timestamptz not null default now()
);
create table public.cp_ventas (
  id bigint generated always as identity primary key,
  fecha date not null,
  sku text not null references public.cp_productos(sku) on update cascade on delete restrict,
  cantidad numeric not null check (cantidad > 0),
  precio_unit numeric not null check (precio_unit >= 0),
  cliente_folio text,
  creado timestamptz not null default now()
);
create table public.cp_lista_precios (
  id bigint generated always as identity primary key,
  grupo text,
  descripcion text not null,
  tipo text,
  precio_sin_iva numeric,
  precio_con_iva numeric,
  sku text references public.cp_productos(sku) on update cascade on delete set null,
  enlace text
);
create table public.cp_cotizaciones (
  id bigint generated always as identity primary key,
  folio text not null unique,
  fecha date not null default current_date,
  cliente text,
  contacto text,
  entrega text,
  forma_pago text default 'A convenir',
  vigencia_dias integer not null default 3,
  sumar_iva boolean not null default true,
  iva_tasa numeric not null default 0.16,
  notas text,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create table public.cp_cotizacion_items (
  id bigint generated always as identity primary key,
  cotizacion_id bigint not null references public.cp_cotizaciones(id) on delete cascade,
  orden integer not null default 0,
  sku text,
  producto text not null,
  marca text,
  cantidad numeric not null default 1,
  precio_unit numeric not null default 0,
  descuento numeric not null default 0,
  precio_manual boolean not null default false
);
create index cp_cot_items_cot on public.cp_cotizacion_items (cotizacion_id);

create table public.cp_codigos (
  id bigint generated always as identity primary key,
  sku text not null references public.cp_productos(sku) on update cascade on delete cascade,
  codigo text not null constraint cp_codigos_codigo_unico unique constraint cp_codigos_codigo_limpio check (codigo = btrim(codigo) and length(codigo) > 0),
  tipo text not null default 'botella' check (tipo in ('botella', 'caja')),
  unidades numeric not null default 1 check (unidades > 0),
  creado timestamptz not null default now()
);
create table public.cp_ajustes (
  id bigint generated always as identity primary key,
  fecha date not null default current_date,
  sku text not null references public.cp_productos(sku) on update cascade on delete restrict,
  cantidad numeric not null check (cantidad <> 0),
  tipo text not null check (tipo in ('conteo', 'merma', 'muestra', 'correccion')),
  motivo text,
  lote text,
  creado timestamptz not null default now()
);
-- sku y venta_id sin llave: restaurar un respaldo borra y vuelve a crear productos y ventas, y las botellas no se tocan.
create table public.cp_unidades (
  id bigint generated always as identity primary key,
  serie text not null unique,
  sku text not null,
  estado text not null default 'en_almacen',
  fecha_alta date not null default current_date,
  folio_compra text,
  lote text,
  impresa boolean not null default false,
  fecha_venta date,
  cliente_folio text,
  precio_venta numeric,
  venta_id bigint,
  nota text,
  creado timestamptz not null default now()
);
create sequence public.cp_unidades_seq;
create index cp_historial_sku_fecha on public.cp_historial (sku, fecha);
create index cp_compras_sku on public.cp_compras (sku, fecha, id);
create index cp_ventas_sku on public.cp_ventas (sku, fecha, id);
create index cp_codigos_sku_idx on public.cp_codigos (sku);
create index cp_ajustes_sku_idx on public.cp_ajustes (sku);
create index cp_ajustes_lote_idx on public.cp_ajustes (lote);
create index cp_unidades_sku_idx on public.cp_unidades (sku, estado);

-- Formato anterior de 13 dígitos, por si la pistola falla con el de 16.
create function public.cp_ean13_interno(n bigint) returns text language plpgsql immutable set search_path to 'public' as $$
declare base text := '29' || lpad(n::text, 10, '0'); s int := 0; i int;
begin
  for i in 1..12 loop s := s + substr(base, i, 1)::int * case when i % 2 = 1 then 1 else 3 end; end loop;
  return base || ((10 - s % 10) % 10)::text;
end $$;

-- Captura del día. p = { fecha, folio, archivo, subtotal_pdf, estatus, nuevos: [producto], precios: [{ sku, precio }], compras: [{ sku, cantidad, precio_lista }] }
CREATE OR REPLACE FUNCTION public.cp_cargar_dia(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_carga bigint; v_np int := 0; v_nc int := 0; v_nn int := 0;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if (p->>'fecha') is null then raise exception 'Falta la fecha de la lista'; end if;

  insert into cp_productos (sku, producto, categoria, marca, presentacion_ml)
  select x->>'sku', x->>'producto', coalesce(nullif(x->>'categoria',''),'Otro'), nullif(x->>'marca',''), nullif(x->>'presentacion_ml','')::numeric
  from jsonb_array_elements(coalesce(p->'nuevos','[]'::jsonb)) x
  on conflict (sku) do nothing;
  get diagnostics v_nn = row_count;

  insert into cp_cargas (fecha, folio, archivo, subtotal_pdf, estatus_compras)
  values ((p->>'fecha')::date, p->>'folio', p->>'archivo', nullif(p->>'subtotal_pdf','')::numeric, p->>'estatus')
  returning id into v_carga;

  insert into cp_historial (fecha, sku, precio, carga_id)
  select (p->>'fecha')::date, x->>'sku', (x->>'precio')::numeric, v_carga
  from jsonb_array_elements(coalesce(p->'precios','[]'::jsonb)) x
  on conflict (sku, fecha) do nothing;
  get diagnostics v_np = row_count;

  insert into cp_compras (fecha, sku, cantidad, precio_lista, proveedor_factura, estatus, carga_id)
  select (p->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_lista')::numeric,
         p->>'folio', coalesce(p->>'estatus','Recibido'), v_carga
  from jsonb_array_elements(coalesce(p->'compras','[]'::jsonb)) x;
  get diagnostics v_nc = row_count;

  update cp_cargas set n_precios = v_np, n_compras = v_nc where id = v_carga;
  return jsonb_build_object('carga_id', v_carga, 'precios', v_np, 'compras', v_nc, 'nuevos', v_nn);
end $function$;

CREATE OR REPLACE FUNCTION public.cp_siguiente_folio()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare c cp_config; f text;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into c from cp_config where id = 1 for update;
  loop
    f := c.cot_folio_prefijo || lpad(c.cot_folio_siguiente::text, c.cot_folio_digitos, '0');
    c.cot_folio_siguiente := c.cot_folio_siguiente + 1;
    exit when not exists (select 1 from cp_cotizaciones where folio = f);
  end loop;
  update cp_config set cot_folio_siguiente = c.cot_folio_siguiente where id = 1;
  return f;
end $function$;

-- ---------- Seguridad por fila: solo Control de precios ----------
do $$
declare t text;
begin
  foreach t in array array['config','ieps_tramos','categorias','palabras_categoria','productos','cargas','historial','compras','ventas','lista_precios','cotizaciones','cotizacion_items','codigos','ajustes','unidades'] loop
    execute format('alter table public.cp_%s enable row level security', t);
    execute format('create policy cp_%1$s_dueno on public.cp_%1$s for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno())', t);
  end loop;
end $$;
alter table public.cp_duenos enable row level security;  -- cada quien ve solo su renglón; se cambia con las funciones de Usuarios
create policy cp_duenos_ver_propio on public.cp_duenos for select to authenticated using (user_id = auth.uid());

-- ---------- Configuración inicial (sin datos de nadie) ----------
insert into public.cp_config (id, cot_sumar_iva) values (1, false);
insert into public.cp_ieps_tramos (grado_desde, tasa, rango) values (0, 0.265, 'Hasta 14° GL'), (14.01, 0.30, 'Más de 14° y hasta 20° GL'), (20.01, 0.53, 'Más de 20° GL');
insert into public.cp_categorias (nombre, orden)
select n, o from unnest(array['Vino tinto','Vino blanco','Vino rosado','Espumoso','Tequila','Mezcal','Whisky','Ron','Vodka','Ginebra','Licor','Licor de crema','Aperitivo','Brandy / Cognac','Cerveza','Otro']) with ordinality as t(n, o);
insert into public.cp_palabras_categoria (palabra, categoria, orden) values
  ('TEQUILA', 'Tequila', 1), ('MEZCAL', 'Mezcal', 2), ('WHISKY', 'Whisky', 3), ('WHISKEY', 'Whisky', 4), ('BOURBON', 'Whisky', 5), ('SCOTCH', 'Whisky', 6),
  (' RON ', 'Ron', 7), ('VODKA', 'Vodka', 8), ('GINEBRA', 'Ginebra', 9), (' GIN ', 'Ginebra', 10), ('COGNAC', 'Brandy / Cognac', 11), ('BRANDY', 'Brandy / Cognac', 12),
  ('VINO TINTO', 'Vino tinto', 13), ('VINO BLANCO', 'Vino blanco', 14), ('VINO ROSADO', 'Vino rosado', 15), ('CHAMPAGNE', 'Espumoso', 16), ('ESPUMOSO', 'Espumoso', 17),
  ('PROSECCO', 'Espumoso', 18), ('CERVEZA', 'Cerveza', 19), ('LICOR', 'Licor', 20);

-- Quien instala: Control de precios. La última parte del instalador lo nombra SUDO principal.
insert into public.cp_duenos (user_id) select id from auth.users where lower(email) = lower(trim(current_setting('socaire.sudo'))) and email_confirmed_at is not null;

-- ########## 2026-11-10_codigo_unico_16_digitos.sql ##########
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

-- ########## 2026-11-10_bitacora_por_botella.sql ##########
-- Bitácora por botella (paso A2): cada movimiento de una botella con código único queda anotado y no se puede
-- editar ni borrar. Solo agrega cosas; no cambia datos existentes salvo anotar el "alta" de las botellas que ya hay.
-- Las anotaciones de alta, impresión, venta, merma y muestra las escribe la base sola (disparador en cp_unidades),
-- en la misma operación que el cambio: si el cambio se guarda, la anotación también; si falla, ninguno.
-- Conteo (vista / no encontrada) la escribe la pantalla de Conteo físico.
-- Espacio reservado para fases siguientes: traspasos (desde/hacia), apertura y lectura de peso (peso_g, evidencia_url).

create table if not exists public.cp_unidad_movs (
  id            bigint generated always as identity primary key,
  unidad_id     bigint not null references public.cp_unidades(id) on delete restrict,
  serie         text not null,
  sku           text not null,
  tipo          text not null check (tipo in ('alta','impresion','venta','venta_deshecha','merma','muestra','conteo','no_encontrada',
                                              'traspaso_enviado','traspaso_recibido','apertura','lectura_peso','correccion')),
  fecha         date not null default current_date,
  creado        timestamptz not null default now(),
  usuario       uuid default auth.uid(),
  desde         text,             -- ubicación de origen (sitio), o null
  hacia         text,             -- ubicación de destino (sitio o 'cliente'), o null
  documento     text,             -- folio de pedido, venta, conteo o traspaso
  venta_id      bigint,
  cliente       text,
  precio        numeric,
  peso_g        numeric check (peso_g is null or peso_g > 0),
  evidencia_url text,
  nota          text
);
create index if not exists cp_unidad_movs_unidad_idx on public.cp_unidad_movs (unidad_id, creado);

-- Seguridad: solo el dueño ve y anota; nadie edita ni borra (no hay política de update/delete y además un disparador lo impide).
alter table public.cp_unidad_movs enable row level security;
drop policy if exists cp_unidad_movs_ver on public.cp_unidad_movs;
create policy cp_unidad_movs_ver on public.cp_unidad_movs for select to authenticated using (public.cp_es_dueno());
drop policy if exists cp_unidad_movs_anotar on public.cp_unidad_movs;
create policy cp_unidad_movs_anotar on public.cp_unidad_movs for insert to authenticated with check (public.cp_es_dueno());

create or replace function public.cp_unidad_movs_inmutable()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  raise exception 'La bitácora de botellas no se puede modificar ni borrar';
end $$;
drop trigger if exists cp_unidad_movs_inmutable on public.cp_unidad_movs;
create trigger cp_unidad_movs_inmutable before update or delete on public.cp_unidad_movs
  for each row execute function public.cp_unidad_movs_inmutable();

-- Anotación automática al crear o cambiar una botella
create or replace function public.cp_unidades_bitacora()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_sitio text;
begin
  select cod_sitio into v_sitio from public.cp_config where id = 1;
  if tg_op = 'INSERT' then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, hacia, documento, nota)
    values (new.id, new.serie, new.sku, 'alta', new.fecha_alta, v_sitio, new.folio_compra, new.nota);
    return new;
  end if;

  if new.serie is distinct from old.serie or new.sku is distinct from old.sku then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
    values (new.id, new.serie, new.sku, 'correccion',
            concat_ws('; ', case when new.serie is distinct from old.serie then 'Código cambiado de ' || old.serie || ' a ' || new.serie end,
                            case when new.sku is distinct from old.sku then 'Producto cambiado de ' || old.sku || ' a ' || new.sku end));
  end if;

  if new.impresa and not old.impresa then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde)
    values (new.id, new.serie, new.sku, 'impresion', v_sitio);
  end if;

  if new.estado is distinct from old.estado then
    if new.estado = 'vendida' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, desde, hacia, documento, venta_id, cliente, precio)
      values (new.id, new.serie, new.sku, 'venta', coalesce(new.fecha_venta, current_date), v_sitio, 'cliente',
              case when new.venta_id is not null then 'Venta ' || new.venta_id end, new.venta_id, new.cliente_folio, new.precio_venta);
    elsif old.estado = 'vendida' and new.estado = 'en_almacen' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, venta_id, cliente, precio, nota)
      values (new.id, new.serie, new.sku, 'venta_deshecha', 'cliente', v_sitio,
              case when old.venta_id is not null then 'Venta ' || old.venta_id end, old.venta_id, old.cliente_folio, old.precio_venta, new.nota);
    elsif new.estado in ('merma', 'muestra') then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, nota)
      values (new.id, new.serie, new.sku, new.estado, v_sitio, new.nota);
    else
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
      values (new.id, new.serie, new.sku, 'correccion', 'Estado cambiado de ' || old.estado || ' a ' || new.estado);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists cp_unidades_bitacora on public.cp_unidades;
create trigger cp_unidades_bitacora after insert or update on public.cp_unidades
  for each row execute function public.cp_unidades_bitacora();

-- Las botellas que ya existen reciben su anotación de alta (solo si aún no tienen ninguna)
insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, usuario, hacia, documento, nota)
select u.id, u.serie, u.sku, 'alta', u.fecha_alta, u.creado, null, (select cod_sitio from public.cp_config where id = 1), u.folio_compra, u.nota
from public.cp_unidades u
where not exists (select 1 from public.cp_unidad_movs m where m.unidad_id = u.id);

-- Aplicado aparte (migración cp_bitacora_revocar_rpc): las funciones de disparador no se pueden llamar desde la API.
revoke execute on function public.cp_unidades_bitacora() from public, anon, authenticated;
revoke execute on function public.cp_unidad_movs_inmutable() from public, anon, authenticated;

-- ########## 2026-11-10_salida_con_etiquetas.sql ##########
-- Paso A3: etiquetar al vender. Registra una salida (Surtir) en UNA sola operación:
--   1. una venta (cp_ventas) por producto,
--   2. las botellas escaneadas que ya tenían código único pasan a "vendida" con esa venta,
--   3. (si p.etiquetar) las botellas sin código (EAN de fábrica, caja o cantidad tecleada) reciben un código nuevo
--      y quedan vendidas en la misma venta, listas para imprimir su etiqueta.
-- Si algo falla (botella ya vendida, producto inexistente, etc.), no se guarda nada.
-- La bitácora (cp_unidad_movs) se llena sola por el disparador: alta + venta para las nuevas, venta para las que ya tenían código.
--
-- p = { fecha: 'AAAA-MM-DD', cliente: 'texto', etiquetar: true|false,
--       renglones: [ { sku, cantidad, precio, unidades: [ids de cp_unidades escaneadas] } ] }
-- Regresa { ventas: [filas de cp_ventas], unidades: [filas de cp_unidades vendidas en esta salida] }

create or replace function public.cp_registrar_salida(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  r jsonb; v_sku text; v_cant numeric; v_precio numeric; v_ids bigint[]; v_venta bigint; v_n int; v_nuevas int;
  v_fecha date := coalesce(nullif(p->>'fecha','')::date, current_date);
  v_cliente text := nullif(trim(p->>'cliente'), '');
  v_etiquetar boolean := coalesce((p->>'etiquetar')::boolean, false);
  v_ventas bigint[] := '{}'; v_todas bigint[] := '{}'; v_total_nuevas int := 0; v_malas text;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if v_cliente is null then raise exception 'Escribe el cliente o folio del pedido'; end if;
  if jsonb_typeof(p->'renglones') is distinct from 'array' or jsonb_array_length(p->'renglones') = 0 then raise exception 'La salida no tiene productos'; end if;

  for r in select x from jsonb_array_elements(p->'renglones') x loop
    v_sku := r->>'sku';
    v_cant := (r->>'cantidad')::numeric;
    v_precio := (r->>'precio')::numeric;
    v_ids := coalesce((select array_agg(distinct (e)::bigint) from jsonb_array_elements_text(coalesce(r->'unidades','[]')) e), '{}');
    if not exists (select 1 from cp_productos where sku = v_sku) then raise exception 'El producto % no existe', v_sku; end if;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad inválida en %', v_sku; end if;
    if v_precio is null or v_precio < 0 then raise exception 'Falta el precio de %', v_sku; end if;
    if cardinality(v_ids) > v_cant then raise exception 'Hay más botellas escaneadas (%) que cantidad surtida (%) de %', cardinality(v_ids), v_cant, v_sku; end if;

    -- Las botellas con código deben ser de ese producto y estar en almacén (se bloquean para que nadie las venda a la vez)
    perform 1 from cp_unidades where id = any(v_ids) for update;
    select string_agg(serie || ' (' || estado || ')', ', ') into v_malas
      from cp_unidades where id = any(v_ids) and (sku <> v_sku or estado <> 'en_almacen');
    if v_malas is not null then raise exception 'Estas botellas no se pueden surtir: %', v_malas; end if;
    if (select count(*) from cp_unidades where id = any(v_ids)) <> cardinality(v_ids) then raise exception 'Alguna botella escaneada ya no existe'; end if;

    insert into cp_ventas (fecha, sku, cantidad, precio_unit, cliente_folio)
    values (v_fecha, v_sku, v_cant, v_precio, v_cliente) returning id into v_venta;
    v_ventas := v_ventas || v_venta;

    -- Botellas sin código: se les crea uno (solo botellas completas)
    v_nuevas := case when v_etiquetar then greatest(floor(v_cant)::int - cardinality(v_ids), 0) else 0 end;
    v_total_nuevas := v_total_nuevas + v_nuevas;
    if v_total_nuevas > 500 then raise exception 'Son más de 500 etiquetas nuevas en una salida; divídela en partes'; end if;
    if v_nuevas > 0 then
      with nuevas as (
        insert into cp_unidades (serie, sku, nota)
        select cp_codigo_unico(nextval('cp_unidades_seq')), v_sku, 'Etiquetada al vender'
        from generate_series(1, v_nuevas)
        returning id)
      select v_ids || coalesce(array_agg(id), '{}') into v_ids from nuevas;
    end if;

    update cp_unidades set estado = 'vendida', fecha_venta = v_fecha, cliente_folio = v_cliente, precio_venta = v_precio, venta_id = v_venta
     where id = any(v_ids);
    v_todas := v_todas || v_ids;
  end loop;

  return jsonb_build_object(
    'ventas', coalesce((select jsonb_agg(to_jsonb(v) order by v.id) from cp_ventas v where v.id = any(v_ventas)), '[]'),
    'unidades', coalesce((select jsonb_agg(to_jsonb(u) order by u.id) from cp_unidades u where u.id = any(v_todas)), '[]'));
end $$;
revoke execute on function public.cp_registrar_salida(jsonb) from public, anon;
grant execute on function public.cp_registrar_salida(jsonb) to authenticated;

-- ########## 2026-11-10_A4_respaldo_deshacer_merma.sql ##########
-- Paso A4 (2026-11-10):
--  1. Deshacer la venta de UNA botella (cp_deshacer_venta_botella): regresa al almacén y la venta baja en 1 botella.
--  2. Merma o muestra de UNA botella (cp_baja_botella): la botella cambia de estado y se registra el ajuste de existencia.
--  3. Si se borra una venta completa en Ventas, sus botellas regresan solas al almacén (con anotación en la bitácora).
--     No se puede bajar la cantidad de una venta por debajo de las botellas con código que tiene, ni cambiarle el producto.
--  4. Restaurar respaldo (cp_reemplazar_todo): conserva el número de cada venta (para que las botellas sigan ligadas a ella),
--     y las botellas con código y su bitácora NUNCA se borran: solo se agregan las del respaldo que falten.
--     Si el respaldo no trae hojas de códigos o ajustes (respaldos viejos), se conservan los actuales
--     (antes fallaba por la llave de ajustes→productos y borraba los códigos en cascada).
-- Respaldo de lo anterior: _respaldos/base_pre-A4_2026-11-10.sql
-- Variables de sesión (solo dentro de la operación): cp.restaurando = 'on' apaga las anotaciones automáticas durante una
-- restauración; cp.motivo lleva el motivo escrito por el usuario a la anotación.

-- ---------- Bitácora automática: respeta restauración y motivo ----------
create or replace function public.cp_unidades_bitacora()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_sitio text; v_motivo text := nullif(current_setting('cp.motivo', true), '');
begin
  if current_setting('cp.restaurando', true) = 'on' then return new; end if;
  select cod_sitio into v_sitio from public.cp_config where id = 1;
  if tg_op = 'INSERT' then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, hacia, documento, nota)
    values (new.id, new.serie, new.sku, 'alta', new.fecha_alta, v_sitio, new.folio_compra, new.nota);
    return new;
  end if;

  if new.serie is distinct from old.serie or new.sku is distinct from old.sku then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
    values (new.id, new.serie, new.sku, 'correccion',
            concat_ws('; ', case when new.serie is distinct from old.serie then 'Código cambiado de ' || old.serie || ' a ' || new.serie end,
                            case when new.sku is distinct from old.sku then 'Producto cambiado de ' || old.sku || ' a ' || new.sku end, v_motivo));
  end if;

  if new.impresa and not old.impresa then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde)
    values (new.id, new.serie, new.sku, 'impresion', v_sitio);
  end if;

  if new.estado is distinct from old.estado then
    if new.estado = 'vendida' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, desde, hacia, documento, venta_id, cliente, precio, nota)
      values (new.id, new.serie, new.sku, 'venta', coalesce(new.fecha_venta, current_date), v_sitio, 'cliente',
              case when new.venta_id is not null then 'Venta ' || new.venta_id end, new.venta_id, new.cliente_folio, new.precio_venta, v_motivo);
    elsif old.estado = 'vendida' and new.estado = 'en_almacen' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, venta_id, cliente, precio, nota)
      values (new.id, new.serie, new.sku, 'venta_deshecha', 'cliente', v_sitio,
              case when old.venta_id is not null then 'Venta ' || old.venta_id end, old.venta_id, old.cliente_folio, old.precio_venta, v_motivo);
    elsif new.estado in ('merma', 'muestra') then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, nota)
      values (new.id, new.serie, new.sku, new.estado, v_sitio, v_motivo);
    else
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
      values (new.id, new.serie, new.sku, 'correccion', concat_ws('; ', 'Estado cambiado de ' || old.estado || ' a ' || new.estado, v_motivo));
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.cp_unidades_bitacora() from public, anon, authenticated;

-- ---------- Ventas con botellas: borrar una venta regresa sus botellas; no se puede dejar con menos de las que tiene ----------
create or replace function public.cp_ventas_botellas()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_n int;
begin
  if current_setting('cp.restaurando', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from cp_unidades where venta_id = old.id and estado = 'vendida') then
      perform set_config('cp.motivo', coalesce(nullif(current_setting('cp.motivo', true), ''), 'Se borró la venta ' || old.id || ' en Ventas'), true);
      update cp_unidades set estado = 'en_almacen', fecha_venta = null, cliente_folio = null, precio_venta = null, venta_id = null
       where venta_id = old.id and estado = 'vendida';
    end if;
    return old;
  end if;
  select count(*) into v_n from cp_unidades where venta_id = old.id and estado = 'vendida';
  if v_n > 0 and new.sku is distinct from old.sku then
    raise exception 'Esta venta tiene % botellas con código; no se le puede cambiar el producto. Deshaz primero la venta de esas botellas o borra la venta.', v_n;
  end if;
  if v_n > 0 and new.cantidad < v_n then
    raise exception 'Esta venta tiene % botellas con código; la cantidad no puede ser menor. Deshaz primero la venta de las botellas que regresaron.', v_n;
  end if;
  return new;
end $$;
revoke execute on function public.cp_ventas_botellas() from public, anon, authenticated;
drop trigger if exists cp_ventas_botellas_upd on public.cp_ventas;
create trigger cp_ventas_botellas_upd before update on public.cp_ventas for each row execute function public.cp_ventas_botellas();
drop trigger if exists cp_ventas_botellas_del on public.cp_ventas;
create trigger cp_ventas_botellas_del after delete on public.cp_ventas for each row execute function public.cp_ventas_botellas();

-- ---------- Deshacer la venta de una botella ----------
create or replace function public.cp_deshacer_venta_botella(p_unidad bigint, p_motivo text default null)
returns public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
declare u public.cp_unidades; v public.cp_ventas; v_venta bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into u from cp_unidades where id = p_unidad for update;
  if not found then raise exception 'La botella no existe'; end if;
  if u.estado <> 'vendida' then raise exception 'La botella % no está vendida (está %)', u.serie, u.estado; end if;
  v_venta := u.venta_id;
  perform set_config('cp.motivo', coalesce(nullif(trim(p_motivo), ''), 'Venta deshecha'), true);
  update cp_unidades set estado = 'en_almacen', fecha_venta = null, cliente_folio = null, precio_venta = null, venta_id = null
   where id = p_unidad returning * into u;
  -- La venta baja en 1 botella; si era la única, se borra
  if v_venta is not null then
    select * into v from cp_ventas where id = v_venta for update;
    if found then
      if v.cantidad > 1 then update cp_ventas set cantidad = cantidad - 1 where id = v.id;
      else delete from cp_ventas where id = v.id; end if;
    end if;
  end if;
  perform set_config('cp.motivo', '', true);
  return u;
end $$;
revoke execute on function public.cp_deshacer_venta_botella(bigint, text) from public, anon;
grant execute on function public.cp_deshacer_venta_botella(bigint, text) to authenticated;

-- ---------- Merma o muestra de una botella ----------
create or replace function public.cp_baja_botella(p_unidad bigint, p_tipo text, p_motivo text default null)
returns public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
declare u public.cp_unidades;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if p_tipo not in ('merma', 'muestra') then raise exception 'Tipo inválido: %', p_tipo; end if;
  select * into u from cp_unidades where id = p_unidad for update;
  if not found then raise exception 'La botella no existe'; end if;
  if u.estado <> 'en_almacen' then raise exception 'La botella % no está en almacén (está %)', u.serie, u.estado; end if;
  perform set_config('cp.motivo', trim(coalesce(p_motivo, '')), true);
  update cp_unidades set estado = p_tipo where id = p_unidad returning * into u;
  insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote)
  values (current_date, u.sku, -1, p_tipo, coalesce(nullif(trim(p_motivo), ''), initcap(p_tipo) || ' de botella'), u.serie);
  perform set_config('cp.motivo', '', true);
  return u;
end $$;
revoke execute on function public.cp_baja_botella(bigint, text, text) from public, anon;
grant execute on function public.cp_baja_botella(bigint, text, text) to authenticated;

-- ---------- Restaurar respaldo ----------
create or replace function public.cp_reemplazar_todo(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare cot jsonb; v_cot bigint; v_agregadas int := 0; v_movs int := 0; v_series text[] := '{}'; v_huerfanas int;
  v_cod_prev jsonb; v_aju_prev jsonb; v_perdidos int := 0;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  perform set_config('cp.restaurando', 'on', true);
  -- Respaldos viejos sin hojas de códigos o ajustes: se conservan los actuales (se guardan aquí y se vuelven a poner)
  if not p ? 'codigos' then v_cod_prev := (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from cp_codigos c); end if;
  if not p ? 'ajustes' then v_aju_prev := (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from cp_ajustes a); end if;

  delete from cp_cotizacion_items where true;
  delete from cp_cotizaciones where true;
  delete from cp_lista_precios where true;
  delete from cp_ventas where true;
  delete from cp_compras where true;
  delete from cp_historial where true;
  delete from cp_cargas where true;
  delete from cp_codigos where true;
  delete from cp_ajustes where true;
  delete from cp_productos where true;  -- después de códigos y ajustes (tienen llave hacia productos)
  delete from cp_palabras_categoria where true;
  delete from cp_categorias where true;
  delete from cp_ieps_tramos where true;

  if p ? 'config' then
    update cp_config c set
      iva_tasa = coalesce((p->'config'->>'iva_tasa')::numeric, c.iva_tasa),
      sumar_iva = coalesce((p->'config'->>'sumar_iva')::boolean, c.sumar_iva),
      sumar_ieps = coalesce((p->'config'->>'sumar_ieps')::boolean, c.sumar_ieps),
      margen = coalesce((p->'config'->>'margen')::numeric, c.margen),
      tolerancia = coalesce((p->'config'->>'tolerancia')::numeric, c.tolerancia),
      alerta_salto = coalesce((p->'config'->>'alerta_salto')::numeric, c.alerta_salto),
      dias_promedio = coalesce((p->'config'->>'dias_promedio')::int, c.dias_promedio),
      umbral_comprar = coalesce((p->'config'->>'umbral_comprar')::numeric, c.umbral_comprar),
      umbral_caro = coalesce((p->'config'->>'umbral_caro')::numeric, c.umbral_caro),
      min_registros = coalesce((p->'config'->>'min_registros')::int, c.min_registros),
      empresa = coalesce(p->'config'->>'empresa', c.empresa),
      subtitulo = coalesce(p->'config'->>'subtitulo', c.subtitulo),
      atiende = coalesce(p->'config'->>'atiende', c.atiende),
      cot_vigencia_dias = coalesce((p->'config'->>'cot_vigencia_dias')::int, c.cot_vigencia_dias),
      cot_sumar_iva = coalesce((p->'config'->>'cot_sumar_iva')::boolean, c.cot_sumar_iva),
      cot_folio_prefijo = coalesce(p->'config'->>'cot_folio_prefijo', c.cot_folio_prefijo),
      cot_folio_siguiente = coalesce((p->'config'->>'cot_folio_siguiente')::int, c.cot_folio_siguiente),
      cot_folio_digitos = coalesce((p->'config'->>'cot_folio_digitos')::int, c.cot_folio_digitos),
      cot_notas = coalesce(p->'config'->>'cot_notas', c.cot_notas),
      cod_cuenta = coalesce(nullif(p->'config'->>'cod_cuenta', ''), c.cod_cuenta),
      cod_sitio = coalesce(nullif(p->'config'->>'cod_sitio', ''), c.cod_sitio),
      actualizado = now()
    where id = 1;
  end if;

  insert into cp_ieps_tramos (grado_desde, tasa, rango)
  select (x->>'grado_desde')::numeric, (x->>'tasa')::numeric, coalesce(x->>'rango','') from jsonb_array_elements(coalesce(p->'ieps_tramos','[]')) x;
  insert into cp_categorias (nombre, orden)
  select x->>'nombre', coalesce((x->>'orden')::int,0) from jsonb_array_elements(coalesce(p->'categorias','[]')) x;
  insert into cp_palabras_categoria (palabra, categoria, orden)
  select x->>'palabra', x->>'categoria', coalesce((x->>'orden')::int,0) from jsonb_array_elements(coalesce(p->'palabras_categoria','[]')) x;

  insert into cp_productos (sku, producto, categoria, marca, presentacion_ml, grado_alc, precio_ref_con_iva, fecha_ref, stock_min, stock_max, notas, codigo_proveedor, palabra_distintiva)
  select x->>'sku', x->>'producto', coalesce(nullif(x->>'categoria',''),'Otro'), nullif(x->>'marca',''),
    nullif(x->>'presentacion_ml','')::numeric, nullif(x->>'grado_alc','')::numeric, nullif(x->>'precio_ref_con_iva','')::numeric,
    nullif(x->>'fecha_ref','')::date, nullif(x->>'stock_min','')::numeric, nullif(x->>'stock_max','')::numeric,
    nullif(x->>'notas',''), nullif(x->>'codigo_proveedor',''), nullif(x->>'palabra_distintiva','')
  from jsonb_array_elements(coalesce(p->'productos','[]')) with ordinality as t(x, n) order by n;

  insert into cp_historial (fecha, sku, precio)
  select (x->>'fecha')::date, x->>'sku', (x->>'precio')::numeric from jsonb_array_elements(coalesce(p->'historial','[]')) x
  on conflict (sku, fecha) do nothing;

  insert into cp_compras (fecha, sku, cantidad, precio_lista, proveedor_factura, estatus)
  select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_lista')::numeric, nullif(x->>'proveedor_factura',''), coalesce(nullif(x->>'estatus',''),'Recibido')
  from jsonb_array_elements(coalesce(p->'compras','[]')) with ordinality as t(x, n) order by n;

  -- Ventas: se conserva su número (id) cuando el respaldo lo trae, para que las botellas sigan ligadas a su venta
  insert into cp_ventas (id, fecha, sku, cantidad, precio_unit, cliente_folio) overriding system value
  select coalesce(nullif(x->>'id','')::bigint, nextval(pg_get_serial_sequence('public.cp_ventas', 'id'))),
    (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_unit')::numeric, nullif(x->>'cliente_folio','')
  from jsonb_array_elements(coalesce(p->'ventas','[]')) with ordinality as t(x, n) order by n;
  -- el contador de ventas nunca retrocede (así una venta nueva no reutiliza el número de otra)
  perform setval(pg_get_serial_sequence('public.cp_ventas', 'id'),
    greatest((select coalesce(max(id), 1) from cp_ventas), (select last_value from cp_ventas_id_seq)), true);

  insert into cp_lista_precios (grupo, descripcion, tipo, precio_sin_iva, precio_con_iva, sku, enlace)
  select nullif(x->>'grupo',''), x->>'descripcion', nullif(x->>'tipo',''), nullif(x->>'precio_sin_iva','')::numeric, nullif(x->>'precio_con_iva','')::numeric,
    nullif(x->>'sku',''), nullif(x->>'enlace','')
  from jsonb_array_elements(coalesce(p->'lista_precios','[]')) with ordinality as t(x, n) order by n;

  if p ? 'codigos' then
    insert into cp_codigos (sku, codigo, tipo, unidades)
    select x->>'sku', x->>'codigo', coalesce(nullif(x->>'tipo',''),'botella'), coalesce(nullif(x->>'unidades','')::numeric,1) from jsonb_array_elements(p->'codigos') x;
  end if;
  if p ? 'ajustes' then
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', nullif(x->>'motivo',''), nullif(x->>'lote','') from jsonb_array_elements(p->'ajustes') x;
  end if;
  if v_cod_prev is not null then
    insert into cp_codigos (sku, codigo, tipo, unidades)
    select x->>'sku', x->>'codigo', x->>'tipo', (x->>'unidades')::numeric from jsonb_array_elements(v_cod_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_cod_prev) - (select count(*) from cp_codigos);
  end if;
  if v_aju_prev is not null then
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', x->>'motivo', x->>'lote' from jsonb_array_elements(v_aju_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_aju_prev) - (select count(*) from cp_ajustes);
  end if;

  for cot in select x from jsonb_array_elements(coalesce(p->'cotizaciones','[]')) x loop
    insert into cp_cotizaciones (folio, fecha, cliente, contacto, entrega, forma_pago, vigencia_dias, sumar_iva, iva_tasa, notas)
    values (cot->>'folio', (cot->>'fecha')::date, cot->>'cliente', cot->>'contacto', cot->>'entrega', cot->>'forma_pago',
      coalesce((cot->>'vigencia_dias')::int,3), coalesce((cot->>'sumar_iva')::boolean,true), coalesce((cot->>'iva_tasa')::numeric,0.16), cot->>'notas')
    returning id into v_cot;
    insert into cp_cotizacion_items (cotizacion_id, orden, sku, producto, marca, cantidad, precio_unit, descuento, precio_manual)
    select v_cot, coalesce((i->>'orden')::int,0), nullif(i->>'sku',''), i->>'producto', i->>'marca', (i->>'cantidad')::numeric,
      (i->>'precio_unit')::numeric, coalesce((i->>'descuento')::numeric,0), coalesce((i->>'precio_manual')::boolean,false)
    from jsonb_array_elements(coalesce(cot->'items','[]')) i;
  end loop;

  -- Botellas con código: nunca se borran. Solo se agregan las del respaldo cuyo código no existe ya, con su bitácora.
  if p ? 'botellas' then
    with nuevas as (
      insert into cp_unidades (serie, sku, estado, fecha_alta, folio_compra, lote, impresa, fecha_venta, cliente_folio, precio_venta, venta_id, nota, creado)
      select x->>'serie', x->>'sku', coalesce(nullif(x->>'estado',''), 'en_almacen'), coalesce(nullif(x->>'fecha_alta','')::date, current_date),
        nullif(x->>'folio_compra',''), nullif(x->>'lote',''), coalesce((x->>'impresa')::boolean, false), nullif(x->>'fecha_venta','')::date,
        nullif(x->>'cliente_folio',''), nullif(x->>'precio_venta','')::numeric, nullif(x->>'venta_id','')::bigint, nullif(x->>'nota',''),
        coalesce(nullif(x->>'creado','')::timestamptz, now())
      from jsonb_array_elements(p->'botellas') x
      where nullif(x->>'serie','') is not null and not exists (select 1 from cp_unidades u where u.serie = x->>'serie')
      on conflict (serie) do nothing
      returning serie)
    select coalesce(array_agg(serie), '{}') into v_series from nuevas;
    v_agregadas := cardinality(v_series);

    if p ? 'bitacora_botellas' and v_agregadas > 0 then
      insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, usuario, desde, hacia, documento, venta_id, cliente, precio, peso_g, evidencia_url, nota)
      select u.id, x->>'serie', coalesce(nullif(x->>'sku',''), u.sku), x->>'tipo', coalesce(nullif(x->>'fecha','')::date, current_date),
        coalesce(nullif(x->>'creado','')::timestamptz, now()), nullif(x->>'usuario','')::uuid, nullif(x->>'desde',''), nullif(x->>'hacia',''),
        nullif(x->>'documento',''), nullif(x->>'venta_id','')::bigint, nullif(x->>'cliente',''), nullif(x->>'precio','')::numeric,
        nullif(x->>'peso_g','')::numeric, nullif(x->>'evidencia_url',''), nullif(x->>'nota','')
      from jsonb_array_elements(p->'bitacora_botellas') with ordinality as t(x, n)
      join cp_unidades u on u.serie = x->>'serie'
      where x->>'serie' = any(v_series)
      order by n;
      get diagnostics v_movs = row_count;
    end if;
    -- Botellas agregadas sin ninguna anotación en el respaldo: al menos su alta
    insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, hacia, documento, nota)
    select u.id, u.serie, u.sku, 'alta', u.fecha_alta, u.creado, (select cod_sitio from cp_config where id = 1), u.folio_compra, 'Restaurada de un respaldo'
    from cp_unidades u where u.serie = any(v_series) and not exists (select 1 from cp_unidad_movs m where m.unidad_id = u.id);
  end if;
  -- El consecutivo de códigos nunca retrocede
  perform setval('public.cp_unidades_seq', greatest((select last_value from cp_unidades_seq),
    coalesce((select max(substr(serie, 7, 9)::bigint) from cp_unidades where serie ~ '^[0-9]{16}$'), 1)), true);

  select count(*) into v_huerfanas from cp_unidades u where u.estado = 'vendida' and u.venta_id is not null
    and not exists (select 1 from cp_ventas v where v.id = u.venta_id);
  perform set_config('cp.restaurando', 'off', true);

  return jsonb_build_object(
    'productos', (select count(*) from cp_productos), 'historial', (select count(*) from cp_historial),
    'compras', (select count(*) from cp_compras), 'ventas', (select count(*) from cp_ventas),
    'lista_precios', (select count(*) from cp_lista_precios), 'cotizaciones', (select count(*) from cp_cotizaciones),
    'botellas_agregadas', v_agregadas, 'anotaciones_agregadas', v_movs,
    'botellas_total', (select count(*) from cp_unidades), 'botellas_sin_venta', v_huerfanas,
    'codigos_ajustes_perdidos', v_perdidos);
end $$;
revoke execute on function public.cp_reemplazar_todo(jsonb) from public, anon;
grant execute on function public.cp_reemplazar_todo(jsonb) to authenticated;

-- ########## 2026-11-17_traspasos_ubicaciones_1_tablas.sql ##########
-- Traspasos entre sucursales (idea 2). Parte 1: ubicaciones, traspasos y sus funciones.
-- SOLO AGREGA: tablas nuevas y columnas opcionales. Nada de lo que hay cambia: sin ubicación = ubicación principal.
--
-- Modelo:
--  * cp_ubicaciones: sucursales / almacenes. Hay una "principal" (donde cae todo lo que no dice ubicación).
--  * cp_compras, cp_ventas, cp_ajustes: columna opcional ubicacion_id (null = principal).
--  * cp_traspasos + cp_traspaso_items: documento que mueve botellas de una ubicación a otra.
--      En tránsito  -> salió del origen, aún no entra al destino (no cuenta en ninguna ubicación, sí en el total de la empresa)
--      Recibido     -> entró al destino. Si llegó menos, la diferencia queda como FALTANTE: se anota un ajuste (tipo correccion)
--                      en el destino con el folio del traspaso, y baja el total de la empresa
--      Cancelado    -> solo estando En tránsito; las botellas siguen en el origen
--  * El costo de cada renglón se congela al crear el traspaso (costo_unit) para valorar el movimiento en dinero.
-- La existencia total de la empresa (compras recibidas - ventas +/- ajustes) NO cambia con un traspaso.

create table if not exists public.cp_ubicaciones (
  id bigint generated always as identity primary key,
  nombre text not null,
  principal boolean not null default false,
  activa boolean not null default true,
  orden int not null default 0,
  creado timestamptz not null default now(),
  constraint cp_ubicaciones_nombre_check check (length(trim(nombre)) > 0)
);
create unique index if not exists cp_ubicaciones_nombre_uq on public.cp_ubicaciones (lower(trim(nombre)));
create unique index if not exists cp_ubicaciones_una_principal on public.cp_ubicaciones (principal) where principal;
insert into public.cp_ubicaciones (nombre, principal, orden)
select 'Almacén principal', true, 1 where not exists (select 1 from public.cp_ubicaciones);

alter table public.cp_compras add column if not exists ubicacion_id bigint references public.cp_ubicaciones(id) on delete restrict;
alter table public.cp_ventas  add column if not exists ubicacion_id bigint references public.cp_ubicaciones(id) on delete restrict;
alter table public.cp_ajustes add column if not exists ubicacion_id bigint references public.cp_ubicaciones(id) on delete restrict;

create sequence if not exists public.cp_traspasos_seq;
create table if not exists public.cp_traspasos (
  id bigint generated always as identity primary key,
  folio text not null unique,
  fecha date not null default current_date,
  origen_id bigint not null references public.cp_ubicaciones(id) on delete restrict,
  destino_id bigint not null references public.cp_ubicaciones(id) on delete restrict,
  estatus text not null default 'En tránsito',
  nota text,
  fecha_recibido date,
  nota_recibo text,
  creado timestamptz not null default now(),
  usuario uuid default auth.uid(),
  constraint cp_traspasos_estatus_check check (estatus in ('En tránsito', 'Recibido', 'Cancelado')),
  constraint cp_traspasos_distintas_check check (origen_id <> destino_id)
);
create table if not exists public.cp_traspaso_items (
  id bigint generated always as identity primary key,
  traspaso_id bigint not null references public.cp_traspasos(id) on delete cascade,
  sku text not null references public.cp_productos(sku) on update cascade on delete restrict,
  cantidad numeric not null check (cantidad > 0),
  cantidad_recibida numeric check (cantidad_recibida >= 0),
  costo_unit numeric check (costo_unit >= 0),
  precio_unit numeric check (precio_unit >= 0)
);
create index if not exists cp_traspaso_items_traspaso on public.cp_traspaso_items (traspaso_id);

alter table public.cp_ubicaciones enable row level security;
alter table public.cp_traspasos enable row level security;
alter table public.cp_traspaso_items enable row level security;
drop policy if exists cp_ubicaciones_dueno on public.cp_ubicaciones;
create policy cp_ubicaciones_dueno on public.cp_ubicaciones for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());
drop policy if exists cp_traspasos_dueno on public.cp_traspasos;
create policy cp_traspasos_dueno on public.cp_traspasos for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());
drop policy if exists cp_traspaso_items_dueno on public.cp_traspaso_items;
create policy cp_traspaso_items_dueno on public.cp_traspaso_items for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());

-- ---------- Crear un traspaso ----------
-- p = { fecha, origen_id, destino_id, nota, recibir_ya: bool, items: [ { sku, cantidad, costo_unit, precio_unit } ] }
-- Regresa el traspaso con sus renglones. Con recibir_ya entra completo al destino en el mismo momento.
create or replace function public.cp_crear_traspaso(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_id bigint; v_folio text; x jsonb; v_sku text; v_cant numeric;
  v_origen bigint := (p->>'origen_id')::bigint; v_destino bigint := (p->>'destino_id')::bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if v_origen is null or v_destino is null then raise exception 'Elige de dónde sale y a dónde llega'; end if;
  if v_origen = v_destino then raise exception 'El origen y el destino son la misma ubicación'; end if;
  if not exists (select 1 from cp_ubicaciones where id = v_origen) then raise exception 'La ubicación de origen no existe'; end if;
  if not exists (select 1 from cp_ubicaciones where id = v_destino and activa) then raise exception 'La ubicación de destino no existe o está desactivada'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'El traspaso no tiene productos'; end if;

  v_folio := 'TRP-' || lpad(nextval('public.cp_traspasos_seq')::text, 4, '0');
  insert into cp_traspasos (folio, fecha, origen_id, destino_id, nota)
  values (v_folio, coalesce(nullif(p->>'fecha', '')::date, current_date), v_origen, v_destino, nullif(trim(p->>'nota'), ''))
  returning id into v_id;

  for x in select i from jsonb_array_elements(p->'items') i loop
    v_sku := x->>'sku'; v_cant := (x->>'cantidad')::numeric;
    if not exists (select 1 from cp_productos where sku = v_sku) then raise exception 'El producto % no existe', v_sku; end if;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad inválida en %', v_sku; end if;
    insert into cp_traspaso_items (traspaso_id, sku, cantidad, costo_unit, precio_unit)
    values (v_id, v_sku, v_cant, nullif(x->>'costo_unit', '')::numeric, nullif(x->>'precio_unit', '')::numeric);
  end loop;

  if coalesce((p->>'recibir_ya')::boolean, false) then
    perform public.cp_recibir_traspaso(v_id, null, null);
  end if;
  return public.cp_traspaso_json(v_id);
end $$;

-- ---------- Recibir un traspaso ----------
-- p_recibidas = [ { item_id, cantidad } ]: lo que de verdad llegó. Renglones que no se mencionan = llegaron completos.
-- Nunca se recibe más de lo enviado (el sobrante se registra aparte). La diferencia es un faltante: ajuste en el destino.
create or replace function public.cp_recibir_traspaso(p_id bigint, p_recibidas jsonb default null, p_nota text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare t cp_traspasos; i cp_traspaso_items; v_rec numeric; v_dado jsonb;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into t from cp_traspasos where id = p_id for update;
  if not found then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'El traspaso % ya está %', t.folio, lower(t.estatus); end if;
  for i in select * from cp_traspaso_items where traspaso_id = p_id order by id loop
    v_dado := (select e from jsonb_array_elements(coalesce(p_recibidas, '[]')) e where (e->>'item_id')::bigint = i.id limit 1);
    v_rec := case when v_dado is null then i.cantidad else (v_dado->>'cantidad')::numeric end;
    if v_rec is null or v_rec < 0 then raise exception 'Cantidad recibida inválida en %', i.sku; end if;
    if v_rec > i.cantidad then raise exception 'No se puede recibir más de lo enviado en % (enviado %, recibido %)', i.sku, i.cantidad, v_rec; end if;
    update cp_traspaso_items set cantidad_recibida = v_rec where id = i.id;
    if v_rec < i.cantidad then
      insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (current_date, i.sku, v_rec - i.cantidad, 'correccion', 'Faltante en traspaso ' || t.folio, t.folio, t.destino_id);
    end if;
  end loop;
  update cp_traspasos set estatus = 'Recibido', fecha_recibido = current_date, nota_recibo = nullif(trim(p_nota), '') where id = p_id;
  return public.cp_traspaso_json(p_id);
end $$;

-- ---------- Cancelar un traspaso (solo si sigue en tránsito) ----------
create or replace function public.cp_cancelar_traspaso(p_id bigint, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare t cp_traspasos;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into t from cp_traspasos where id = p_id for update;
  if not found then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'Solo se puede cancelar un traspaso en tránsito (este está %)', lower(t.estatus); end if;
  update cp_traspasos set estatus = 'Cancelado', nota_recibo = nullif(trim(p_motivo), '') where id = p_id;
  return public.cp_traspaso_json(p_id);
end $$;

-- Traspaso con sus renglones, en JSON (para las funciones de arriba)
create or replace function public.cp_traspaso_json(p_id bigint)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select to_jsonb(t) || jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(i) order by i.id) from cp_traspaso_items i where i.traspaso_id = t.id), '[]'))
  from cp_traspasos t where t.id = p_id;
$$;

revoke execute on function public.cp_crear_traspaso(jsonb) from public, anon;
revoke execute on function public.cp_recibir_traspaso(bigint, jsonb, text) from public, anon;
revoke execute on function public.cp_cancelar_traspaso(bigint, text) from public, anon;
revoke execute on function public.cp_traspaso_json(bigint) from public, anon, authenticated;
grant execute on function public.cp_crear_traspaso(jsonb) to authenticated;
grant execute on function public.cp_recibir_traspaso(bigint, jsonb, text) to authenticated;
grant execute on function public.cp_cancelar_traspaso(bigint, text) to authenticated;

-- ########## 2026-11-17_traspasos_ubicaciones_2_salida_y_restaurar.sql ##########
-- Traspasos entre sucursales. Parte 2: cp_registrar_salida acepta la ubicación de donde sale la venta, y
-- cp_reemplazar_todo (restaurar respaldo) conserva ubicaciones y traspasos. Las ubicaciones nunca se borran al restaurar.
-- Respaldos viejos (sin hoja de ubicaciones/traspasos): todo lo existente se queda como estaba; sin ubicación = principal.

create or replace function public.cp_registrar_salida(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  r jsonb; v_sku text; v_cant numeric; v_precio numeric; v_ids bigint[]; v_venta bigint; v_n int; v_nuevas int;
  v_fecha date := coalesce(nullif(p->>'fecha','')::date, current_date);
  v_cliente text := nullif(trim(p->>'cliente'), '');
  v_etiquetar boolean := coalesce((p->>'etiquetar')::boolean, false);
  v_ventas bigint[] := '{}'; v_todas bigint[] := '{}'; v_total_nuevas int := 0; v_malas text;
  v_ub bigint := nullif(p->>'ubicacion_id', '')::bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if v_cliente is null then raise exception 'Escribe el cliente o folio del pedido'; end if;
  if v_ub is not null and not exists (select 1 from cp_ubicaciones where id = v_ub) then raise exception 'La ubicación de la salida no existe'; end if;
  if jsonb_typeof(p->'renglones') is distinct from 'array' or jsonb_array_length(p->'renglones') = 0 then raise exception 'La salida no tiene productos'; end if;

  for r in select x from jsonb_array_elements(p->'renglones') x loop
    v_sku := r->>'sku';
    v_cant := (r->>'cantidad')::numeric;
    v_precio := (r->>'precio')::numeric;
    v_ids := coalesce((select array_agg(distinct (e)::bigint) from jsonb_array_elements_text(coalesce(r->'unidades','[]')) e), '{}');
    if not exists (select 1 from cp_productos where sku = v_sku) then raise exception 'El producto % no existe', v_sku; end if;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad inválida en %', v_sku; end if;
    if v_precio is null or v_precio < 0 then raise exception 'Falta el precio de %', v_sku; end if;
    if cardinality(v_ids) > v_cant then raise exception 'Hay más botellas escaneadas (%) que cantidad surtida (%) de %', cardinality(v_ids), v_cant, v_sku; end if;

    -- Las botellas con código deben ser de ese producto y estar en almacén (se bloquean para que nadie las venda a la vez)
    perform 1 from cp_unidades where id = any(v_ids) for update;
    select string_agg(serie || ' (' || estado || ')', ', ') into v_malas
      from cp_unidades where id = any(v_ids) and (sku <> v_sku or estado <> 'en_almacen');
    if v_malas is not null then raise exception 'Estas botellas no se pueden surtir: %', v_malas; end if;
    if (select count(*) from cp_unidades where id = any(v_ids)) <> cardinality(v_ids) then raise exception 'Alguna botella escaneada ya no existe'; end if;

    insert into cp_ventas (fecha, sku, cantidad, precio_unit, cliente_folio, ubicacion_id)
    values (v_fecha, v_sku, v_cant, v_precio, v_cliente, v_ub) returning id into v_venta;
    v_ventas := v_ventas || v_venta;

    -- Botellas sin código: se les crea uno (solo botellas completas)
    v_nuevas := case when v_etiquetar then greatest(floor(v_cant)::int - cardinality(v_ids), 0) else 0 end;
    v_total_nuevas := v_total_nuevas + v_nuevas;
    if v_total_nuevas > 500 then raise exception 'Son más de 500 etiquetas nuevas en una salida; divídela en partes'; end if;
    if v_nuevas > 0 then
      with nuevas as (
        insert into cp_unidades (serie, sku, nota)
        select cp_codigo_unico(nextval('cp_unidades_seq')), v_sku, 'Etiquetada al vender'
        from generate_series(1, v_nuevas)
        returning id)
      select v_ids || coalesce(array_agg(id), '{}') into v_ids from nuevas;
    end if;

    update cp_unidades set estado = 'vendida', fecha_venta = v_fecha, cliente_folio = v_cliente, precio_venta = v_precio, venta_id = v_venta
     where id = any(v_ids);
    v_todas := v_todas || v_ids;
  end loop;

  return jsonb_build_object(
    'ventas', coalesce((select jsonb_agg(to_jsonb(v) order by v.id) from cp_ventas v where v.id = any(v_ventas)), '[]'),
    'unidades', coalesce((select jsonb_agg(to_jsonb(u) order by u.id) from cp_unidades u where u.id = any(v_todas)), '[]'));
end $$;
revoke execute on function public.cp_registrar_salida(jsonb) from public, anon;
grant execute on function public.cp_registrar_salida(jsonb) to authenticated;

create or replace function public.cp_reemplazar_todo(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare cot jsonb; v_cot bigint; v_agregadas int := 0; v_movs int := 0; v_series text[] := '{}'; v_huerfanas int;
  v_cod_prev jsonb; v_aju_prev jsonb; v_perdidos int := 0; v_tr_prev jsonb; tr jsonb;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  perform set_config('cp.restaurando', 'on', true);
  -- Respaldos viejos sin hojas de códigos o ajustes: se conservan los actuales (se guardan aquí y se vuelven a poner)
  if not p ? 'codigos' then v_cod_prev := (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from cp_codigos c); end if;
  if not p ? 'ajustes' then v_aju_prev := (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from cp_ajustes a); end if;

  -- Traspasos: si el respaldo no los trae (respaldos viejos) se conservan los actuales
  if not p ? 'traspasos' then
    v_tr_prev := (select coalesce(jsonb_agg(to_jsonb(t0) || jsonb_build_object('items', (select coalesce(jsonb_agg(to_jsonb(i0)), '[]') from cp_traspaso_items i0 where i0.traspaso_id = t0.id))), '[]') from cp_traspasos t0);
  end if;
  -- Las ubicaciones nunca se borran: solo se agregan las que falten (por nombre)
  insert into cp_ubicaciones (nombre, activa, orden)
  select trim(x->>'nombre'), coalesce((x->>'activa')::boolean, true), coalesce((x->>'orden')::int, 0)
  from jsonb_array_elements(coalesce(p->'ubicaciones', '[]')) x
  where nullif(trim(x->>'nombre'), '') is not null and not exists (select 1 from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'nombre')));
  delete from cp_traspaso_items where true;
  delete from cp_traspasos where true;
  delete from cp_cotizacion_items where true;
  delete from cp_cotizaciones where true;
  delete from cp_lista_precios where true;
  delete from cp_ventas where true;
  delete from cp_compras where true;
  delete from cp_historial where true;
  delete from cp_cargas where true;
  delete from cp_codigos where true;
  delete from cp_ajustes where true;
  delete from cp_productos where true;  -- después de códigos y ajustes (tienen llave hacia productos)
  delete from cp_palabras_categoria where true;
  delete from cp_categorias where true;
  delete from cp_ieps_tramos where true;

  if p ? 'config' then
    update cp_config c set
      iva_tasa = coalesce((p->'config'->>'iva_tasa')::numeric, c.iva_tasa),
      sumar_iva = coalesce((p->'config'->>'sumar_iva')::boolean, c.sumar_iva),
      sumar_ieps = coalesce((p->'config'->>'sumar_ieps')::boolean, c.sumar_ieps),
      margen = coalesce((p->'config'->>'margen')::numeric, c.margen),
      tolerancia = coalesce((p->'config'->>'tolerancia')::numeric, c.tolerancia),
      alerta_salto = coalesce((p->'config'->>'alerta_salto')::numeric, c.alerta_salto),
      dias_promedio = coalesce((p->'config'->>'dias_promedio')::int, c.dias_promedio),
      umbral_comprar = coalesce((p->'config'->>'umbral_comprar')::numeric, c.umbral_comprar),
      umbral_caro = coalesce((p->'config'->>'umbral_caro')::numeric, c.umbral_caro),
      min_registros = coalesce((p->'config'->>'min_registros')::int, c.min_registros),
      empresa = coalesce(p->'config'->>'empresa', c.empresa),
      subtitulo = coalesce(p->'config'->>'subtitulo', c.subtitulo),
      atiende = coalesce(p->'config'->>'atiende', c.atiende),
      cot_vigencia_dias = coalesce((p->'config'->>'cot_vigencia_dias')::int, c.cot_vigencia_dias),
      cot_sumar_iva = coalesce((p->'config'->>'cot_sumar_iva')::boolean, c.cot_sumar_iva),
      cot_folio_prefijo = coalesce(p->'config'->>'cot_folio_prefijo', c.cot_folio_prefijo),
      cot_folio_siguiente = coalesce((p->'config'->>'cot_folio_siguiente')::int, c.cot_folio_siguiente),
      cot_folio_digitos = coalesce((p->'config'->>'cot_folio_digitos')::int, c.cot_folio_digitos),
      cot_notas = coalesce(p->'config'->>'cot_notas', c.cot_notas),
      cod_cuenta = coalesce(nullif(p->'config'->>'cod_cuenta', ''), c.cod_cuenta),
      cod_sitio = coalesce(nullif(p->'config'->>'cod_sitio', ''), c.cod_sitio),
      actualizado = now()
    where id = 1;
  end if;

  insert into cp_ieps_tramos (grado_desde, tasa, rango)
  select (x->>'grado_desde')::numeric, (x->>'tasa')::numeric, coalesce(x->>'rango','') from jsonb_array_elements(coalesce(p->'ieps_tramos','[]')) x;
  insert into cp_categorias (nombre, orden)
  select x->>'nombre', coalesce((x->>'orden')::int,0) from jsonb_array_elements(coalesce(p->'categorias','[]')) x;
  insert into cp_palabras_categoria (palabra, categoria, orden)
  select x->>'palabra', x->>'categoria', coalesce((x->>'orden')::int,0) from jsonb_array_elements(coalesce(p->'palabras_categoria','[]')) x;

  insert into cp_productos (sku, producto, categoria, marca, presentacion_ml, grado_alc, precio_ref_con_iva, fecha_ref, stock_min, stock_max, notas, codigo_proveedor, palabra_distintiva)
  select x->>'sku', x->>'producto', coalesce(nullif(x->>'categoria',''),'Otro'), nullif(x->>'marca',''),
    nullif(x->>'presentacion_ml','')::numeric, nullif(x->>'grado_alc','')::numeric, nullif(x->>'precio_ref_con_iva','')::numeric,
    nullif(x->>'fecha_ref','')::date, nullif(x->>'stock_min','')::numeric, nullif(x->>'stock_max','')::numeric,
    nullif(x->>'notas',''), nullif(x->>'codigo_proveedor',''), nullif(x->>'palabra_distintiva','')
  from jsonb_array_elements(coalesce(p->'productos','[]')) with ordinality as t(x, n) order by n;

  insert into cp_historial (fecha, sku, precio)
  select (x->>'fecha')::date, x->>'sku', (x->>'precio')::numeric from jsonb_array_elements(coalesce(p->'historial','[]')) x
  on conflict (sku, fecha) do nothing;

  insert into cp_compras (fecha, sku, cantidad, precio_lista, proveedor_factura, estatus, ubicacion_id)
  select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_lista')::numeric, nullif(x->>'proveedor_factura',''), coalesce(nullif(x->>'estatus',''),'Recibido'),
    (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion')))
  from jsonb_array_elements(coalesce(p->'compras','[]')) with ordinality as t(x, n) order by n;

  -- Ventas: se conserva su número (id) cuando el respaldo lo trae, para que las botellas sigan ligadas a su venta
  insert into cp_ventas (id, fecha, sku, cantidad, precio_unit, cliente_folio, ubicacion_id) overriding system value
  select coalesce(nullif(x->>'id','')::bigint, nextval(pg_get_serial_sequence('public.cp_ventas', 'id'))),
    (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_unit')::numeric, nullif(x->>'cliente_folio',''),
    (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion')))
  from jsonb_array_elements(coalesce(p->'ventas','[]')) with ordinality as t(x, n) order by n;
  -- el contador de ventas nunca retrocede (así una venta nueva no reutiliza el número de otra)
  perform setval(pg_get_serial_sequence('public.cp_ventas', 'id'),
    greatest((select coalesce(max(id), 1) from cp_ventas), (select last_value from cp_ventas_id_seq)), true);

  insert into cp_lista_precios (grupo, descripcion, tipo, precio_sin_iva, precio_con_iva, sku, enlace)
  select nullif(x->>'grupo',''), x->>'descripcion', nullif(x->>'tipo',''), nullif(x->>'precio_sin_iva','')::numeric, nullif(x->>'precio_con_iva','')::numeric,
    nullif(x->>'sku',''), nullif(x->>'enlace','')
  from jsonb_array_elements(coalesce(p->'lista_precios','[]')) with ordinality as t(x, n) order by n;

  if p ? 'codigos' then
    insert into cp_codigos (sku, codigo, tipo, unidades)
    select x->>'sku', x->>'codigo', coalesce(nullif(x->>'tipo',''),'botella'), coalesce(nullif(x->>'unidades','')::numeric,1) from jsonb_array_elements(p->'codigos') x;
  end if;
  if p ? 'ajustes' then
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', nullif(x->>'motivo',''), nullif(x->>'lote',''),
      (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion'))) from jsonb_array_elements(p->'ajustes') x;
  end if;
  if v_cod_prev is not null then
    insert into cp_codigos (sku, codigo, tipo, unidades)
    select x->>'sku', x->>'codigo', x->>'tipo', (x->>'unidades')::numeric from jsonb_array_elements(v_cod_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_cod_prev) - (select count(*) from cp_codigos);
  end if;
  if v_aju_prev is not null then
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', x->>'motivo', x->>'lote', nullif(x->>'ubicacion_id','')::bigint from jsonb_array_elements(v_aju_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_aju_prev) - (select count(*) from cp_ajustes);
  end if;

  -- Traspasos con sus renglones. Del respaldo: ubicaciones por nombre. Los conservados ya traen sus ids.
  if p ? 'traspasos' then
    for tr in select x from jsonb_array_elements(p->'traspasos') x loop
      declare v_t bigint; v_o bigint; v_d bigint;
      begin
        select u.id into v_o from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(tr->>'origen'));
        select u.id into v_d from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(tr->>'destino'));
        if v_o is null or v_d is null or v_o = v_d then continue; end if;
        insert into cp_traspasos (folio, fecha, origen_id, destino_id, estatus, nota, fecha_recibido, nota_recibo)
        values (tr->>'folio', coalesce(nullif(tr->>'fecha','')::date, current_date), v_o, v_d, coalesce(nullif(tr->>'estatus',''), 'En tránsito'),
          nullif(tr->>'nota',''), nullif(tr->>'fecha_recibido','')::date, nullif(tr->>'nota_recibo','')) returning id into v_t;
        insert into cp_traspaso_items (traspaso_id, sku, cantidad, cantidad_recibida, costo_unit, precio_unit)
        select v_t, i->>'sku', (i->>'cantidad')::numeric, nullif(i->>'cantidad_recibida','')::numeric, nullif(i->>'costo_unit','')::numeric, nullif(i->>'precio_unit','')::numeric
        from jsonb_array_elements(coalesce(tr->'items','[]')) i where exists (select 1 from cp_productos pr where pr.sku = i->>'sku');
      end;
    end loop;
  elsif v_tr_prev is not null then
    for tr in select x from jsonb_array_elements(v_tr_prev) x loop
      declare v_t bigint;
      begin
        insert into cp_traspasos (folio, fecha, origen_id, destino_id, estatus, nota, fecha_recibido, nota_recibo)
        values (tr->>'folio', coalesce(nullif(tr->>'fecha','')::date, current_date), (tr->>'origen_id')::bigint, (tr->>'destino_id')::bigint, coalesce(nullif(tr->>'estatus',''), 'En tránsito'),
          nullif(tr->>'nota',''), nullif(tr->>'fecha_recibido','')::date, nullif(tr->>'nota_recibo','')) returning id into v_t;
        insert into cp_traspaso_items (traspaso_id, sku, cantidad, cantidad_recibida, costo_unit, precio_unit)
        select v_t, i->>'sku', (i->>'cantidad')::numeric, nullif(i->>'cantidad_recibida','')::numeric, nullif(i->>'costo_unit','')::numeric, nullif(i->>'precio_unit','')::numeric
        from jsonb_array_elements(coalesce(tr->'items','[]')) i where exists (select 1 from cp_productos pr where pr.sku = i->>'sku');
      end;
    end loop;
  end if;
  -- El consecutivo de traspasos nunca retrocede
  perform setval('public.cp_traspasos_seq', greatest((select last_value from cp_traspasos_seq),
    coalesce((select max(substr(folio, 5)::bigint) from cp_traspasos where folio ~ '^TRP-[0-9]+$'), 1)), true);

  for cot in select x from jsonb_array_elements(coalesce(p->'cotizaciones','[]')) x loop
    insert into cp_cotizaciones (folio, fecha, cliente, contacto, entrega, forma_pago, vigencia_dias, sumar_iva, iva_tasa, notas)
    values (cot->>'folio', (cot->>'fecha')::date, cot->>'cliente', cot->>'contacto', cot->>'entrega', cot->>'forma_pago',
      coalesce((cot->>'vigencia_dias')::int,3), coalesce((cot->>'sumar_iva')::boolean,true), coalesce((cot->>'iva_tasa')::numeric,0.16), cot->>'notas')
    returning id into v_cot;
    insert into cp_cotizacion_items (cotizacion_id, orden, sku, producto, marca, cantidad, precio_unit, descuento, precio_manual)
    select v_cot, coalesce((i->>'orden')::int,0), nullif(i->>'sku',''), i->>'producto', i->>'marca', (i->>'cantidad')::numeric,
      (i->>'precio_unit')::numeric, coalesce((i->>'descuento')::numeric,0), coalesce((i->>'precio_manual')::boolean,false)
    from jsonb_array_elements(coalesce(cot->'items','[]')) i;
  end loop;

  -- Botellas con código: nunca se borran. Solo se agregan las del respaldo cuyo código no existe ya, con su bitácora.
  if p ? 'botellas' then
    with nuevas as (
      insert into cp_unidades (serie, sku, estado, fecha_alta, folio_compra, lote, impresa, fecha_venta, cliente_folio, precio_venta, venta_id, nota, creado)
      select x->>'serie', x->>'sku', coalesce(nullif(x->>'estado',''), 'en_almacen'), coalesce(nullif(x->>'fecha_alta','')::date, current_date),
        nullif(x->>'folio_compra',''), nullif(x->>'lote',''), coalesce((x->>'impresa')::boolean, false), nullif(x->>'fecha_venta','')::date,
        nullif(x->>'cliente_folio',''), nullif(x->>'precio_venta','')::numeric, nullif(x->>'venta_id','')::bigint, nullif(x->>'nota',''),
        coalesce(nullif(x->>'creado','')::timestamptz, now())
      from jsonb_array_elements(p->'botellas') x
      where nullif(x->>'serie','') is not null and not exists (select 1 from cp_unidades u where u.serie = x->>'serie')
      on conflict (serie) do nothing
      returning serie)
    select coalesce(array_agg(serie), '{}') into v_series from nuevas;
    v_agregadas := cardinality(v_series);

    if p ? 'bitacora_botellas' and v_agregadas > 0 then
      insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, usuario, desde, hacia, documento, venta_id, cliente, precio, peso_g, evidencia_url, nota)
      select u.id, x->>'serie', coalesce(nullif(x->>'sku',''), u.sku), x->>'tipo', coalesce(nullif(x->>'fecha','')::date, current_date),
        coalesce(nullif(x->>'creado','')::timestamptz, now()), nullif(x->>'usuario','')::uuid, nullif(x->>'desde',''), nullif(x->>'hacia',''),
        nullif(x->>'documento',''), nullif(x->>'venta_id','')::bigint, nullif(x->>'cliente',''), nullif(x->>'precio','')::numeric,
        nullif(x->>'peso_g','')::numeric, nullif(x->>'evidencia_url',''), nullif(x->>'nota','')
      from jsonb_array_elements(p->'bitacora_botellas') with ordinality as t(x, n)
      join cp_unidades u on u.serie = x->>'serie'
      where x->>'serie' = any(v_series)
      order by n;
      get diagnostics v_movs = row_count;
    end if;
    -- Botellas agregadas sin ninguna anotación en el respaldo: al menos su alta
    insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, hacia, documento, nota)
    select u.id, u.serie, u.sku, 'alta', u.fecha_alta, u.creado, (select cod_sitio from cp_config where id = 1), u.folio_compra, 'Restaurada de un respaldo'
    from cp_unidades u where u.serie = any(v_series) and not exists (select 1 from cp_unidad_movs m where m.unidad_id = u.id);
  end if;
  -- El consecutivo de códigos nunca retrocede
  perform setval('public.cp_unidades_seq', greatest((select last_value from cp_unidades_seq),
    coalesce((select max(substr(serie, 7, 9)::bigint) from cp_unidades where serie ~ '^[0-9]{16}$'), 1)), true);

  select count(*) into v_huerfanas from cp_unidades u where u.estado = 'vendida' and u.venta_id is not null
    and not exists (select 1 from cp_ventas v where v.id = u.venta_id);
  perform set_config('cp.restaurando', 'off', true);

  return jsonb_build_object(
    'productos', (select count(*) from cp_productos), 'historial', (select count(*) from cp_historial),
    'compras', (select count(*) from cp_compras), 'ventas', (select count(*) from cp_ventas),
    'lista_precios', (select count(*) from cp_lista_precios), 'cotizaciones', (select count(*) from cp_cotizaciones),
    'botellas_agregadas', v_agregadas, 'anotaciones_agregadas', v_movs,
    'traspasos', (select count(*) from cp_traspasos), 'botellas_total', (select count(*) from cp_unidades), 'botellas_sin_venta', v_huerfanas,
    'codigos_ajustes_perdidos', v_perdidos);
end $$;
revoke execute on function public.cp_reemplazar_todo(jsonb) from public, anon;
grant execute on function public.cp_reemplazar_todo(jsonb) to authenticated;

-- ########## 2026-11-17_traspasos_3_botellas_y_deshacer_baja.sql ##########
-- Botellas con código único dentro de los traspasos, ubicación por botella y deshacer merma/muestra.
-- Pasos: (1) estados nuevos de botella: en_transito y extraviada; ubicacion_id en cp_unidades.
--        (2) cp_traspaso_unidades: qué botellas con código viajan en cada traspaso y cuáles llegaron.
--        (3) bitácora de cada botella: traspaso enviado / recibido / faltante / cancelado y baja deshecha.
--        (4) crear/recibir/cancelar traspaso con botellas; recibir pide las botellas que llegaron (las que no, quedan extraviadas).
--        (5) Surtir solo vende botellas que están en la ubicación de la salida; deshacer venta y borrar venta regresan la botella a esa ubicación.
--        (6) cp_regresar_botella: deshace una merma, muestra o extravío (regresa al almacén con un ajuste de +1).
--        (7) restaurar respaldo conserva los vínculos de traspaso y la ubicación de las botellas.
-- Solo AGREGA columnas/tablas/funciones y cambia dos restricciones para permitir los estados y movimientos nuevos.

alter table public.cp_unidades add column if not exists ubicacion_id bigint references public.cp_ubicaciones(id) on delete restrict;
alter table public.cp_unidades drop constraint if exists cp_unidades_estado_check;
alter table public.cp_unidades add constraint cp_unidades_estado_check check (estado = any (array['en_almacen','vendida','merma','muestra','en_transito','extraviada']));
alter table public.cp_unidad_movs drop constraint if exists cp_unidad_movs_tipo_check;
alter table public.cp_unidad_movs add constraint cp_unidad_movs_tipo_check check (tipo = any (array['alta','impresion','venta','venta_deshecha','merma','muestra','conteo','no_encontrada','traspaso_enviado','traspaso_recibido','traspaso_faltante','traspaso_cancelado','baja_deshecha','apertura','lectura_peso','correccion']));

create table if not exists public.cp_traspaso_unidades (
  id bigint generated always as identity primary key,
  traspaso_id bigint not null references public.cp_traspasos(id) on delete cascade,
  item_id bigint not null references public.cp_traspaso_items(id) on delete cascade,
  unidad_id bigint not null references public.cp_unidades(id) on delete restrict,
  recibida boolean,
  unique (traspaso_id, unidad_id)
);
create index if not exists cp_traspaso_unidades_item on public.cp_traspaso_unidades (item_id);
alter table public.cp_traspaso_unidades enable row level security;
drop policy if exists cp_traspaso_unidades_dueno on public.cp_traspaso_unidades;
create policy cp_traspaso_unidades_dueno on public.cp_traspaso_unidades for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());

-- Nombre de una ubicación (sin ubicación = la principal)
create or replace function public.cp_ub_nombre(p_id bigint)
returns text language sql stable security definer set search_path to 'public' as $$
  select nombre from cp_ubicaciones where id = coalesce(p_id, (select id from cp_ubicaciones where principal limit 1));
$$;
revoke execute on function public.cp_ub_nombre(bigint) from public, anon, authenticated;


create or replace function public.cp_unidades_bitacora()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_sitio text; v_motivo text := nullif(current_setting('cp.motivo', true), '');
begin
  if current_setting('cp.restaurando', true) = 'on' then return new; end if;
  select cod_sitio into v_sitio from public.cp_config where id = 1;
  if tg_op = 'INSERT' then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, hacia, documento, nota)
    values (new.id, new.serie, new.sku, 'alta', new.fecha_alta, v_sitio, new.folio_compra, new.nota);
    return new;
  end if;

  if new.serie is distinct from old.serie or new.sku is distinct from old.sku then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
    values (new.id, new.serie, new.sku, 'correccion',
            concat_ws('; ', case when new.serie is distinct from old.serie then 'Código cambiado de ' || old.serie || ' a ' || new.serie end,
                            case when new.sku is distinct from old.sku then 'Producto cambiado de ' || old.sku || ' a ' || new.sku end, v_motivo));
  end if;

  if new.impresa and not old.impresa then
    insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde)
    values (new.id, new.serie, new.sku, 'impresion', v_sitio);
  end if;

  if new.estado is distinct from old.estado then
    if new.estado = 'vendida' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, desde, hacia, documento, venta_id, cliente, precio, nota)
      values (new.id, new.serie, new.sku, 'venta', coalesce(new.fecha_venta, current_date), v_sitio, 'cliente',
              case when new.venta_id is not null then 'Venta ' || new.venta_id end, new.venta_id, new.cliente_folio, new.precio_venta, v_motivo);
    elsif old.estado = 'vendida' and new.estado = 'en_almacen' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, venta_id, cliente, precio, nota)
      values (new.id, new.serie, new.sku, 'venta_deshecha', 'cliente', v_sitio,
              case when old.venta_id is not null then 'Venta ' || old.venta_id end, old.venta_id, old.cliente_folio, old.precio_venta, v_motivo);
    elsif new.estado in ('merma', 'muestra') then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, nota)
      values (new.id, new.serie, new.sku, new.estado, v_sitio, v_motivo);
    elsif new.estado = 'en_transito' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, nota)
      values (new.id, new.serie, new.sku, 'traspaso_enviado', nullif(current_setting('cp.desde', true), ''), nullif(current_setting('cp.hacia', true), ''), nullif(current_setting('cp.doc', true), ''), v_motivo);
    elsif old.estado = 'en_transito' and new.estado = 'en_almacen' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, nota)
      values (new.id, new.serie, new.sku, case when current_setting('cp.tipo_tr', true) = 'cancelado' then 'traspaso_cancelado' else 'traspaso_recibido' end,
              nullif(current_setting('cp.desde', true), ''), nullif(current_setting('cp.hacia', true), ''), nullif(current_setting('cp.doc', true), ''), v_motivo);
    elsif old.estado = 'en_transito' and new.estado = 'extraviada' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, desde, hacia, documento, nota)
      values (new.id, new.serie, new.sku, 'traspaso_faltante', nullif(current_setting('cp.desde', true), ''), nullif(current_setting('cp.hacia', true), ''), nullif(current_setting('cp.doc', true), ''), coalesce(v_motivo, 'No llegó con el traspaso'));
    elsif old.estado in ('merma', 'muestra', 'extraviada') and new.estado = 'en_almacen' then
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, hacia, nota)
      values (new.id, new.serie, new.sku, 'baja_deshecha', public.cp_ub_nombre(new.ubicacion_id), concat_ws('; ', 'Estaba como ' || old.estado, v_motivo));
    else
      insert into public.cp_unidad_movs (unidad_id, serie, sku, tipo, nota)
      values (new.id, new.serie, new.sku, 'correccion', concat_ws('; ', 'Estado cambiado de ' || old.estado || ' a ' || new.estado, v_motivo));
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.cp_unidades_bitacora() from public, anon, authenticated;


create or replace function public.cp_ventas_botellas()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_n int;
begin
  if current_setting('cp.restaurando', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from cp_unidades where venta_id = old.id and estado = 'vendida') then
      perform set_config('cp.motivo', coalesce(nullif(current_setting('cp.motivo', true), ''), 'Se borró la venta ' || old.id || ' en Ventas'), true);
      update cp_unidades set estado = 'en_almacen', fecha_venta = null, cliente_folio = null, precio_venta = null, venta_id = null,
         ubicacion_id = coalesce(old.ubicacion_id, ubicacion_id)
       where venta_id = old.id and estado = 'vendida';
    end if;
    return old;
  end if;
  select count(*) into v_n from cp_unidades where venta_id = old.id and estado = 'vendida';
  if v_n > 0 and new.sku is distinct from old.sku then
    raise exception 'Esta venta tiene % botellas con código; no se le puede cambiar el producto. Deshaz primero la venta de esas botellas o borra la venta.', v_n;
  end if;
  if v_n > 0 and new.cantidad < v_n then
    raise exception 'Esta venta tiene % botellas con código; la cantidad no puede ser menor. Deshaz primero la venta de las botellas que regresaron.', v_n;
  end if;
  return new;
end $$;
revoke execute on function public.cp_ventas_botellas() from public, anon, authenticated;


create or replace function public.cp_deshacer_venta_botella(p_unidad bigint, p_motivo text default null)
returns public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
declare u public.cp_unidades; v public.cp_ventas; v_venta bigint; v_ub bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into u from cp_unidades where id = p_unidad for update;
  if not found then raise exception 'La botella no existe'; end if;
  if u.estado <> 'vendida' then raise exception 'La botella % no está vendida (está %)', u.serie, u.estado; end if;
  v_venta := u.venta_id;
  select ubicacion_id into v_ub from cp_ventas where id = v_venta;
  perform set_config('cp.motivo', coalesce(nullif(trim(p_motivo), ''), 'Venta deshecha'), true);
  update cp_unidades set estado = 'en_almacen', fecha_venta = null, cliente_folio = null, precio_venta = null, venta_id = null,
         ubicacion_id = coalesce(v_ub, ubicacion_id)
   where id = p_unidad returning * into u;
  -- La venta baja en 1 botella; si era la única, se borra
  if v_venta is not null then
    select * into v from cp_ventas where id = v_venta for update;
    if found then
      if v.cantidad > 1 then update cp_ventas set cantidad = cantidad - 1 where id = v.id;
      else delete from cp_ventas where id = v.id; end if;
    end if;
  end if;
  perform set_config('cp.motivo', '', true);
  return u;
end $$;
revoke execute on function public.cp_deshacer_venta_botella(bigint, text) from public, anon;
grant execute on function public.cp_deshacer_venta_botella(bigint, text) to authenticated;


create or replace function public.cp_baja_botella(p_unidad bigint, p_tipo text, p_motivo text default null)
returns public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
declare u public.cp_unidades;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if p_tipo not in ('merma', 'muestra') then raise exception 'Tipo inválido: %', p_tipo; end if;
  select * into u from cp_unidades where id = p_unidad for update;
  if not found then raise exception 'La botella no existe'; end if;
  if u.estado <> 'en_almacen' then raise exception 'La botella % no está en almacén (está %)', u.serie, u.estado; end if;
  perform set_config('cp.motivo', trim(coalesce(p_motivo, '')), true);
  update cp_unidades set estado = p_tipo where id = p_unidad returning * into u;
  insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
  values (current_date, u.sku, -1, p_tipo, coalesce(nullif(trim(p_motivo), ''), initcap(p_tipo) || ' de botella'), u.serie, u.ubicacion_id);
  perform set_config('cp.motivo', '', true);
  return u;
end $$;
revoke execute on function public.cp_baja_botella(bigint, text, text) from public, anon;
grant execute on function public.cp_baja_botella(bigint, text, text) to authenticated;


drop function if exists public.cp_crear_unidades(text, integer, text, text, text);
create or replace function public.cp_crear_unidades(p_sku text, p_cantidad integer, p_folio text default null, p_lote text default null, p_nota text default null, p_ubicacion bigint default null)
returns setof public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if p_cantidad is null or p_cantidad < 1 or p_cantidad > 500 then raise exception 'La cantidad debe estar entre 1 y 500'; end if;
  if not exists (select 1 from public.cp_productos where sku = p_sku) then raise exception 'El producto % no existe', p_sku; end if;
  if p_ubicacion is not null and not exists (select 1 from public.cp_ubicaciones where id = p_ubicacion) then raise exception 'La ubicación no existe'; end if;
  return query
    insert into public.cp_unidades (serie, sku, folio_compra, lote, nota, ubicacion_id)
    select public.cp_codigo_unico(nextval('public.cp_unidades_seq')), p_sku, nullif(p_folio,''), nullif(p_lote,''), nullif(p_nota,''), p_ubicacion
    from generate_series(1, p_cantidad)
    returning *;
end $$;
revoke execute on function public.cp_crear_unidades(text, integer, text, text, text, bigint) from public, anon;
grant execute on function public.cp_crear_unidades(text, integer, text, text, text, bigint) to authenticated;


create or replace function public.cp_registrar_salida(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  r jsonb; v_sku text; v_cant numeric; v_precio numeric; v_ids bigint[]; v_venta bigint; v_n int; v_nuevas int;
  v_fecha date := coalesce(nullif(p->>'fecha','')::date, current_date);
  v_cliente text := nullif(trim(p->>'cliente'), '');
  v_etiquetar boolean := coalesce((p->>'etiquetar')::boolean, false);
  v_ventas bigint[] := '{}'; v_todas bigint[] := '{}'; v_total_nuevas int := 0; v_malas text;
  v_ub bigint := nullif(p->>'ubicacion_id', '')::bigint; v_princ bigint; v_otra text;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select id into v_princ from cp_ubicaciones where principal;
  if v_cliente is null then raise exception 'Escribe el cliente o folio del pedido'; end if;
  if v_ub is not null and not exists (select 1 from cp_ubicaciones where id = v_ub) then raise exception 'La ubicación de la salida no existe'; end if;
  if jsonb_typeof(p->'renglones') is distinct from 'array' or jsonb_array_length(p->'renglones') = 0 then raise exception 'La salida no tiene productos'; end if;

  for r in select x from jsonb_array_elements(p->'renglones') x loop
    v_sku := r->>'sku';
    v_cant := (r->>'cantidad')::numeric;
    v_precio := (r->>'precio')::numeric;
    v_ids := coalesce((select array_agg(distinct (e)::bigint) from jsonb_array_elements_text(coalesce(r->'unidades','[]')) e), '{}');
    if not exists (select 1 from cp_productos where sku = v_sku) then raise exception 'El producto % no existe', v_sku; end if;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad inválida en %', v_sku; end if;
    if v_precio is null or v_precio < 0 then raise exception 'Falta el precio de %', v_sku; end if;
    if cardinality(v_ids) > v_cant then raise exception 'Hay más botellas escaneadas (%) que cantidad surtida (%) de %', cardinality(v_ids), v_cant, v_sku; end if;

    -- Las botellas con código deben ser de ese producto y estar en almacén (se bloquean para que nadie las venda a la vez)
    perform 1 from cp_unidades where id = any(v_ids) for update;
    select string_agg(serie || ' (' || estado || ')', ', ') into v_malas
      from cp_unidades where id = any(v_ids) and (sku <> v_sku or estado <> 'en_almacen');
    if v_malas is not null then raise exception 'Estas botellas no se pueden surtir: %', v_malas; end if;
    if (select count(*) from cp_unidades where id = any(v_ids)) <> cardinality(v_ids) then raise exception 'Alguna botella escaneada ya no existe'; end if;
    if v_ub is not null then
      select string_agg(serie || ' (está en ' || public.cp_ub_nombre(ubicacion_id) || ')', ', ') into v_otra
        from cp_unidades where id = any(v_ids) and coalesce(ubicacion_id, v_princ) <> v_ub;
      if v_otra is not null then raise exception 'Estas botellas no están en %: %', public.cp_ub_nombre(v_ub), v_otra; end if;
    end if;

    insert into cp_ventas (fecha, sku, cantidad, precio_unit, cliente_folio, ubicacion_id)
    values (v_fecha, v_sku, v_cant, v_precio, v_cliente, v_ub) returning id into v_venta;
    v_ventas := v_ventas || v_venta;

    -- Botellas sin código: se les crea uno (solo botellas completas)
    v_nuevas := case when v_etiquetar then greatest(floor(v_cant)::int - cardinality(v_ids), 0) else 0 end;
    v_total_nuevas := v_total_nuevas + v_nuevas;
    if v_total_nuevas > 500 then raise exception 'Son más de 500 etiquetas nuevas en una salida; divídela en partes'; end if;
    if v_nuevas > 0 then
      with nuevas as (
        insert into cp_unidades (serie, sku, nota, ubicacion_id)
        select cp_codigo_unico(nextval('cp_unidades_seq')), v_sku, 'Etiquetada al vender', v_ub
        from generate_series(1, v_nuevas)
        returning id)
      select v_ids || coalesce(array_agg(id), '{}') into v_ids from nuevas;
    end if;

    update cp_unidades set estado = 'vendida', fecha_venta = v_fecha, cliente_folio = v_cliente, precio_venta = v_precio, venta_id = v_venta
     where id = any(v_ids);
    v_todas := v_todas || v_ids;
  end loop;

  return jsonb_build_object(
    'ventas', coalesce((select jsonb_agg(to_jsonb(v) order by v.id) from cp_ventas v where v.id = any(v_ventas)), '[]'),
    'unidades', coalesce((select jsonb_agg(to_jsonb(u) order by u.id) from cp_unidades u where u.id = any(v_todas)), '[]'));
end $$;
revoke execute on function public.cp_registrar_salida(jsonb) from public, anon;
grant execute on function public.cp_registrar_salida(jsonb) to authenticated;


drop function if exists public.cp_recibir_traspaso(bigint, jsonb, text);

create or replace function public.cp_crear_traspaso(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_id bigint; v_folio text; x jsonb; v_sku text; v_cant numeric; v_item bigint; v_ids bigint[]; v_malas text; v_princ bigint;
  v_origen bigint := (p->>'origen_id')::bigint; v_destino bigint := (p->>'destino_id')::bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if v_origen is null or v_destino is null then raise exception 'Elige de dónde sale y a dónde llega'; end if;
  if v_origen = v_destino then raise exception 'El origen y el destino son la misma ubicación'; end if;
  if not exists (select 1 from cp_ubicaciones where id = v_origen) then raise exception 'La ubicación de origen no existe'; end if;
  if not exists (select 1 from cp_ubicaciones where id = v_destino and activa) then raise exception 'La ubicación de destino no existe o está desactivada'; end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then raise exception 'El traspaso no tiene productos'; end if;
  select id into v_princ from cp_ubicaciones where principal;

  v_folio := 'TRP-' || lpad(nextval('public.cp_traspasos_seq')::text, 4, '0');
  insert into cp_traspasos (folio, fecha, origen_id, destino_id, nota)
  values (v_folio, coalesce(nullif(p->>'fecha', '')::date, current_date), v_origen, v_destino, nullif(trim(p->>'nota'), ''))
  returning id into v_id;
  perform set_config('cp.doc', v_folio, true);
  perform set_config('cp.desde', public.cp_ub_nombre(v_origen), true);
  perform set_config('cp.hacia', public.cp_ub_nombre(v_destino), true);

  for x in select i from jsonb_array_elements(p->'items') i loop
    v_sku := x->>'sku'; v_cant := (x->>'cantidad')::numeric;
    if not exists (select 1 from cp_productos where sku = v_sku) then raise exception 'El producto % no existe', v_sku; end if;
    if v_cant is null or v_cant <= 0 then raise exception 'Cantidad inválida en %', v_sku; end if;
    insert into cp_traspaso_items (traspaso_id, sku, cantidad, costo_unit, precio_unit)
    values (v_id, v_sku, v_cant, nullif(x->>'costo_unit', '')::numeric, nullif(x->>'precio_unit', '')::numeric)
    returning id into v_item;

    -- Botellas con código que viajan en este renglón (opcional)
    v_ids := coalesce((select array_agg(distinct (e)::bigint) from jsonb_array_elements_text(coalesce(x->'unidades', '[]')) e), '{}');
    if cardinality(v_ids) > v_cant then raise exception 'Hay más botellas con código (%) que cantidad enviada (%) de %', cardinality(v_ids), v_cant, v_sku; end if;
    if cardinality(v_ids) > 0 then
      perform 1 from cp_unidades where id = any(v_ids) for update;
      if (select count(*) from cp_unidades where id = any(v_ids)) <> cardinality(v_ids) then raise exception 'Alguna botella escaneada ya no existe'; end if;
      select string_agg(serie || ' (' || estado || ')', ', ') into v_malas from cp_unidades where id = any(v_ids) and (sku <> v_sku or estado <> 'en_almacen');
      if v_malas is not null then raise exception 'Estas botellas no se pueden enviar: %', v_malas; end if;
      select string_agg(serie || ' (está en ' || public.cp_ub_nombre(ubicacion_id) || ')', ', ') into v_malas from cp_unidades where id = any(v_ids) and coalesce(ubicacion_id, v_princ) <> v_origen;
      if v_malas is not null then raise exception 'Estas botellas no están en %: %', public.cp_ub_nombre(v_origen), v_malas; end if;
      insert into cp_traspaso_unidades (traspaso_id, item_id, unidad_id) select v_id, v_item, unnest(v_ids);
      update cp_unidades set estado = 'en_transito' where id = any(v_ids);
    end if;
  end loop;
  perform set_config('cp.doc', '', true); perform set_config('cp.desde', '', true); perform set_config('cp.hacia', '', true);

  if coalesce((p->>'recibir_ya')::boolean, false) then
    perform public.cp_recibir_traspaso(v_id, null, null, null);
  end if;
  return public.cp_traspaso_json(v_id);
end $$;

-- p_recibidas = [ { item_id, cantidad } ]: cuántas botellas llegaron por renglón (por omisión, todas menos las con código que no se escanearon).
-- p_unidades_recibidas: botellas con código que se escanearon al llegar; las que no, quedan EXTRAVIADAS (estado propio, con su historial).
-- Sin p_unidades_recibidas se entiende que todas las botellas con código llegaron.
create or replace function public.cp_recibir_traspaso(p_id bigint, p_recibidas jsonb default null, p_nota text default null, p_unidades_recibidas bigint[] default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  t cp_traspasos; i cp_traspaso_items; v_rec numeric; v_dado jsonb; v_todas bigint[]; v_llegaron bigint[]; v_faltan bigint[]; v_cod int; v_cod_ok int;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into t from cp_traspasos where id = p_id for update;
  if not found then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'El traspaso % ya está %', t.folio, lower(t.estatus); end if;
  v_todas := coalesce((select array_agg(unidad_id) from cp_traspaso_unidades where traspaso_id = p_id), '{}');
  if p_unidades_recibidas is null then v_llegaron := v_todas;
  else
    v_llegaron := coalesce((select array_agg(distinct e) from unnest(p_unidades_recibidas) e), '{}');
    if exists (select 1 from unnest(v_llegaron) e where e <> all(v_todas)) then raise exception 'Alguna botella escaneada no pertenece a este traspaso'; end if;
  end if;
  v_faltan := coalesce((select array_agg(e) from unnest(v_todas) e where e <> all(v_llegaron)), '{}');

  for i in select * from cp_traspaso_items where traspaso_id = p_id order by id loop
    v_dado := (select e from jsonb_array_elements(coalesce(p_recibidas, '[]')) e where (e->>'item_id')::bigint = i.id limit 1);
    v_cod := (select count(*) from cp_traspaso_unidades where item_id = i.id);
    v_cod_ok := (select count(*) from cp_traspaso_unidades where item_id = i.id and unidad_id = any(v_llegaron));
    v_rec := case when v_dado is null then i.cantidad - (v_cod - v_cod_ok) else (v_dado->>'cantidad')::numeric end;
    if v_rec is null or v_rec < 0 then raise exception 'Cantidad recibida inválida en %', i.sku; end if;
    if v_rec > i.cantidad then raise exception 'No se puede recibir más de lo enviado en % (enviado %, recibido %)', i.sku, i.cantidad, v_rec; end if;
    if v_rec < v_cod_ok then raise exception 'En % se escanearon % botellas con código, pero la cantidad recibida es %', i.sku, v_cod_ok, v_rec; end if;
    if v_rec > i.cantidad - (v_cod - v_cod_ok) then raise exception 'En % faltan % botellas con código; no pueden llegar % de %', i.sku, v_cod - v_cod_ok, v_rec, i.cantidad; end if;
    update cp_traspaso_items set cantidad_recibida = v_rec where id = i.id;
    if v_rec < i.cantidad then
      insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (current_date, i.sku, v_rec - i.cantidad, 'correccion', 'Faltante en traspaso ' || t.folio, t.folio, t.destino_id);
    end if;
  end loop;

  if cardinality(v_todas) > 0 then
    perform set_config('cp.doc', t.folio, true);
    perform set_config('cp.desde', public.cp_ub_nombre(t.origen_id), true);
    perform set_config('cp.hacia', public.cp_ub_nombre(t.destino_id), true);
    update cp_traspaso_unidades set recibida = (unidad_id = any(v_llegaron)) where traspaso_id = p_id;
    update cp_unidades set estado = 'en_almacen', ubicacion_id = t.destino_id where id = any(v_llegaron);
    update cp_unidades set estado = 'extraviada', ubicacion_id = t.destino_id where id = any(v_faltan);
    perform set_config('cp.doc', '', true); perform set_config('cp.desde', '', true); perform set_config('cp.hacia', '', true);
  end if;
  update cp_traspasos set estatus = 'Recibido', fecha_recibido = current_date, nota_recibo = nullif(trim(p_nota), '') where id = p_id;
  return public.cp_traspaso_json(p_id);
end $$;

create or replace function public.cp_cancelar_traspaso(p_id bigint, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare t cp_traspasos;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into t from cp_traspasos where id = p_id for update;
  if not found then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'Solo se puede cancelar un traspaso en tránsito (este está %)', lower(t.estatus); end if;
  perform set_config('cp.doc', t.folio, true);
  perform set_config('cp.desde', public.cp_ub_nombre(t.destino_id), true);
  perform set_config('cp.hacia', public.cp_ub_nombre(t.origen_id), true);
  perform set_config('cp.tipo_tr', 'cancelado', true);
  perform set_config('cp.motivo', coalesce(nullif(trim(p_motivo), ''), 'Traspaso cancelado'), true);
  update cp_unidades set estado = 'en_almacen' where id in (select unidad_id from cp_traspaso_unidades where traspaso_id = p_id) and estado = 'en_transito';
  perform set_config('cp.doc', '', true); perform set_config('cp.desde', '', true); perform set_config('cp.hacia', '', true);
  perform set_config('cp.tipo_tr', '', true); perform set_config('cp.motivo', '', true);
  update cp_traspasos set estatus = 'Cancelado', nota_recibo = nullif(trim(p_motivo), '') where id = p_id;
  return public.cp_traspaso_json(p_id);
end $$;

-- Deshace una merma, una muestra o un extravío: la botella vuelve al almacén (a su ubicación) y se anota un ajuste de +1.
create or replace function public.cp_regresar_botella(p_unidad bigint, p_motivo text default null)
returns public.cp_unidades language plpgsql security definer set search_path to 'public' as $$
declare u public.cp_unidades; v_antes text;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  select * into u from cp_unidades where id = p_unidad for update;
  if not found then raise exception 'La botella no existe'; end if;
  if u.estado not in ('merma', 'muestra', 'extraviada') then raise exception 'La botella % no está dada de baja (está %)', u.serie, u.estado; end if;
  v_antes := u.estado;
  perform set_config('cp.motivo', trim(coalesce(p_motivo, '')), true);
  update cp_unidades set estado = 'en_almacen' where id = p_unidad returning * into u;
  insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
  values (current_date, u.sku, 1, 'correccion', coalesce(nullif(trim(p_motivo), ''), 'Botella regresada al almacén') || ' (estaba como ' || v_antes || ')', u.serie, u.ubicacion_id);
  perform set_config('cp.motivo', '', true);
  return u;
end $$;

revoke execute on function public.cp_crear_traspaso(jsonb) from public, anon;
grant execute on function public.cp_crear_traspaso(jsonb) to authenticated;
revoke execute on function public.cp_recibir_traspaso(bigint, jsonb, text, bigint[]) from public, anon;
grant execute on function public.cp_recibir_traspaso(bigint, jsonb, text, bigint[]) to authenticated;
revoke execute on function public.cp_cancelar_traspaso(bigint, text) from public, anon;
grant execute on function public.cp_cancelar_traspaso(bigint, text) to authenticated;
revoke execute on function public.cp_regresar_botella(bigint, text) from public, anon;
grant execute on function public.cp_regresar_botella(bigint, text) to authenticated;


create or replace function public.cp_reemplazar_todo(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare cot jsonb; v_cot bigint; v_agregadas int := 0; v_movs int := 0; v_series text[] := '{}'; v_huerfanas int;
  v_cod_prev jsonb; v_aju_prev jsonb; v_perdidos int := 0; v_tr_prev jsonb; v_tu_prev jsonb; tr jsonb;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  perform set_config('cp.restaurando', 'on', true);
  -- Respaldos viejos sin hojas de códigos o ajustes: se conservan los actuales (se guardan aquí y se vuelven a poner)
  if not p ? 'codigos' then v_cod_prev := (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from cp_codigos c); end if;
  if not p ? 'ajustes' then v_aju_prev := (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from cp_ajustes a); end if;

  -- Traspasos: si el respaldo no los trae (respaldos viejos) se conservan los actuales
  if not p ? 'traspasos' then
    v_tr_prev := (select coalesce(jsonb_agg(to_jsonb(t0) || jsonb_build_object('items', (select coalesce(jsonb_agg(to_jsonb(i0)), '[]') from cp_traspaso_items i0 where i0.traspaso_id = t0.id))), '[]') from cp_traspasos t0);
  end if;
  -- Las ubicaciones nunca se borran: solo se agregan las que falten (por nombre)
  insert into cp_ubicaciones (nombre, activa, orden)
  select trim(x->>'nombre'), coalesce((x->>'activa')::boolean, true), coalesce((x->>'orden')::int, 0)
  from jsonb_array_elements(coalesce(p->'ubicaciones', '[]')) x
  where nullif(trim(x->>'nombre'), '') is not null and not exists (select 1 from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'nombre')));
  -- Vínculos botella-traspaso: se guardan por folio y código para volver a ligarlos al final
  v_tu_prev := (select coalesce(jsonb_agg(jsonb_build_object('folio', t0.folio, 'serie', u0.serie, 'sku', i0.sku, 'recibida', l0.recibida)), '[]')
    from cp_traspaso_unidades l0 join cp_traspasos t0 on t0.id = l0.traspaso_id join cp_traspaso_items i0 on i0.id = l0.item_id join cp_unidades u0 on u0.id = l0.unidad_id);
  delete from cp_traspaso_items where true;
  delete from cp_traspasos where true;
  delete from cp_cotizacion_items where true;
  delete from cp_cotizaciones where true;
  delete from cp_lista_precios where true;
  delete from cp_ventas where true;
  delete from cp_compras where true;
  delete from cp_historial where true;
  delete from cp_cargas where true;
  delete from cp_codigos where true;
  delete from cp_ajustes where true;
  delete from cp_productos where true;  -- después de códigos y ajustes (tienen llave hacia productos)
  delete from cp_palabras_categoria where true;
  delete from cp_categorias where true;
  delete from cp_ieps_tramos where true;

  if p ? 'config' then
    update cp_config c set
      iva_tasa = coalesce((p->'config'->>'iva_tasa')::numeric, c.iva_tasa),
      sumar_iva = coalesce((p->'config'->>'sumar_iva')::boolean, c.sumar_iva),
      sumar_ieps = coalesce((p->'config'->>'sumar_ieps')::boolean, c.sumar_ieps),
      margen = coalesce((p->'config'->>'margen')::numeric, c.margen),
      tolerancia = coalesce((p->'config'->>'tolerancia')::numeric, c.tolerancia),
      alerta_salto = coalesce((p->'config'->>'alerta_salto')::numeric, c.alerta_salto),
      dias_promedio = coalesce((p->'config'->>'dias_promedio')::int, c.dias_promedio),
      umbral_comprar = coalesce((p->'config'->>'umbral_comprar')::numeric, c.umbral_comprar),
      umbral_caro = coalesce((p->'config'->>'umbral_caro')::numeric, c.umbral_caro),
      min_registros = coalesce((p->'config'->>'min_registros')::int, c.min_registros),
      empresa = coalesce(p->'config'->>'empresa', c.empresa),
      subtitulo = coalesce(p->'config'->>'subtitulo', c.subtitulo),
      atiende = coalesce(p->'config'->>'atiende', c.atiende),
      cot_vigencia_dias = coalesce((p->'config'->>'cot_vigencia_dias')::int, c.cot_vigencia_dias),
      cot_sumar_iva = coalesce((p->'config'->>'cot_sumar_iva')::boolean, c.cot_sumar_iva),
      cot_folio_prefijo = coalesce(p->'config'->>'cot_folio_prefijo', c.cot_folio_prefijo),
      cot_folio_siguiente = coalesce((p->'config'->>'cot_folio_siguiente')::int, c.cot_folio_siguiente),
      cot_folio_digitos = coalesce((p->'config'->>'cot_folio_digitos')::int, c.cot_folio_digitos),
      cot_notas = coalesce(p->'config'->>'cot_notas', c.cot_notas),
      cod_cuenta = coalesce(nullif(p->'config'->>'cod_cuenta', ''), c.cod_cuenta),
      cod_sitio = coalesce(nullif(p->'config'->>'cod_sitio', ''), c.cod_sitio),
      actualizado = now()
    where id = 1;
  end if;

  insert into cp_ieps_tramos (grado_desde, tasa, rango)
  select (x->>'grado_desde')::numeric, (x->>'tasa')::numeric, coalesce(x->>'rango','') from jsonb_array_elements(coalesce(p->'ieps_tramos','[]')) x;
  insert into cp_categorias (nombre, orden)
  select x->>'nombre', coalesce((x->>'orden')::int,0) from jsonb_array_elements(coalesce(p->'categorias','[]')) x;
  insert into cp_palabras_categoria (palabra, categoria, orden)
  select x->>'palabra', x->>'categoria', coalesce((x->>'orden')::int,0) from jsonb_array_elements(coalesce(p->'palabras_categoria','[]')) x;

  insert into cp_productos (sku, producto, categoria, marca, presentacion_ml, grado_alc, precio_ref_con_iva, fecha_ref, stock_min, stock_max, notas, codigo_proveedor, palabra_distintiva)
  select x->>'sku', x->>'producto', coalesce(nullif(x->>'categoria',''),'Otro'), nullif(x->>'marca',''),
    nullif(x->>'presentacion_ml','')::numeric, nullif(x->>'grado_alc','')::numeric, nullif(x->>'precio_ref_con_iva','')::numeric,
    nullif(x->>'fecha_ref','')::date, nullif(x->>'stock_min','')::numeric, nullif(x->>'stock_max','')::numeric,
    nullif(x->>'notas',''), nullif(x->>'codigo_proveedor',''), nullif(x->>'palabra_distintiva','')
  from jsonb_array_elements(coalesce(p->'productos','[]')) with ordinality as t(x, n) order by n;

  insert into cp_historial (fecha, sku, precio)
  select (x->>'fecha')::date, x->>'sku', (x->>'precio')::numeric from jsonb_array_elements(coalesce(p->'historial','[]')) x
  on conflict (sku, fecha) do nothing;

  insert into cp_compras (fecha, sku, cantidad, precio_lista, proveedor_factura, estatus, ubicacion_id)
  select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_lista')::numeric, nullif(x->>'proveedor_factura',''), coalesce(nullif(x->>'estatus',''),'Recibido'),
    (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion')))
  from jsonb_array_elements(coalesce(p->'compras','[]')) with ordinality as t(x, n) order by n;

  -- Ventas: se conserva su número (id) cuando el respaldo lo trae, para que las botellas sigan ligadas a su venta
  insert into cp_ventas (id, fecha, sku, cantidad, precio_unit, cliente_folio, ubicacion_id) overriding system value
  select coalesce(nullif(x->>'id','')::bigint, nextval(pg_get_serial_sequence('public.cp_ventas', 'id'))),
    (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, (x->>'precio_unit')::numeric, nullif(x->>'cliente_folio',''),
    (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion')))
  from jsonb_array_elements(coalesce(p->'ventas','[]')) with ordinality as t(x, n) order by n;
  -- el contador de ventas nunca retrocede (así una venta nueva no reutiliza el número de otra)
  perform setval(pg_get_serial_sequence('public.cp_ventas', 'id'),
    greatest((select coalesce(max(id), 1) from cp_ventas), (select last_value from cp_ventas_id_seq)), true);

  insert into cp_lista_precios (grupo, descripcion, tipo, precio_sin_iva, precio_con_iva, sku, enlace)
  select nullif(x->>'grupo',''), x->>'descripcion', nullif(x->>'tipo',''), nullif(x->>'precio_sin_iva','')::numeric, nullif(x->>'precio_con_iva','')::numeric,
    nullif(x->>'sku',''), nullif(x->>'enlace','')
  from jsonb_array_elements(coalesce(p->'lista_precios','[]')) with ordinality as t(x, n) order by n;

  if p ? 'codigos' then
    insert into cp_codigos (sku, codigo, tipo, unidades)
    select x->>'sku', x->>'codigo', coalesce(nullif(x->>'tipo',''),'botella'), coalesce(nullif(x->>'unidades','')::numeric,1) from jsonb_array_elements(p->'codigos') x;
  end if;
  if p ? 'ajustes' then
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', nullif(x->>'motivo',''), nullif(x->>'lote',''),
      (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion'))) from jsonb_array_elements(p->'ajustes') x;
  end if;
  if v_cod_prev is not null then
    insert into cp_codigos (sku, codigo, tipo, unidades)
    select x->>'sku', x->>'codigo', x->>'tipo', (x->>'unidades')::numeric from jsonb_array_elements(v_cod_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_cod_prev) - (select count(*) from cp_codigos);
  end if;
  if v_aju_prev is not null then
    insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
    select (x->>'fecha')::date, x->>'sku', (x->>'cantidad')::numeric, x->>'tipo', x->>'motivo', x->>'lote', nullif(x->>'ubicacion_id','')::bigint from jsonb_array_elements(v_aju_prev) x
    where exists (select 1 from cp_productos pr where pr.sku = x->>'sku');
    v_perdidos := v_perdidos + jsonb_array_length(v_aju_prev) - (select count(*) from cp_ajustes);
  end if;

  -- Traspasos con sus renglones. Del respaldo: ubicaciones por nombre. Los conservados ya traen sus ids.
  if p ? 'traspasos' then
    for tr in select x from jsonb_array_elements(p->'traspasos') x loop
      declare v_t bigint; v_o bigint; v_d bigint;
      begin
        select u.id into v_o from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(tr->>'origen'));
        select u.id into v_d from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(tr->>'destino'));
        if v_o is null or v_d is null or v_o = v_d then continue; end if;
        insert into cp_traspasos (folio, fecha, origen_id, destino_id, estatus, nota, fecha_recibido, nota_recibo)
        values (tr->>'folio', coalesce(nullif(tr->>'fecha','')::date, current_date), v_o, v_d, coalesce(nullif(tr->>'estatus',''), 'En tránsito'),
          nullif(tr->>'nota',''), nullif(tr->>'fecha_recibido','')::date, nullif(tr->>'nota_recibo','')) returning id into v_t;
        insert into cp_traspaso_items (traspaso_id, sku, cantidad, cantidad_recibida, costo_unit, precio_unit)
        select v_t, i->>'sku', (i->>'cantidad')::numeric, nullif(i->>'cantidad_recibida','')::numeric, nullif(i->>'costo_unit','')::numeric, nullif(i->>'precio_unit','')::numeric
        from jsonb_array_elements(coalesce(tr->'items','[]')) i where exists (select 1 from cp_productos pr where pr.sku = i->>'sku');
      end;
    end loop;
  elsif v_tr_prev is not null then
    for tr in select x from jsonb_array_elements(v_tr_prev) x loop
      declare v_t bigint;
      begin
        insert into cp_traspasos (folio, fecha, origen_id, destino_id, estatus, nota, fecha_recibido, nota_recibo)
        values (tr->>'folio', coalesce(nullif(tr->>'fecha','')::date, current_date), (tr->>'origen_id')::bigint, (tr->>'destino_id')::bigint, coalesce(nullif(tr->>'estatus',''), 'En tránsito'),
          nullif(tr->>'nota',''), nullif(tr->>'fecha_recibido','')::date, nullif(tr->>'nota_recibo','')) returning id into v_t;
        insert into cp_traspaso_items (traspaso_id, sku, cantidad, cantidad_recibida, costo_unit, precio_unit)
        select v_t, i->>'sku', (i->>'cantidad')::numeric, nullif(i->>'cantidad_recibida','')::numeric, nullif(i->>'costo_unit','')::numeric, nullif(i->>'precio_unit','')::numeric
        from jsonb_array_elements(coalesce(tr->'items','[]')) i where exists (select 1 from cp_productos pr where pr.sku = i->>'sku');
      end;
    end loop;
  end if;
  -- El consecutivo de traspasos nunca retrocede
  perform setval('public.cp_traspasos_seq', greatest((select last_value from cp_traspasos_seq),
    coalesce((select max(substr(folio, 5)::bigint) from cp_traspasos where folio ~ '^TRP-[0-9]+$'), 1)), true);

  for cot in select x from jsonb_array_elements(coalesce(p->'cotizaciones','[]')) x loop
    insert into cp_cotizaciones (folio, fecha, cliente, contacto, entrega, forma_pago, vigencia_dias, sumar_iva, iva_tasa, notas)
    values (cot->>'folio', (cot->>'fecha')::date, cot->>'cliente', cot->>'contacto', cot->>'entrega', cot->>'forma_pago',
      coalesce((cot->>'vigencia_dias')::int,3), coalesce((cot->>'sumar_iva')::boolean,true), coalesce((cot->>'iva_tasa')::numeric,0.16), cot->>'notas')
    returning id into v_cot;
    insert into cp_cotizacion_items (cotizacion_id, orden, sku, producto, marca, cantidad, precio_unit, descuento, precio_manual)
    select v_cot, coalesce((i->>'orden')::int,0), nullif(i->>'sku',''), i->>'producto', i->>'marca', (i->>'cantidad')::numeric,
      (i->>'precio_unit')::numeric, coalesce((i->>'descuento')::numeric,0), coalesce((i->>'precio_manual')::boolean,false)
    from jsonb_array_elements(coalesce(cot->'items','[]')) i;
  end loop;

  -- Botellas con código: nunca se borran. Solo se agregan las del respaldo cuyo código no existe ya, con su bitácora.
  if p ? 'botellas' then
    with nuevas as (
      insert into cp_unidades (serie, sku, estado, fecha_alta, folio_compra, lote, impresa, fecha_venta, cliente_folio, precio_venta, venta_id, nota, creado, ubicacion_id)
      select x->>'serie', x->>'sku', coalesce(nullif(x->>'estado',''), 'en_almacen'), coalesce(nullif(x->>'fecha_alta','')::date, current_date),
        nullif(x->>'folio_compra',''), nullif(x->>'lote',''), coalesce((x->>'impresa')::boolean, false), nullif(x->>'fecha_venta','')::date,
        nullif(x->>'cliente_folio',''), nullif(x->>'precio_venta','')::numeric, nullif(x->>'venta_id','')::bigint, nullif(x->>'nota',''),
        coalesce(nullif(x->>'creado','')::timestamptz, now()),
        (select u.id from cp_ubicaciones u where lower(trim(u.nombre)) = lower(trim(x->>'ubicacion')))
      from jsonb_array_elements(p->'botellas') x
      where nullif(x->>'serie','') is not null and not exists (select 1 from cp_unidades u where u.serie = x->>'serie')
      on conflict (serie) do nothing
      returning serie)
    select coalesce(array_agg(serie), '{}') into v_series from nuevas;
    v_agregadas := cardinality(v_series);

    if p ? 'bitacora_botellas' and v_agregadas > 0 then
      insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, usuario, desde, hacia, documento, venta_id, cliente, precio, peso_g, evidencia_url, nota)
      select u.id, x->>'serie', coalesce(nullif(x->>'sku',''), u.sku), x->>'tipo', coalesce(nullif(x->>'fecha','')::date, current_date),
        coalesce(nullif(x->>'creado','')::timestamptz, now()), nullif(x->>'usuario','')::uuid, nullif(x->>'desde',''), nullif(x->>'hacia',''),
        nullif(x->>'documento',''), nullif(x->>'venta_id','')::bigint, nullif(x->>'cliente',''), nullif(x->>'precio','')::numeric,
        nullif(x->>'peso_g','')::numeric, nullif(x->>'evidencia_url',''), nullif(x->>'nota','')
      from jsonb_array_elements(p->'bitacora_botellas') with ordinality as t(x, n)
      join cp_unidades u on u.serie = x->>'serie'
      where x->>'serie' = any(v_series)
      order by n;
      get diagnostics v_movs = row_count;
    end if;
    -- Botellas agregadas sin ninguna anotación en el respaldo: al menos su alta
    insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, creado, hacia, documento, nota)
    select u.id, u.serie, u.sku, 'alta', u.fecha_alta, u.creado, (select cod_sitio from cp_config where id = 1), u.folio_compra, 'Restaurada de un respaldo'
    from cp_unidades u where u.serie = any(v_series) and not exists (select 1 from cp_unidad_movs m where m.unidad_id = u.id);
  end if;
  -- Botellas que viajan en traspasos: se vuelven a ligar (las guardadas y las del respaldo), por folio y código
  insert into cp_traspaso_unidades (traspaso_id, item_id, unidad_id, recibida)
  select t.id, i.id, u.id, nullif(x->>'recibida', '')::boolean
  from jsonb_array_elements(v_tu_prev || coalesce(p->'traspaso_unidades', '[]')) x
  join cp_traspasos t on t.folio = x->>'folio'
  join cp_unidades u on u.serie = x->>'serie'
  join lateral (select id from cp_traspaso_items where traspaso_id = t.id and sku = x->>'sku' order by id limit 1) i on true
  on conflict (traspaso_id, unidad_id) do nothing;
  -- El consecutivo de códigos nunca retrocede
  perform setval('public.cp_unidades_seq', greatest((select last_value from cp_unidades_seq),
    coalesce((select max(substr(serie, 7, 9)::bigint) from cp_unidades where serie ~ '^[0-9]{16}$'), 1)), true);

  select count(*) into v_huerfanas from cp_unidades u where u.estado = 'vendida' and u.venta_id is not null
    and not exists (select 1 from cp_ventas v where v.id = u.venta_id);
  perform set_config('cp.restaurando', 'off', true);

  return jsonb_build_object(
    'productos', (select count(*) from cp_productos), 'historial', (select count(*) from cp_historial),
    'compras', (select count(*) from cp_compras), 'ventas', (select count(*) from cp_ventas),
    'lista_precios', (select count(*) from cp_lista_precios), 'cotizaciones', (select count(*) from cp_cotizaciones),
    'botellas_agregadas', v_agregadas, 'anotaciones_agregadas', v_movs,
    'traspasos', (select count(*) from cp_traspasos), 'botellas_total', (select count(*) from cp_unidades), 'botellas_sin_venta', v_huerfanas,
    'codigos_ajustes_perdidos', v_perdidos);
end $$;
revoke execute on function public.cp_reemplazar_todo(jsonb) from public, anon;
grant execute on function public.cp_reemplazar_todo(jsonb) to authenticated;

-- ########## 2026-11-22_control_por_peso.sql ##########
-- Control de inventario por peso (botellas abiertas en barra). SOLO AGREGA: tablas nuevas y columnas opcionales.
-- Nada de lo que ya existe cambia. Se puede ejecutar más de una vez.
--
-- Lógica (mapa del usuario, 21/11/2026; misma fórmula que control-precios/js/peso.js):
--  * Alta: la botella se pesa LLENA Y CERRADA. líquido_g = presentación_ml × densidad de su categoría.
--    tara_g (vidrio) = peso_lleno_g − líquido_g. gramos_shot = shot_ml × densidad.
--  * Pesaje: real_g = peso en báscula − tara. teórico_g = líquido de partida − shots vendidos (Wansoft) × gramos_shot,
--    donde el líquido de partida es el real del pesaje anterior (o el líquido lleno si es el primero).
--    diferencia = real − teórico; |diferencia| ≤ tolerancia → Cuadra; falta → Merma; sobra → Sobrante.
--    La tolerancia es un % del líquido de la botella llena (5% por defecto, editable en Configuración).
--  * Nunca se acepta el alta de una botella abierta: casilla de sello obligatoria, tara mínima de 50 g y la tara debe
--    parecerse a la de otras botellas del mismo producto (si le falta líquido, el vidrio "pesa menos" y se rechaza).
--  * La base recalcula todo al guardar (no confía en lo que manda la pantalla). Los pesajes no se editan ni se borran.
--  * Si la botella tiene código único Socaire, cada alta y pesaje queda también en su bitácora (cp_unidad_movs, lectura_peso).
--
-- Densidades de referencia precargadas (g/ml), editables en Configuración → Categorías:
--  Fuente principal: Food Standards Australia New Zealand (FSANZ), "Specific gravities", Nutrition Panel Calculator
--  https://www.foodstandards.gov.au/business/labelling/nutrition-panel-calculator/specific-gravities
--    Brandy 0.96, Gin 0.95, Rum 0.96, Vodka 0.96, Whisky 0.95, Liqueur clear 1.17, Liqueur cream-based 1.06,
--    Alcoholic bitters 0.94, Beer 1.01, Wine red 0.99, Wine white dry 0.99, Wine rose 1.00, Wine sparkling 1.00.
--  Tequila y Mezcal (no vienen en FSANZ): destilados sin azúcar de 38–40 % vol; densidad de agua-alcohol a 20 °C
--  según las Tablas Alcoholimétricas Internacionales (OIML R 22): ≈ 0.95 g/ml.
--  Son valores típicos: un licor muy dulce o un destilado de 50 % vol cambia. Si se conoce el dato exacto, se edita.

-- ---------- Configuración ----------
alter table public.cp_config add column if not exists shot_ml numeric not null default 44;
alter table public.cp_config add column if not exists peso_tolerancia numeric not null default 0.05;
alter table public.cp_config drop constraint if exists cp_config_shot_ml_check;
alter table public.cp_config add constraint cp_config_shot_ml_check check (shot_ml > 0 and shot_ml <= 500);
alter table public.cp_config drop constraint if exists cp_config_peso_tolerancia_check;
alter table public.cp_config add constraint cp_config_peso_tolerancia_check check (peso_tolerancia >= 0 and peso_tolerancia <= 0.5);

-- ---------- Densidad por categoría ----------
-- Tabla aparte (no columna en cp_categorias) para que restaurar un respaldo, que borra y vuelve a crear las categorías,
-- no pierda las densidades.
create table if not exists public.cp_densidades (
  categoria text primary key,
  densidad numeric not null check (densidad > 0.5 and densidad < 2),
  fuente text,
  actualizado timestamptz not null default now()
);
alter table public.cp_densidades enable row level security;
drop policy if exists cp_densidades_dueno on public.cp_densidades;
create policy cp_densidades_dueno on public.cp_densidades for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());

insert into public.cp_densidades (categoria, densidad, fuente) values
  ('Vino tinto', 0.99, 'FSANZ: Wine, red'),
  ('Vino blanco', 0.99, 'FSANZ: Wine, white, dry'),
  ('Vino rosado', 1.00, 'FSANZ: Wine, rose'),
  ('Espumoso', 1.00, 'FSANZ: Wine, red or white, sparkling'),
  ('Tequila', 0.95, 'OIML R 22: agua-alcohol 38-40 % vol a 20 °C'),
  ('Mezcal', 0.95, 'OIML R 22: agua-alcohol 38-40 % vol a 20 °C'),
  ('Whisky', 0.95, 'FSANZ: Whisky'),
  ('Ron', 0.96, 'FSANZ: Rum'),
  ('Vodka', 0.96, 'FSANZ: Vodka'),
  ('Ginebra', 0.95, 'FSANZ: Gin'),
  ('Licor', 1.17, 'FSANZ: Liqueur, clear'),
  ('Licor de crema', 1.06, 'FSANZ: Liqueur, cream-based'),
  ('Aperitivo', 0.94, 'FSANZ: Beverage, alcoholic bitters'),
  ('Brandy / Cognac', 0.96, 'FSANZ: Brandy'),
  ('Cerveza', 1.01, 'FSANZ: Beer')
on conflict (categoria) do nothing;

-- Categoría nueva para los licores de crema (densidad distinta a los licores claros).
insert into public.cp_categorias (nombre, orden)
select 'Licor de crema', coalesce((select max(orden) from public.cp_categorias where nombre <> 'Otro'), 0) + 1
where not exists (select 1 from public.cp_categorias where nombre = 'Licor de crema');

-- ---------- Botellas en control por peso ----------
create table if not exists public.cp_botellas_peso (
  id bigint generated always as identity primary key,
  sku text not null,                       -- sin llave a cp_productos: restaurar un respaldo borra y recrea el catálogo
  producto text,
  categoria text,
  unidad_id bigint references public.cp_unidades(id) on delete restrict,  -- botella con código único Socaire (opcional)
  ubicacion_id bigint references public.cp_ubicaciones(id) on delete restrict,
  presentacion_ml numeric not null check (presentacion_ml > 0),
  densidad numeric not null check (densidad > 0.5 and densidad < 2),   -- se congela al dar de alta
  peso_lleno_g numeric not null check (peso_lleno_g > 0),
  liquido_g numeric not null,
  tara_g numeric not null check (tara_g >= 50),
  shot_ml numeric not null check (shot_ml > 0),
  gramos_shot numeric not null check (gramos_shot > 0),
  shots numeric not null,
  sellada boolean not null check (sellada),  -- nunca se acepta una botella abierta
  estado text not null default 'En barra' check (estado in ('En barra', 'Terminada')),
  fecha_alta date not null default current_date,
  fecha_fin date,
  nota text,
  creado timestamptz not null default now(),
  usuario uuid default auth.uid()
);
create index if not exists cp_botellas_peso_sku on public.cp_botellas_peso (sku);
create unique index if not exists cp_botellas_peso_unidad_uq on public.cp_botellas_peso (unidad_id) where unidad_id is not null;

create table if not exists public.cp_pesajes (
  id bigint generated always as identity primary key,
  botella_id bigint not null references public.cp_botellas_peso(id) on delete restrict,
  fecha date not null default current_date,
  peso_bruto_g numeric not null check (peso_bruto_g > 0),
  shots_vendidos numeric not null check (shots_vendidos >= 0),  -- según Wansoft, desde el pesaje anterior
  folio_wansoft text,                                         -- corte o reporte de Wansoft de donde salen los shots
  base_g numeric not null,
  teorico_g numeric not null,
  real_g numeric not null,
  diferencia_g numeric not null,
  tolerancia_g numeric not null,
  resultado text not null check (resultado in ('Cuadra', 'Merma', 'Sobrante')),
  nota text,
  creado timestamptz not null default now(),
  usuario uuid default auth.uid()
);
create index if not exists cp_pesajes_botella on public.cp_pesajes (botella_id, id);

alter table public.cp_botellas_peso enable row level security;
alter table public.cp_pesajes enable row level security;
drop policy if exists cp_botellas_peso_dueno on public.cp_botellas_peso;
create policy cp_botellas_peso_dueno on public.cp_botellas_peso for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());
-- Pesajes: ver y anotar; nunca editar ni borrar.
drop policy if exists cp_pesajes_ver on public.cp_pesajes;
create policy cp_pesajes_ver on public.cp_pesajes for select to authenticated using (public.cp_es_dueno());
drop policy if exists cp_pesajes_anotar on public.cp_pesajes;
create policy cp_pesajes_anotar on public.cp_pesajes for insert to authenticated with check (public.cp_es_dueno());

create or replace function public.cp_pesajes_inmutable()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  raise exception 'Los pesajes no se pueden modificar ni borrar';
end $$;
drop trigger if exists cp_pesajes_inmutable on public.cp_pesajes;
create trigger cp_pesajes_inmutable before update or delete on public.cp_pesajes
  for each row execute function public.cp_pesajes_inmutable();

-- ---------- Alta: la base calcula y valida ----------
create or replace function public.cp_botellas_peso_alta()
returns trigger language plpgsql set search_path to 'public' as $$
declare v_tol numeric; v_ref numeric; v_tolg numeric;
begin
  if tg_op = 'UPDATE' then
    -- Después del alta solo cambia el estado, la fecha de fin y la nota.
    if (new.sku, new.unidad_id, new.presentacion_ml, new.densidad, new.peso_lleno_g, new.shot_ml, new.sellada)
       is distinct from (old.sku, old.unidad_id, old.presentacion_ml, old.densidad, old.peso_lleno_g, old.shot_ml, old.sellada) then
      raise exception 'Los datos del alta de una botella no se cambian. Si se capturó mal y aún no tiene pesajes, bórrala y dala de alta otra vez.';
    end if;
    new.liquido_g := old.liquido_g; new.tara_g := old.tara_g; new.gramos_shot := old.gramos_shot; new.shots := old.shots;
    return new;
  end if;
  if new.sellada is not true then
    raise exception 'Solo se dan de alta botellas llenas, cerradas y con su sello. Una botella abierta no se acepta.';
  end if;
  new.liquido_g := round(new.presentacion_ml * new.densidad, 1);
  new.tara_g := round(new.peso_lleno_g - new.liquido_g, 1);
  new.gramos_shot := round(new.shot_ml * new.densidad, 2);
  new.shots := floor(new.presentacion_ml / new.shot_ml + 1e-9);
  if new.tara_g < 50 then
    raise exception 'La botella pesa casi lo mismo que su líquido (% g): no está llena o el peso está mal escrito.', new.liquido_g;
  end if;
  select coalesce(peso_tolerancia, 0.05) into v_tol from cp_config where id = 1;
  select avg(tara_g) into v_ref from cp_botellas_peso where sku = new.sku;
  v_tolg := coalesce(v_tol, 0.05) * new.liquido_g;
  if v_ref is not null and abs(new.tara_g - v_ref) > v_tolg then
    raise exception 'El vidrio de esta botella saldría de % g y las otras del mismo producto pesan % g: puede estar abierta o incompleta. No se acepta.',
      new.tara_g, round(v_ref, 1);
  end if;
  return new;
end $$;
drop trigger if exists cp_botellas_peso_alta on public.cp_botellas_peso;
create trigger cp_botellas_peso_alta before insert or update on public.cp_botellas_peso
  for each row execute function public.cp_botellas_peso_alta();

-- ---------- Pesaje: la base calcula teórico, real y resultado ----------
create or replace function public.cp_pesajes_calcular()
returns trigger language plpgsql set search_path to 'public' as $$
declare b cp_botellas_peso; v_tol numeric; v_base numeric;
begin
  select * into b from cp_botellas_peso where id = new.botella_id for update;
  if not found then raise exception 'La botella no existe'; end if;
  if b.estado <> 'En barra' then raise exception 'La botella ya está terminada'; end if;
  select coalesce(peso_tolerancia, 0.05) into v_tol from cp_config where id = 1;
  v_tol := coalesce(v_tol, 0.05);
  select real_g into v_base from cp_pesajes where botella_id = b.id order by id desc limit 1;
  new.base_g := round(coalesce(v_base, b.liquido_g), 1);
  new.real_g := round(new.peso_bruto_g - b.tara_g, 1);
  new.tolerancia_g := round(v_tol * b.liquido_g, 1);
  if new.real_g < -new.tolerancia_g then
    raise exception 'La báscula marca menos (% g) que el vidrio solo (% g). Revisa que sea la botella correcta.', new.peso_bruto_g, b.tara_g;
  end if;
  if new.base_g - new.shots_vendidos * b.gramos_shot < -new.tolerancia_g then
    raise exception 'Wansoft registra más shots (%) de los que cabían en la botella. Revisa el corte.', new.shots_vendidos;
  end if;
  new.teorico_g := round(greatest(0, new.base_g - new.shots_vendidos * b.gramos_shot), 1);
  new.diferencia_g := round(new.real_g - new.teorico_g, 1);
  new.real_g := greatest(0, new.real_g);
  new.resultado := case when abs(new.diferencia_g) <= new.tolerancia_g then 'Cuadra'
                        when new.diferencia_g < 0 then 'Merma' else 'Sobrante' end;
  return new;
end $$;
drop trigger if exists cp_pesajes_calcular on public.cp_pesajes;
create trigger cp_pesajes_calcular before insert on public.cp_pesajes
  for each row execute function public.cp_pesajes_calcular();

-- ---------- Bitácora de la botella con código único ----------
create or replace function public.cp_peso_a_bitacora()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare u cp_unidades; v_bot cp_botellas_peso;
begin
  if tg_table_name = 'cp_botellas_peso' then
    if new.unidad_id is null then return new; end if;
    select * into u from cp_unidades where id = new.unidad_id;
    insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, peso_g, nota)
    values (u.id, u.serie, u.sku, 'lectura_peso', new.fecha_alta, new.peso_lleno_g,
            'Alta en control por peso (llena y cerrada). Tara ' || new.tara_g || ' g');
  else
    select * into v_bot from cp_botellas_peso where id = new.botella_id;
    if v_bot.unidad_id is null then return new; end if;
    select * into u from cp_unidades where id = v_bot.unidad_id;
    insert into cp_unidad_movs (unidad_id, serie, sku, tipo, fecha, documento, peso_g, nota)
    values (u.id, u.serie, u.sku, 'lectura_peso', new.fecha, new.folio_wansoft, new.peso_bruto_g,
            new.resultado || ': ' || new.shots_vendidos || ' shots vendidos, diferencia ' || new.diferencia_g || ' g');
  end if;
  return new;
end $$;
drop trigger if exists cp_botellas_peso_bitacora on public.cp_botellas_peso;
create trigger cp_botellas_peso_bitacora after insert on public.cp_botellas_peso
  for each row execute function public.cp_peso_a_bitacora();
drop trigger if exists cp_pesajes_bitacora on public.cp_pesajes;
create trigger cp_pesajes_bitacora after insert on public.cp_pesajes
  for each row execute function public.cp_peso_a_bitacora();

-- ########## 2026-12-28_items_y_recetas_wansoft.sql ##########
-- Items del menú de Wansoft que se cuentan (o no) en el control por peso, y sus recetas. SOLO AGREGA: dos tablas y una función.
-- Nada de lo que ya existe cambia. Se puede ejecutar más de una vez.
--
--  * cp_wansoft_items: un renglón por platillo o bebida de Wansoft (su clave). contar: true = se descuenta su receta;
--    false = no se cuenta; null = falta decidir.
--  * cp_wansoft_recetas: qué lleva cada item. ml null = un shot, del tamaño de la botella que está en barra.
--  * cp_wansoft_guardar: guarda items con sus recetas en una sola operación (todo o nada).

create table if not exists public.cp_wansoft_items (
  clave text primary key,
  nombre text not null,
  grupo text,
  contar boolean,
  actualizado timestamptz not null default now(),
  usuario uuid default auth.uid()
);
create table if not exists public.cp_wansoft_recetas (
  clave text not null references public.cp_wansoft_items(clave) on update cascade on delete cascade,
  sku text not null,                       -- sin llave a cp_productos: restaurar un respaldo borra y recrea el catálogo
  ml numeric check (ml > 0 and ml <= 1000),
  primary key (clave, sku)
);

alter table public.cp_wansoft_items enable row level security;
alter table public.cp_wansoft_recetas enable row level security;
drop policy if exists cp_wansoft_items_dueno on public.cp_wansoft_items;
create policy cp_wansoft_items_dueno on public.cp_wansoft_items for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());
drop policy if exists cp_wansoft_recetas_dueno on public.cp_wansoft_recetas;
create policy cp_wansoft_recetas_dueno on public.cp_wansoft_recetas for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());

-- p_items: [{ clave, nombre, grupo, contar, receta: [{ sku, ml }] }]. Sin "receta", la que tenga se conserva.
create or replace function public.cp_wansoft_guardar(p_items jsonb)
returns integer language plpgsql set search_path to 'public' as $$
declare x jsonb; n integer := 0;
begin
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    insert into cp_wansoft_items (clave, nombre, grupo, contar)
    values (x->>'clave', x->>'nombre', x->>'grupo', (x->>'contar')::boolean)
    on conflict (clave) do update set nombre = excluded.nombre, grupo = excluded.grupo, contar = excluded.contar, actualizado = now(), usuario = auth.uid();
    if jsonb_typeof(x->'receta') = 'array' then
      delete from cp_wansoft_recetas where clave = x->>'clave';
      insert into cp_wansoft_recetas (clave, sku, ml)
      select x->>'clave', r->>'sku', (r->>'ml')::numeric from jsonb_array_elements(x->'receta') r;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
-- Desde el 30/10/2026 Supabase ya no da acceso solo a las tablas nuevas: hay que otorgarlo. Qué filas se ven lo sigue decidiendo RLS.
grant select, insert, update, delete on public.cp_wansoft_items, public.cp_wansoft_recetas to authenticated;
revoke execute on function public.cp_wansoft_guardar(jsonb) from public, anon;
grant execute on function public.cp_wansoft_guardar(jsonb) to authenticated;

-- Que la API reconozca las tablas y la función nuevas sin esperar.
notify pgrst, 'reload schema';

-- ########## 2026-12-29_cocina.sql ##########
-- Inventario de cocina. SOLO AGREGA: tablas, funciones y permisos nuevos con prefijo coc_. No toca nada de lo cp_ (Barra).
-- Se puede ejecutar más de una vez. Reglas principales, todas aplicadas aquí y no solo en pantalla:
--   * operador: ve insumos, semanas, entradas, mermas y conteos. NO puede leer ventas, recetas, precios, cierres ni bitácora.
--   * una semana cerrada no se modifica; solo un administrador la reabre, con motivo, y queda en la bitácora.
--   * recetas y precios llevan fecha "desde": un cambio nunca alcanza una semana ya cerrada.

create table if not exists public.coc_cocinas (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) > 0),
  cocido_existe boolean not null default false,  -- cocido y crudos: false = se restan del teórico; true = cuentan como existencia
  creado timestamptz not null default now()
);
create table if not exists public.coc_accesos (
  cocina_id bigint not null references public.coc_cocinas(id) on delete cascade,
  correo text not null check (correo = lower(trim(correo)) and correo like '%@%'),
  rol text not null check (rol in ('admin', 'operador')),
  nombre text,
  creado timestamptz not null default now(),
  primary key (cocina_id, correo)
);
create table if not exists public.coc_insumos (
  id bigint generated always as identity primary key,
  cocina_id bigint not null references public.coc_cocinas(id) on delete cascade,
  nombre text not null check (length(trim(nombre)) > 0),
  grupo text,
  unidad text not null check (unidad in ('KG', 'LT', 'PZA')),
  controlar boolean not null default true,
  factor numeric not null default 1 check (factor > 0),
  tolerancia numeric not null default 0.03 check (tolerancia >= 0 and tolerancia <= 1),
  orden integer not null default 0,
  activo boolean not null default true,
  unique (cocina_id, nombre), unique (id, cocina_id)
);
create table if not exists public.coc_precios (
  cocina_id bigint not null,
  insumo_id bigint not null,
  desde date not null,
  costo numeric not null check (costo >= 0),   -- por unidad de inventario (kg, litro o pieza)
  primary key (insumo_id, desde),
  foreign key (insumo_id, cocina_id) references public.coc_insumos(id, cocina_id) on delete cascade
);
create table if not exists public.coc_platillos (
  id bigint generated always as identity primary key,
  cocina_id bigint not null references public.coc_cocinas(id) on delete cascade,
  clave text not null,                          -- nombre de Wansoft sin prefijo de canal, acentos ni mayúsculas
  nombre text not null,
  grupo text,
  precio_venta numeric check (precio_venta >= 0),
  unique (cocina_id, clave), unique (id, cocina_id)
);
-- Una versión por fecha. Sin renglones = no lleva insumos de inventario. Platillo sin ninguna versión = falta decidir.
create table if not exists public.coc_recetas (
  id bigint generated always as identity primary key,
  cocina_id bigint not null,
  platillo_id bigint not null,
  desde date not null,
  creado timestamptz not null default now(),
  usuario uuid default auth.uid(),
  unique (platillo_id, desde), unique (id, cocina_id),
  foreign key (platillo_id, cocina_id) references public.coc_platillos(id, cocina_id) on delete cascade
);
create table if not exists public.coc_receta_items (
  cocina_id bigint not null,
  receta_id bigint not null,
  insumo_id bigint not null,
  cantidad numeric not null check (cantidad > 0),
  unidad text not null check (unidad in ('g', 'ml', 'pza')),
  primary key (receta_id, insumo_id),
  foreign key (receta_id, cocina_id) references public.coc_recetas(id, cocina_id) on delete cascade,
  foreign key (insumo_id, cocina_id) references public.coc_insumos(id, cocina_id)
);
create table if not exists public.coc_semanas (
  id bigint generated always as identity primary key,
  cocina_id bigint not null references public.coc_cocinas(id) on delete cascade,
  lunes date not null check (extract(isodow from lunes) = 1),
  estado text not null default 'abierta' check (estado in ('abierta', 'cerrada')),
  origen text not null default 'app' check (origen in ('app', 'excel')),
  entregado_en timestamptz, entregado_por text,
  cerrada_en timestamptz, cerrada_por text,
  unique (cocina_id, lunes), unique (id, cocina_id)
);
create table if not exists public.coc_movimientos (
  id bigint generated always as identity primary key,
  cocina_id bigint not null,
  semana_id bigint not null,
  insumo_id bigint not null,
  tipo text not null check (tipo in ('entrada', 'merma')),
  cantidad numeric not null check (cantidad > 0),
  fecha date not null,
  nota text,
  correo text,
  creado timestamptz not null default now(),
  foreign key (semana_id, cocina_id) references public.coc_semanas(id, cocina_id) on delete cascade,
  foreign key (insumo_id, cocina_id) references public.coc_insumos(id, cocina_id)
);
create index if not exists coc_movimientos_semana on public.coc_movimientos (semana_id);
create table if not exists public.coc_conteos (
  cocina_id bigint not null,
  semana_id bigint not null,
  insumo_id bigint not null,
  inicial numeric check (inicial >= 0),         -- solo la primera vez, o si un administrador corrige el cierre anterior
  final numeric check (final >= 0),
  cocido numeric check (cocido >= 0),
  crudos numeric check (crudos >= 0),
  correo text,
  actualizado timestamptz not null default now(),
  primary key (semana_id, insumo_id),
  foreign key (semana_id, cocina_id) references public.coc_semanas(id, cocina_id) on delete cascade,
  foreign key (insumo_id, cocina_id) references public.coc_insumos(id, cocina_id)
);
create table if not exists public.coc_ventas (
  cocina_id bigint not null,
  semana_id bigint not null,
  platillo_id bigint not null,
  cantidad numeric not null,
  primary key (semana_id, platillo_id),
  foreign key (semana_id, cocina_id) references public.coc_semanas(id, cocina_id) on delete cascade,
  foreign key (platillo_id, cocina_id) references public.coc_platillos(id, cocina_id)
);
-- La foto de cada semana al cerrarla. Los reportes leen de aquí: cambiar recetas, precios o tolerancias no la mueve.
create table if not exists public.coc_cierres (
  cocina_id bigint not null,
  semana_id bigint not null,
  insumo_id bigint not null,
  inicial numeric, entrada numeric, merma numeric, cocido numeric, crudos numeric, venta numeric,
  final numeric, teorico numeric, existencia numeric, dif numeric, pct numeric,
  tolerancia numeric, costo numeric, estado text not null,
  primary key (semana_id, insumo_id),
  foreign key (semana_id, cocina_id) references public.coc_semanas(id, cocina_id) on delete cascade,
  foreign key (insumo_id, cocina_id) references public.coc_insumos(id, cocina_id)
);
create table if not exists public.coc_bitacora (
  id bigint generated always as identity primary key,
  cocina_id bigint not null references public.coc_cocinas(id) on delete cascade,
  semana_id bigint,
  accion text not null,
  detalle jsonb,
  correo text,
  fecha timestamptz not null default now()
);

-- ---------- Quién es y qué puede ----------
-- El correo se toma de la cuenta (ya confirmada), nunca de lo que mande la página.
create or replace function public.coc_correo() returns text language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
$$;
create or replace function public.coc_mias() returns setof bigint language sql stable security definer set search_path = '' as $$
  select a.cocina_id from public.coc_accesos a where a.correo = public.coc_correo()
$$;
create or replace function public.coc_admin() returns setof bigint language sql stable security definer set search_path = '' as $$
  select a.cocina_id from public.coc_accesos a where a.correo = public.coc_correo() and a.rol = 'admin'
$$;
create or replace function public.coc_exigir(p_cocina bigint, p_admin boolean) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_cocina is null or not exists (select 1 from public.coc_accesos a where a.cocina_id = p_cocina and a.correo = public.coc_correo() and (a.rol = 'admin' or not p_admin))
  then raise exception 'Sin permiso para esta acción.'; end if;
end $$;
create or replace function public.coc_mis_cocinas() returns table (id bigint, nombre text, cocido_existe boolean, rol text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.nombre, c.cocido_existe, a.rol from public.coc_accesos a join public.coc_cocinas c on c.id = a.cocina_id
  where a.correo = public.coc_correo() order by c.nombre
$$;
create or replace function public.coc_anotar(p_cocina bigint, p_semana bigint, p_accion text, p_detalle jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.coc_bitacora (cocina_id, semana_id, accion, detalle, correo) values (p_cocina, p_semana, p_accion, p_detalle, public.coc_correo())
$$;

-- ---------- Reglas al capturar ----------
create or replace function public.coc_proteger_captura() returns trigger language plpgsql security definer set search_path = '' as $$
declare f jsonb := to_jsonb(coalesce(new, old)); s public.coc_semanas; es_admin boolean; antes jsonb; despues jsonb;
begin
  select * into s from public.coc_semanas where id = (f->>'semana_id')::bigint for share;
  if not found then return coalesce(new, old); end if;             -- se está borrando la cocina completa
  if tg_op = 'UPDATE' and (new.semana_id, new.insumo_id, new.cocina_id) is distinct from (old.semana_id, old.insumo_id, old.cocina_id) then
    raise exception 'No se puede mover una captura a otra semana o insumo.'; end if;
  if current_setting('coc.importando', true) = 'si' then return coalesce(new, old); end if;
  if s.estado = 'cerrada' then raise exception 'La semana está cerrada. Un administrador puede reabrirla.'; end if;
  es_admin := exists (select 1 from public.coc_accesos a where a.cocina_id = s.cocina_id and a.correo = public.coc_correo() and a.rol = 'admin');
  if not es_admin and s.entregado_en is not null then raise exception 'El conteo ya se entregó. Pide a un administrador que te lo devuelva para corregir.'; end if;
  if tg_op <> 'DELETE' then
    if tg_table_name = 'coc_movimientos' then
      if new.fecha < s.lunes or new.fecha > s.lunes + 6 then raise exception 'La fecha no pertenece a esta semana.'; end if;
      if tg_op = 'UPDATE' then new.creado := old.creado; end if;
    else
      if not es_admin and new.inicial is distinct from (case when tg_op = 'UPDATE' then old.inicial end) and exists (
        select 1 from public.coc_conteos c join public.coc_semanas a on a.id = c.semana_id
        where a.cocina_id = s.cocina_id and a.lunes = s.lunes - 7 and c.insumo_id = new.insumo_id and c.final is not null)
      then raise exception 'El inicial sale del cierre anterior. Solo un administrador puede corregirlo.'; end if;
      new.actualizado := now();
    end if;
    new.correo := public.coc_correo();
  end if;
  -- Toda corrección queda anotada; la primera captura no hace falta.
  if tg_op = 'DELETE' then
    perform public.coc_anotar(s.cocina_id, s.id, 'borrar ' || (case when tg_table_name = 'coc_conteos' then 'conteo' else f->>'tipo' end), f);
  elsif tg_op = 'UPDATE' then
    antes := to_jsonb(old) - '{correo,actualizado}'::text[]; despues := to_jsonb(new) - '{correo,actualizado}'::text[];
    if exists (select 1 from jsonb_each(antes) e where e.value <> 'null'::jsonb and e.value is distinct from despues->e.key) then
      perform public.coc_anotar(s.cocina_id, s.id, 'corregir ' || (case when tg_table_name = 'coc_conteos' then 'conteo' else f->>'tipo' end),
        jsonb_build_object('antes', antes, 'despues', despues));
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists coc_movimientos_proteger on public.coc_movimientos;
create trigger coc_movimientos_proteger before insert or update or delete on public.coc_movimientos for each row execute function public.coc_proteger_captura();
drop trigger if exists coc_conteos_proteger on public.coc_conteos;
create trigger coc_conteos_proteger before insert or update or delete on public.coc_conteos for each row execute function public.coc_proteger_captura();

-- Un precio o receta no puede empezar en una semana ya cerrada.
create or replace function public.coc_exigir_vigencia(p_cocina bigint, p_desde date) returns void language plpgsql stable security definer set search_path = '' as $$
declare ultima date;
begin
  select max(lunes) into ultima from public.coc_semanas where cocina_id = p_cocina and estado = 'cerrada';
  if p_desde < ultima + 7 then raise exception 'Ese cambio alcanzaría una semana cerrada. Debe empezar el % o después.', to_char(ultima + 7, 'DD/MM/YYYY'); end if;
end $$;
create or replace function public.coc_proteger_precio() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.coc_insumos where id = old.insumo_id) then return old; end if;
  if current_setting('coc.importando', true) = 'si' then return coalesce(new, old); end if;
  if tg_op <> 'INSERT' then perform public.coc_exigir_vigencia(old.cocina_id, old.desde); end if;
  if tg_op <> 'DELETE' then perform public.coc_exigir_vigencia(new.cocina_id, new.desde); end if;
  perform public.coc_anotar(coalesce(new.cocina_id, old.cocina_id), null, 'precio', jsonb_build_object('antes', to_jsonb(old), 'despues', to_jsonb(new)));
  return coalesce(new, old);
end $$;
drop trigger if exists coc_precios_proteger on public.coc_precios;
create trigger coc_precios_proteger before insert or update or delete on public.coc_precios for each row execute function public.coc_proteger_precio();

-- Siempre debe quedar al menos un administrador.
create or replace function public.coc_proteger_accesos() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.rol = 'admin' and (tg_op = 'DELETE' or new.rol <> 'admin' or new.correo <> old.correo or new.cocina_id <> old.cocina_id)
    and exists (select 1 from public.coc_cocinas where id = old.cocina_id)
    and not exists (select 1 from public.coc_accesos where cocina_id = old.cocina_id and rol = 'admin' and correo <> old.correo)
  then raise exception 'Debe quedar al menos un administrador.'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists coc_accesos_proteger on public.coc_accesos;
create trigger coc_accesos_proteger before update or delete on public.coc_accesos for each row execute function public.coc_proteger_accesos();

-- ---------- Semanas ----------
create or replace function public.coc_abrir_semana(p_cocina bigint, p_lunes date) returns bigint language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  perform public.coc_exigir(p_cocina, true);
  perform 1 from public.coc_cocinas where id = p_cocina for update;
  if exists (select 1 from public.coc_semanas where cocina_id = p_cocina and lunes >= p_lunes) then raise exception 'Esa semana, o una posterior, ya existe.'; end if;
  if p_lunes > current_date + 7 then raise exception 'Esa semana todavía está muy lejos.'; end if;
  if (select count(*) from public.coc_semanas where cocina_id = p_cocina and estado = 'abierta') >= 2 then
    raise exception 'Ya hay dos semanas abiertas. Cierra la más antigua primero.'; end if;
  insert into public.coc_semanas (cocina_id, lunes) values (p_cocina, p_lunes) returning id into n;
  perform public.coc_anotar(p_cocina, n, 'abrir semana', null);
  return n;
end $$;

create or replace function public.coc_entregar(p_semana bigint) returns void language plpgsql security definer set search_path = '' as $$
declare s public.coc_semanas; faltan integer;
begin
  select * into s from public.coc_semanas where id = p_semana for update;
  perform public.coc_exigir(s.cocina_id, false);
  if s.estado = 'cerrada' then raise exception 'La semana ya está cerrada.'; end if;
  if s.entregado_en is not null then raise exception 'El conteo ya se había entregado.'; end if;
  select count(*) into faltan from public.coc_insumos i where i.cocina_id = s.cocina_id and i.activo
    and not exists (select 1 from public.coc_conteos c where c.semana_id = s.id and c.insumo_id = i.id and c.final is not null);
  if faltan > 0 then raise exception 'Faltan % insumos por contar. Si no queda nada, escribe 0.', faltan; end if;
  update public.coc_semanas set entregado_en = now(), entregado_por = public.coc_correo() where id = s.id;
  perform public.coc_anotar(s.cocina_id, s.id, 'entregar conteo', null);
end $$;

create or replace function public.coc_devolver(p_semana bigint) returns void language plpgsql security definer set search_path = '' as $$
declare s public.coc_semanas;
begin
  select * into s from public.coc_semanas where id = p_semana for update;
  perform public.coc_exigir(s.cocina_id, true);
  if s.estado = 'cerrada' then raise exception 'La semana está cerrada. Reábrela primero.'; end if;
  update public.coc_semanas set entregado_en = null, entregado_por = null where id = s.id;
  perform public.coc_anotar(s.cocina_id, s.id, 'devolver conteo', null);
end $$;

-- Captura en tabla: se escribe el total de la semana y aquí se ajustan los registros. Si alguien más lo cambió (p_antes ya no coincide), avisa.
-- Corre con los permisos de quien captura: las reglas de semana cerrada o entregada son las mismas de siempre.
create or replace function public.coc_fijar_total(p_semana bigint, p_insumo bigint, p_tipo text, p_total numeric, p_antes numeric, p_fecha date) returns void
language plpgsql security invoker set search_path = '' as $$
declare c bigint; dif numeric; m record;
begin
  select cocina_id into c from public.coc_semanas where id = p_semana;
  if c is null then raise exception 'Esa semana no existe.'; end if;
  if p_total is null or p_total < 0 then raise exception 'La cantidad no puede ser negativa.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(format('coc %s %s %s', p_semana, p_insumo, p_tipo), 0));
  select p_total - coalesce(sum(cantidad), 0) into dif from public.coc_movimientos where semana_id = p_semana and insumo_id = p_insumo and tipo = p_tipo;
  if abs(p_total - dif - coalesce(p_antes, 0)) > 0.0005 then raise exception 'Alguien más cambió esa cantidad. Revísala y vuelve a escribirla.'; end if;
  if dif > 0 then
    -- Corregir lo que uno mismo acaba de poner el mismo día no crea otro registro.
    select id into m from public.coc_movimientos where semana_id = p_semana and insumo_id = p_insumo and tipo = p_tipo and fecha = p_fecha and nota is null and correo = public.coc_correo() order by id desc limit 1;
    if found then update public.coc_movimientos set cantidad = cantidad + dif where id = m.id;
    else insert into public.coc_movimientos (cocina_id, semana_id, insumo_id, tipo, cantidad, fecha) values (c, p_semana, p_insumo, p_tipo, dif, p_fecha); end if;
  elsif dif < 0 then
    for m in select id, cantidad from public.coc_movimientos where semana_id = p_semana and insumo_id = p_insumo and tipo = p_tipo order by fecha desc, id desc loop
      exit when dif >= 0;
      if m.cantidad <= -dif then delete from public.coc_movimientos where id = m.id; dif := dif + m.cantidad;
      else update public.coc_movimientos set cantidad = cantidad + dif where id = m.id; dif := 0; end if;
    end loop;
  end if;
end $$;

-- p_filas: lo que el administrador está viendo. Si alguien capturó algo mientras tanto, no cierra: pide recargar.
create or replace function public.coc_cerrar(p_semana bigint, p_filas jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare s public.coc_semanas;
begin
  select * into s from public.coc_semanas where id = p_semana for update;
  perform public.coc_exigir(s.cocina_id, true);
  if s.estado = 'cerrada' then raise exception 'La semana ya está cerrada.'; end if;
  if exists (select 1 from public.coc_semanas where cocina_id = s.cocina_id and estado = 'abierta' and lunes < s.lunes) then
    raise exception 'Cierra primero la semana anterior.'; end if;
  if exists (
    select 1 from (select i.id, coalesce((select sum(cantidad) from public.coc_movimientos m where m.semana_id = s.id and m.insumo_id = i.id and m.tipo = 'entrada'), 0) entrada,
        coalesce((select sum(cantidad) from public.coc_movimientos m where m.semana_id = s.id and m.insumo_id = i.id and m.tipo = 'merma'), 0) merma,
        (select c.final from public.coc_conteos c where c.semana_id = s.id and c.insumo_id = i.id) fin
      from public.coc_insumos i where i.cocina_id = s.cocina_id) r
    full join jsonb_populate_recordset(null::public.coc_cierres, p_filas) f on f.insumo_id = r.id
    where r.id is null
      or (f.insumo_id is null and (r.entrada > 0 or r.merma > 0 or r.fin is not null))
      or (f.insumo_id is not null and (abs(r.entrada - coalesce(f.entrada, 0)) > 0.0005 or abs(r.merma - coalesce(f.merma, 0)) > 0.0005 or r.fin is distinct from f.final))
  ) then raise exception 'Alguien capturó datos de esta semana mientras la revisabas. Vuelve a revisarla y ciérrala de nuevo.'; end if;
  insert into public.coc_cierres (cocina_id, semana_id, insumo_id, inicial, entrada, merma, cocido, crudos, venta, final, teorico, existencia, dif, pct, tolerancia, costo, estado)
  select s.cocina_id, s.id, f.insumo_id, f.inicial, f.entrada, f.merma, f.cocido, f.crudos, f.venta, f.final, f.teorico, f.existencia, f.dif, f.pct, f.tolerancia, f.costo, f.estado
  from jsonb_populate_recordset(null::public.coc_cierres, p_filas) f;
  update public.coc_semanas set estado = 'cerrada', cerrada_en = now(), cerrada_por = public.coc_correo() where id = s.id;
  perform public.coc_anotar(s.cocina_id, s.id, 'cerrar semana', null);
end $$;

create or replace function public.coc_reabrir(p_semana bigint, p_motivo text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.coc_semanas;
begin
  select * into s from public.coc_semanas where id = p_semana for update;
  perform public.coc_exigir(s.cocina_id, true);
  if s.estado <> 'cerrada' then raise exception 'La semana no está cerrada.'; end if;
  if s.origen = 'excel' then raise exception 'Esta semana vino del Excel: no tiene el detalle para volver a calcularla.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo.'; end if;
  if exists (select 1 from public.coc_semanas where cocina_id = s.cocina_id and estado = 'cerrada' and lunes > s.lunes) then
    raise exception 'Solo se puede reabrir la última semana cerrada.'; end if;
  perform public.coc_anotar(s.cocina_id, s.id, 'reabrir semana', jsonb_build_object('motivo', trim(p_motivo),
    'cierre', (select jsonb_agg(to_jsonb(c)) from public.coc_cierres c where c.semana_id = s.id)));
  delete from public.coc_cierres where semana_id = s.id;
  update public.coc_semanas set estado = 'abierta', cerrada_en = null, cerrada_por = null where id = s.id;
end $$;

-- ---------- Ventas y recetas ----------
-- p_items: [{ clave, nombre, grupo, cantidad }]. Reemplaza todo lo capturado de esa semana.
create or replace function public.coc_guardar_ventas(p_semana bigint, p_items jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare s public.coc_semanas; n integer;
begin
  select * into s from public.coc_semanas where id = p_semana for update;
  perform public.coc_exigir(s.cocina_id, true);
  if s.estado = 'cerrada' then raise exception 'La semana está cerrada. Reábrela primero.'; end if;
  insert into public.coc_platillos (cocina_id, clave, nombre, grupo)
  select distinct on (x->>'clave') s.cocina_id, x->>'clave', x->>'nombre', x->>'grupo' from jsonb_array_elements(p_items) x
  on conflict (cocina_id, clave) do update set grupo = coalesce(excluded.grupo, public.coc_platillos.grupo);
  delete from public.coc_ventas where semana_id = s.id;
  insert into public.coc_ventas (cocina_id, semana_id, platillo_id, cantidad)
  select s.cocina_id, s.id, p.id, sum((x->>'cantidad')::numeric) from jsonb_array_elements(p_items) x
  join public.coc_platillos p on p.cocina_id = s.cocina_id and p.clave = x->>'clave' group by p.id;
  get diagnostics n = row_count;
  perform public.coc_anotar(s.cocina_id, s.id, 'cargar ventas', jsonb_build_object('platillos', n));
  return n;
end $$;

-- p_recetas: [{ platillo_id, items: [{ insumo_id, cantidad, unidad }] }]. items vacío = no lleva insumos de inventario.
create or replace function public.coc_guardar_recetas(p_cocina bigint, p_desde date, p_recetas jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare x jsonb; r bigint; antes jsonb;
begin
  perform public.coc_exigir(p_cocina, true);
  perform 1 from public.coc_cocinas where id = p_cocina for update;
  perform public.coc_exigir_vigencia(p_cocina, p_desde);
  for x in select * from jsonb_array_elements(p_recetas) loop
    select jsonb_agg(jsonb_build_object('insumo_id', i.insumo_id, 'cantidad', i.cantidad, 'unidad', i.unidad)) into antes
      from public.coc_receta_items i where i.receta_id = (select v.id from public.coc_recetas v
        where v.platillo_id = (x->>'platillo_id')::bigint and v.cocina_id = p_cocina and v.desde <= p_desde order by v.desde desc limit 1);
    insert into public.coc_recetas (cocina_id, platillo_id, desde) values (p_cocina, (x->>'platillo_id')::bigint, p_desde)
      on conflict (platillo_id, desde) do update set usuario = auth.uid(), creado = now() returning id into r;
    delete from public.coc_receta_items where receta_id = r;
    insert into public.coc_receta_items (cocina_id, receta_id, insumo_id, cantidad, unidad)
      select p_cocina, r, (i->>'insumo_id')::bigint, (i->>'cantidad')::numeric, i->>'unidad' from jsonb_array_elements(x->'items') i;
    perform public.coc_anotar(p_cocina, null, 'receta', jsonb_build_object('platillo_id', x->'platillo_id', 'desde', p_desde, 'antes', antes, 'despues', x->'items'));
  end loop;
end $$;

create or replace function public.coc_nueva_cocina(p_nombre text) returns bigint language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  if not exists (select 1 from public.coc_admin()) then raise exception 'Sin permiso para esta acción.'; end if;
  insert into public.coc_cocinas (nombre) values (trim(p_nombre)) returning id into n;
  insert into public.coc_accesos (cocina_id, correo, rol) values (n, public.coc_correo(), 'admin');
  return n;
end $$;

-- Carga inicial desde el Excel de inventario de cocina: catálogo, recetas y semanas ya cerradas. Solo en una cocina sin semanas.
create or replace function public.coc_importar(p_cocina bigint, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare x jsonb; r bigint; s bigint;
begin
  perform public.coc_exigir(p_cocina, true);
  perform 1 from public.coc_cocinas where id = p_cocina for update;
  if exists (select 1 from public.coc_semanas where cocina_id = p_cocina) then raise exception 'Esta cocina ya tiene semanas. El Excel solo se importa en una cocina nueva.'; end if;
  perform set_config('coc.importando', 'si', true);
  update public.coc_cocinas set cocido_existe = coalesce((p->>'cocido_existe')::boolean, false) where id = p_cocina;
  insert into public.coc_insumos (cocina_id, nombre, grupo, unidad, controlar, factor, tolerancia, orden)
    select p_cocina, i->>'nombre', i->>'grupo', i->>'unidad', (i->>'controlar')::boolean, (i->>'factor')::numeric, (i->>'tolerancia')::numeric, (i->>'orden')::integer
    from jsonb_array_elements(p->'insumos') i on conflict (cocina_id, nombre) do nothing;
  insert into public.coc_precios (cocina_id, insumo_id, desde, costo)
    select p_cocina, n.id, (p->>'desde')::date, (i->>'costo')::numeric from jsonb_array_elements(p->'insumos') i
    join public.coc_insumos n on n.cocina_id = p_cocina and n.nombre = i->>'nombre' where i->>'costo' is not null on conflict do nothing;
  for x in select * from jsonb_array_elements(p->'platillos') loop
    insert into public.coc_platillos (cocina_id, clave, nombre) values (p_cocina, x->>'clave', x->>'nombre') on conflict (cocina_id, clave) do nothing;
    if jsonb_typeof(x->'items') = 'array' then
      insert into public.coc_recetas (cocina_id, platillo_id, desde)
        select p_cocina, id, (p->>'desde')::date from public.coc_platillos where cocina_id = p_cocina and clave = x->>'clave' on conflict do nothing returning id into r;
      if r is not null then
        insert into public.coc_receta_items (cocina_id, receta_id, insumo_id, cantidad, unidad)
          select p_cocina, r, n.id, (i->>'cantidad')::numeric, i->>'unidad' from jsonb_array_elements(x->'items') i
          join public.coc_insumos n on n.cocina_id = p_cocina and n.nombre = i->>'insumo';
      end if;
      r := null;
    end if;
  end loop;
  for x in select * from jsonb_array_elements(p->'semanas') loop
    insert into public.coc_semanas (cocina_id, lunes, estado, origen, cerrada_en, cerrada_por)
      values (p_cocina, (x->>'lunes')::date, 'cerrada', 'excel', now(), public.coc_correo()) returning id into s;
    insert into public.coc_conteos (cocina_id, semana_id, insumo_id, inicial, final, cocido, crudos)
      select p_cocina, s, n.id, (f->>'inicial_real')::numeric, (f->>'final')::numeric, (f->>'cocido')::numeric, (f->>'crudos')::numeric
      from jsonb_array_elements(x->'filas') f join public.coc_insumos n on n.cocina_id = p_cocina and n.nombre = f->>'insumo';
    insert into public.coc_cierres (cocina_id, semana_id, insumo_id, inicial, entrada, merma, cocido, crudos, venta, final, teorico, existencia, dif, pct, tolerancia, costo, estado)
      select p_cocina, s, n.id, c.inicial, c.entrada, c.merma, c.cocido, c.crudos, c.venta, c.final, c.teorico, c.existencia, c.dif, c.pct, c.tolerancia, c.costo, c.estado
      from jsonb_array_elements(x->'filas') f join public.coc_insumos n on n.cocina_id = p_cocina and n.nombre = f->>'insumo',
      lateral jsonb_populate_record(null::public.coc_cierres, f) c;
  end loop;
  perform set_config('coc.importando', '', true);
  perform public.coc_anotar(p_cocina, null, 'importar Excel', jsonb_build_object('semanas', jsonb_array_length(p->'semanas')));
end $$;

-- ---------- Seguridad por fila ----------
do $$
declare t text;
begin
  foreach t in array array['cocinas','accesos','insumos','precios','platillos','recetas','receta_items','semanas','movimientos','conteos','ventas','cierres','bitacora'] loop
    execute format('alter table public.coc_%s enable row level security', t);
    execute format('drop policy if exists coc_leer on public.coc_%1$s; drop policy if exists coc_escribir on public.coc_%1$s', t);
    execute format('revoke all on public.coc_%s from anon, authenticated', t);
    execute format('grant select on public.coc_%s to authenticated', t);
  end loop;
  -- Las ve cualquiera de la cocina
  foreach t in array array['insumos','semanas','movimientos','conteos'] loop
    execute format('create policy coc_leer on public.coc_%s for select to authenticated using (cocina_id in (select public.coc_mias()))', t);
  end loop;
  -- Solo administradores
  foreach t in array array['accesos','precios','platillos','recetas','receta_items','ventas','cierres','bitacora'] loop
    execute format('create policy coc_leer on public.coc_%s for select to authenticated using (cocina_id in (select public.coc_admin()))', t);
  end loop;
  foreach t in array array['accesos','insumos','precios','platillos'] loop
    execute format('create policy coc_escribir on public.coc_%s for all to authenticated using (cocina_id in (select public.coc_admin())) with check (cocina_id in (select public.coc_admin()))', t);
  end loop;
  foreach t in array array['movimientos','conteos'] loop
    execute format('create policy coc_escribir on public.coc_%s for all to authenticated using (cocina_id in (select public.coc_mias())) with check (cocina_id in (select public.coc_mias()))', t);
  end loop;
end $$;
create policy coc_leer on public.coc_cocinas for select to authenticated using (id in (select public.coc_mias()));
create policy coc_escribir on public.coc_cocinas for update to authenticated using (id in (select public.coc_admin())) with check (id in (select public.coc_admin()));

-- Lo que no aparece aquí (semanas, ventas, recetas, cierres, bitácora) solo se escribe con las funciones de arriba.
grant update (nombre, cocido_existe) on public.coc_cocinas to authenticated;
grant insert, update, delete on public.coc_accesos, public.coc_precios, public.coc_movimientos, public.coc_conteos to authenticated;
grant insert, update on public.coc_insumos, public.coc_platillos to authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'coc\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    if split_part(f::text, '(', 1) !~ '(proteger|anotar|exigir)' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;

-- ---------- Primera cocina y primer administrador ----------
insert into public.coc_cocinas (nombre) select 'Cocina' where not exists (select 1 from public.coc_cocinas);
-- Si Barra vive en esta misma base, su dueño entra como administrador de Cocina.
do $$
begin
  if not exists (select 1 from public.coc_accesos) and to_regclass('public.cp_duenos') is not null then
    execute $q$ insert into public.coc_accesos (cocina_id, correo, rol)
      select (select min(id) from public.coc_cocinas), lower(u.email), 'admin' from auth.users u
      where u.id in (select user_id from public.cp_duenos) $q$;
  end if;
end $$;
-- Si nadie quedó como administrador (base sin Barra), ejecutar una vez con el correo de quien administrará:
--   insert into public.coc_accesos (cocina_id, correo, rol) select min(id), 'correo@ejemplo.com', 'admin' from public.coc_cocinas;

notify pgrst, 'reload schema';

-- ########## 2026-12-29_cocina_carga_rapida.sql ##########
-- Cocina: todo lo que la pantalla necesita, en una sola consulta (antes eran unas 10, en tres tandas).
-- Ejecutar después de 2026-12-29_cocina.sql. Solo agrega una función; se puede ejecutar más de una vez.
-- Corre con los permisos de quien entra: la seguridad por fila sigue decidiendo qué ve. Al operador las tablas del administrador le llegan vacías.
create or replace function public.coc_cargar(p_cocina bigint default null) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare cs jsonb; c bigint; abiertas bigint[]; ultimas bigint[];
begin
  select coalesce(jsonb_agg(to_jsonb(m)), '[]') into cs from public.coc_mis_cocinas() m;
  select (x->>'id')::bigint into c from jsonb_array_elements(cs) with ordinality t(x, n) order by (x->>'id')::bigint is distinct from p_cocina, n limit 1;
  if c is null then return jsonb_build_object('cocinas', cs); end if;
  -- El detalle solo hace falta de las semanas abiertas; el conteo, también de la anterior a cada una (de ahí sale el inicial).
  select coalesce(array_agg(id) filter (where estado = 'abierta'), '{}'), coalesce(array_agg(id) filter (where n <= 4), '{}') into abiertas, ultimas
  from (select id, estado, row_number() over (order by lunes desc) n from public.coc_semanas where cocina_id = c) s;
  return jsonb_build_object('cocinas', cs, 'cocina_id', c,
    'insumos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.orden, x.id), '[]') from public.coc_insumos x where x.cocina_id = c),
    'semanas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.lunes), '[]') from public.coc_semanas x where x.cocina_id = c),
    'movimientos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.coc_movimientos x where x.cocina_id = c and x.semana_id = any(abiertas)),
    'conteos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.insumo_id), '[]') from public.coc_conteos x where x.cocina_id = c and x.semana_id = any(ultimas)),
    'ventas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.platillo_id), '[]') from public.coc_ventas x where x.cocina_id = c and x.semana_id = any(abiertas)),
    'precios', (select coalesce(jsonb_agg(to_jsonb(x) order by x.insumo_id, x.desde), '[]') from public.coc_precios x where x.cocina_id = c),
    'platillos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.nombre, x.id), '[]') from public.coc_platillos x where x.cocina_id = c),
    'recetas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.coc_recetas x where x.cocina_id = c),
    'items', (select coalesce(jsonb_agg(to_jsonb(x) order by x.receta_id, x.insumo_id), '[]') from public.coc_receta_items x where x.cocina_id = c),
    'cierres', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.insumo_id), '[]') from public.coc_cierres x where x.cocina_id = c),
    'accesos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.correo), '[]') from public.coc_accesos x where x.cocina_id = c));
end $$;
revoke execute on function public.coc_cargar(bigint) from public, anon;
grant execute on function public.coc_cargar(bigint) to authenticated;
notify pgrst, 'reload schema';

-- ########## 2026-12-29_usuarios.sql ##########
-- Usuarios de Barra y Cocina en una sola pantalla, y encargados de sucursal en Barra. SOLO AGREGA: dos tablas y funciones nuevas.
-- La única función que ya existía y cambia es cp_recibir_traspaso: ahora también la puede usar el encargado de la sucursal que recibe.
-- Se puede ejecutar más de una vez. Necesita antes: traspasos (17/11), control por peso (22/11), items de Wansoft (28/12) y Cocina (29/12).
--
--  * Administrador de Barra = cp_duenos, como siempre: ve y cambia todas las sucursales.
--  * Encargado de sucursal = cp_accesos. NO se le abre ninguna tabla: las políticas de Barra siguen siendo solo para dueños.
--    Lee y guarda únicamente con las funciones cp_suc_*, que revisan que la sucursal sea suya y nunca regresan costos, precios ni clientes.
--  * Cada quien administra solo lo que administra: un administrador de una cocina no toca Barra ni otras cocinas.
--  * Una contraseña ajena solo se cambia si se administra TODO lo que esa persona puede abrir; si no, sería una forma de entrar como ella.

do $$ begin
  if to_regclass('public.cp_ubicaciones') is null or to_regclass('public.cp_botellas_peso') is null or to_regclass('public.cp_wansoft_items') is null or to_regclass('public.coc_accesos') is null
  then raise exception 'Falta una actualización anterior (traspasos, control por peso, items de Wansoft o Cocina). Aplícala primero.'; end if;
end $$;

create table if not exists public.cp_accesos (
  ubicacion_id bigint not null references public.cp_ubicaciones(id) on delete cascade,
  correo text not null check (correo = lower(trim(correo)) and correo like '%@%'),
  creado timestamptz not null default now(),
  primary key (ubicacion_id, correo)
);
create table if not exists public.cp_personas (
  correo text primary key check (correo = lower(trim(correo)) and correo like '%@%'),
  nombre text not null
);
-- Sin políticas ni permisos: solo se leen y cambian con las funciones de abajo.
alter table public.cp_accesos enable row level security;
alter table public.cp_personas enable row level security;
revoke all on public.cp_accesos, public.cp_personas from anon, authenticated;

-- ---------- Quién es y qué puede en Barra ----------
create or replace function public.cp_mis_ubicaciones() returns setof bigint language sql stable security definer set search_path = '' as $$
  select a.ubicacion_id from public.cp_accesos a join public.cp_ubicaciones u on u.id = a.ubicacion_id and u.activa
  where a.correo = public.coc_correo()
$$;
create or replace function public.cp_suc_exigir(p_ubicacion bigint) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_ubicacion is null or not exists (select 1 from public.cp_mis_ubicaciones() x where x = p_ubicacion) then raise exception 'Sin permiso para esta sucursal.'; end if;
end $$;
-- Sin ubicación = la principal, igual que en la página.
create or replace function public.cp_ub(p bigint) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(p, (select id from public.cp_ubicaciones where principal))
$$;
create or replace function public.cp_hoy() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'America/Mexico_City')::date $$;

create or replace function public.cp_mi_acceso() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('dueno', public.cp_es_dueno(), 'ubicaciones', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre) order by u.orden, u.nombre)
    from public.cp_ubicaciones u where u.id in (select public.cp_mis_ubicaciones())), '[]'))
$$;

-- ---------- Lo que ve un encargado ----------
create or replace function public.cp_suc_existencias(p_ubicacion bigint) returns table (sku text, cantidad numeric) language sql stable security definer set search_path = '' as $$
  select x.sku, sum(x.n) from (
    select c.sku, c.cantidad n from public.cp_compras c where c.estatus is distinct from 'Por surtir' and public.cp_ub(c.ubicacion_id) = p_ubicacion
    union all select v.sku, -v.cantidad from public.cp_ventas v where public.cp_ub(v.ubicacion_id) = p_ubicacion
    union all select a.sku, a.cantidad from public.cp_ajustes a where public.cp_ub(a.ubicacion_id) = p_ubicacion
    union all select i.sku, -i.cantidad from public.cp_traspaso_items i join public.cp_traspasos t on t.id = i.traspaso_id where t.estatus <> 'Cancelado' and t.origen_id = p_ubicacion
    union all select i.sku, i.cantidad from public.cp_traspaso_items i join public.cp_traspasos t on t.id = i.traspaso_id where t.estatus = 'Recibido' and t.destino_id = p_ubicacion
  ) x group by x.sku having sum(x.n) <> 0
$$;

create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  return jsonb_build_object(
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'wansoft_items', coalesce((select jsonb_agg(jsonb_build_object('clave', w.clave, 'nombre', w.nombre, 'grupo', w.grupo, 'contar', w.contar) order by w.clave) from public.cp_wansoft_items w), '[]'),
    'wansoft_recetas', coalesce((select jsonb_agg(jsonb_build_object('clave', r.clave, 'sku', r.sku, 'ml', r.ml)) from public.cp_wansoft_recetas r), '[]'),
    'existencias', coalesce((select jsonb_agg(jsonb_build_object('sku', e.sku, 'cantidad', e.cantidad)) from public.cp_suc_existencias(p_ubicacion) e), '[]'),
    -- Botellas con etiqueta: las que están aquí, las que vienen en camino y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where (u.estado = 'en_almacen' and public.cp_ub(u.ubicacion_id) = p_ubicacion)
        or u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)
        or u.id in (select tu.unidad_id from public.cp_traspaso_unidades tu join public.cp_traspasos t on t.id = tu.traspaso_id where t.destino_id = p_ubicacion and t.estatus = 'En tránsito')), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(to_jsonb(b) - 'usuario' order by b.id) from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'pesajes', coalesce((select jsonb_agg(to_jsonb(x) - 'usuario' order by x.id) from public.cp_pesajes x join public.cp_botellas_peso b on b.id = x.botella_id where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'traspasos', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'folio', t.folio, 'fecha', t.fecha, 'estatus', t.estatus, 'nota', t.nota,
        'origen', (select nombre from public.cp_ubicaciones where id = t.origen_id),
        'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'sku', i.sku, 'cantidad', i.cantidad) order by i.id) from public.cp_traspaso_items i where i.traspaso_id = t.id),
        'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', tu.id, 'item_id', tu.item_id, 'unidad_id', tu.unidad_id) order by tu.id) from public.cp_traspaso_unidades tu where tu.traspaso_id = t.id), '[]')) order by t.id)
      from public.cp_traspasos t where t.destino_id = p_ubicacion and t.estatus = 'En tránsito'), '[]'));
end $$;

-- ---------- Lo que guarda un encargado ----------
-- La densidad y el tamaño del shot salen de la configuración, no de lo que mande la página.
create or replace function public.cp_suc_alta(p_ubicacion bigint, p jsonb) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
declare v_p public.cp_productos; v_dens numeric; v_unidad bigint := (p->>'unidad_id')::bigint;
begin
  perform public.cp_suc_exigir(p_ubicacion);
  select * into v_p from public.cp_productos where sku = p->>'sku';
  if not found then raise exception 'Ese producto no está en el Catálogo. Pide a un administrador que lo dé de alta.'; end if;
  select densidad into v_dens from public.cp_densidades where categoria = v_p.categoria;
  if v_dens is null or v_p.presentacion_ml is null then raise exception 'A ese producto le falta la presentación o la densidad de su categoría. Pide a un administrador que lo complete.'; end if;
  if v_unidad is not null and not exists (select 1 from public.cp_unidades u where u.id = v_unidad and u.sku = v_p.sku and public.cp_ub(u.ubicacion_id) = p_ubicacion) then raise exception 'Esa botella no está en esta sucursal.'; end if;
  return query insert into public.cp_botellas_peso (sku, producto, categoria, unidad_id, ubicacion_id, presentacion_ml, densidad, peso_lleno_g, shot_ml, sellada, fecha_alta, nota)
    values (v_p.sku, v_p.producto, v_p.categoria, v_unidad, p_ubicacion, v_p.presentacion_ml, v_dens, (p->>'peso_lleno_g')::numeric,
      (select c.shot_ml from public.cp_config c where c.id = 1), coalesce((p->>'sellada')::boolean, false), public.cp_hoy(), nullif(trim(p->>'nota'), '')) returning *;
end $$;
create or replace function public.cp_suc_pesar(p_ubicacion bigint, p jsonb) returns setof public.cp_pesajes language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if exists (select 1 from jsonb_array_elements(p) e where not exists (select 1 from public.cp_botellas_peso b where b.id = (e->>'botella_id')::bigint and public.cp_ub(b.ubicacion_id) = p_ubicacion))
  then raise exception 'Esa botella no es de esta sucursal.'; end if;
  if exists (select 1 from jsonb_array_elements(p) e where (e->>'fecha')::date > public.cp_hoy()) then raise exception 'La fecha del pesaje no puede ser futura.'; end if;
  return query insert into public.cp_pesajes (botella_id, fecha, peso_bruto_g, shots_vendidos, folio_wansoft, nota)
    select (e->>'botella_id')::bigint, coalesce((e->>'fecha')::date, public.cp_hoy()), (e->>'peso_bruto_g')::numeric, (e->>'shots_vendidos')::numeric, nullif(trim(e->>'folio_wansoft'), ''), nullif(trim(e->>'nota'), '')
    from jsonb_array_elements(p) e returning *;
end $$;
create or replace function public.cp_suc_terminar(p_ubicacion bigint, p_id bigint) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  return query update public.cp_botellas_peso b set estado = 'Terminada', fecha_fin = public.cp_hoy() where b.id = p_id and b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion returning *;
  if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
end $$;
create or replace function public.cp_suc_borrar_alta(p_ubicacion bigint, p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if exists (select 1 from public.cp_pesajes where botella_id = p_id) then raise exception 'Esa botella ya tiene pesajes: su alta no se borra.'; end if;
  delete from public.cp_botellas_peso b where b.id = p_id and public.cp_ub(b.ubicacion_id) = p_ubicacion;
  if not found then raise exception 'Esa botella no es de esta sucursal.'; end if;
end $$;
-- Conteo físico: la base calcula la diferencia. p = [{ sku, contado, sistema }]; "sistema" es lo que la persona tenía en pantalla.
create or replace function public.cp_suc_contar(p_ubicacion bigint, p jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0; v_lote text := 'CONTEO ' || to_char(now() at time zone 'America/Mexico_City', 'YYYY-MM-DD HH24:MI');
begin
  perform public.cp_suc_exigir(p_ubicacion);
  perform pg_advisory_xact_lock(hashtext('cp_suc_contar'), p_ubicacion::int);  -- dos personas aplicando a la vez no ajustan doble
  for r in select e->>'sku' sku, (e->>'contado')::numeric contado, (e->>'sistema')::numeric sistema, coalesce(x.cantidad, 0) hay
    from jsonb_array_elements(p) e left join public.cp_suc_existencias(p_ubicacion) x on x.sku = e->>'sku' loop
    if r.contado is null or r.contado < 0 then raise exception 'Cantidad inválida en %.', r.sku; end if;
    if r.sistema is distinct from r.hay then raise exception 'La existencia de % cambió mientras contabas. Se actualizó la pantalla: revisa y vuelve a aplicar.', r.sku; end if;
    if r.contado <> r.hay then
      insert into public.cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (public.cp_hoy(), r.sku, r.contado - r.hay, 'conteo', 'Conteo físico · ' || (select nombre from public.cp_ubicaciones where id = p_ubicacion) || ' · ' || public.coc_correo(), v_lote, p_ubicacion);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Igual que en 2026-11-17_traspasos_3; solo cambia quién puede y que al encargado no se le regresan costos.
create or replace function public.cp_recibir_traspaso(p_id bigint, p_recibidas jsonb default null, p_nota text default null, p_unidades_recibidas bigint[] default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  t cp_traspasos; i cp_traspaso_items; v_rec numeric; v_dado jsonb; v_todas bigint[]; v_llegaron bigint[]; v_faltan bigint[]; v_cod int; v_cod_ok int;
begin
  select * into t from cp_traspasos where id = p_id for update;
  if not public.cp_es_dueno() and (t.id is null or t.destino_id not in (select public.cp_mis_ubicaciones())) then raise exception 'Sin permiso'; end if;
  if t.id is null then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'El traspaso % ya está %', t.folio, lower(t.estatus); end if;
  v_todas := coalesce((select array_agg(unidad_id) from cp_traspaso_unidades where traspaso_id = p_id), '{}');
  if p_unidades_recibidas is null then v_llegaron := v_todas;
  else
    v_llegaron := coalesce((select array_agg(distinct e) from unnest(p_unidades_recibidas) e), '{}');
    if exists (select 1 from unnest(v_llegaron) e where e <> all(v_todas)) then raise exception 'Alguna botella escaneada no pertenece a este traspaso'; end if;
  end if;
  v_faltan := coalesce((select array_agg(e) from unnest(v_todas) e where e <> all(v_llegaron)), '{}');

  for i in select * from cp_traspaso_items where traspaso_id = p_id order by id loop
    v_dado := (select e from jsonb_array_elements(coalesce(p_recibidas, '[]')) e where (e->>'item_id')::bigint = i.id limit 1);
    v_cod := (select count(*) from cp_traspaso_unidades where item_id = i.id);
    v_cod_ok := (select count(*) from cp_traspaso_unidades where item_id = i.id and unidad_id = any(v_llegaron));
    v_rec := case when v_dado is null then i.cantidad - (v_cod - v_cod_ok) else (v_dado->>'cantidad')::numeric end;
    if v_rec is null or v_rec < 0 then raise exception 'Cantidad recibida inválida en %', i.sku; end if;
    if v_rec > i.cantidad then raise exception 'No se puede recibir más de lo enviado en % (enviado %, recibido %)', i.sku, i.cantidad, v_rec; end if;
    if v_rec < v_cod_ok then raise exception 'En % se escanearon % botellas con código, pero la cantidad recibida es %', i.sku, v_cod_ok, v_rec; end if;
    if v_rec > i.cantidad - (v_cod - v_cod_ok) then raise exception 'En % faltan % botellas con código; no pueden llegar % de %', i.sku, v_cod - v_cod_ok, v_rec, i.cantidad; end if;
    update cp_traspaso_items set cantidad_recibida = v_rec where id = i.id;
    if v_rec < i.cantidad then
      insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (current_date, i.sku, v_rec - i.cantidad, 'correccion', 'Faltante en traspaso ' || t.folio, t.folio, t.destino_id);
    end if;
  end loop;

  if cardinality(v_todas) > 0 then
    perform set_config('cp.doc', t.folio, true);
    perform set_config('cp.desde', public.cp_ub_nombre(t.origen_id), true);
    perform set_config('cp.hacia', public.cp_ub_nombre(t.destino_id), true);
    update cp_traspaso_unidades set recibida = (unidad_id = any(v_llegaron)) where traspaso_id = p_id;
    update cp_unidades set estado = 'en_almacen', ubicacion_id = t.destino_id where id = any(v_llegaron);
    update cp_unidades set estado = 'extraviada', ubicacion_id = t.destino_id where id = any(v_faltan);
    perform set_config('cp.doc', '', true); perform set_config('cp.desde', '', true); perform set_config('cp.hacia', '', true);
  end if;
  update cp_traspasos set estatus = 'Recibido', fecha_recibido = current_date, nota_recibo = nullif(trim(p_nota), '') where id = p_id;
  if not public.cp_es_dueno() then return jsonb_build_object('id', t.id, 'folio', t.folio); end if;  -- sin costos
  return public.cp_traspaso_json(p_id);
end $$;

-- ---------- Pantalla de usuarios ----------
-- ¿Esta persona puede abrir algo que quien pregunta no administra?
create or replace function public.cp_usr_fuera(p_correo text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.coc_accesos a where a.correo = p_correo and a.cocina_id not in (select public.coc_admin()))
    or (not public.cp_es_dueno() and (exists (select 1 from public.cp_accesos a where a.correo = p_correo)
      or exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = p_correo)))
$$;
create or replace function public.cp_usr_exigir() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cp_es_dueno() and not exists (select 1 from public.coc_admin()) then raise exception 'Solo un administrador puede ver y cambiar usuarios.'; end if;
end $$;

create or replace function public.cp_usr_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dueno boolean := public.cp_es_dueno();
begin
  perform public.cp_usr_exigir();
  return jsonb_build_object('barra', v_dueno,
    'ubicaciones', case when v_dueno then (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by orden, nombre), '[]') from public.cp_ubicaciones where activa) else '[]' end,
    'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by nombre), '[]') from public.coc_cocinas where id in (select public.coc_admin())),
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('correo', c.correo,
        'nombre', coalesce((select nombre from public.cp_personas where correo = c.correo), (select max(nombre) from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))),
        'yo', c.correo = public.coc_correo(), 'cuenta', exists (select 1 from auth.users u where lower(u.email) = c.correo and u.email_confirmed_at is not null), 'otros', public.cp_usr_fuera(c.correo),
        'barra', case when not v_dueno then null when exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = c.correo) then 'dueno'
          when exists (select 1 from public.cp_accesos where correo = c.correo) then 'sucursal' end,
        'ubicaciones', case when v_dueno then (select coalesce(jsonb_agg(ubicacion_id), '[]') from public.cp_accesos where correo = c.correo) else '[]' end,
        'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', cocina_id, 'rol', rol)), '[]') from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))) order by c.correo), '[]')
      from (select correo from public.coc_accesos where cocina_id in (select public.coc_admin())
        union select correo from public.cp_accesos where v_dueno
        union select lower(u.email) from public.cp_duenos d join auth.users u on u.id = d.user_id where v_dueno) c));
end $$;

-- p = { correo, nombre, barra: 'dueno' | 'sucursal' | null, ubicaciones: [id], cocinas: [{ id, rol: 'admin' | 'operador' | null }] }.
-- Solo cambia lo que administra quien guarda; una cocina que no venga en la lista se queda como está.
create or replace function public.cp_usr_guardar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(trim(p->>'correo')); v_nombre text := nullif(trim(p->>'nombre'), ''); v_yo boolean; v_uid uuid; v_barra text := p->>'barra'; x jsonb; v_c bigint; v_rol text;
begin
  perform public.cp_usr_exigir();
  if v_correo is null or v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido.'; end if;
  v_yo := v_correo = public.coc_correo();
  select id into v_uid from auth.users where lower(email) = v_correo and email_confirmed_at is not null;

  if public.cp_es_dueno() and p ? 'barra' then
    if v_barra is not null and v_barra not in ('dueno', 'sucursal') then raise exception 'Tipo de usuario inválido.'; end if;
    lock table public.cp_duenos in share row exclusive mode;
    if v_barra = 'dueno' then
      if v_uid is null then raise exception 'Primero hay que crear la cuenta de esta persona.'; end if;
      insert into public.cp_duenos (user_id) select v_uid where not exists (select 1 from public.cp_duenos where user_id = v_uid);
    elsif exists (select 1 from public.cp_duenos where user_id = v_uid) then
      if v_yo then raise exception 'No puedes quitarte a ti mismo como administrador de Barra. Pídeselo a otro administrador.'; end if;
      delete from public.cp_duenos where user_id = v_uid;
    end if;
    delete from public.cp_accesos where correo = v_correo;
    if v_barra = 'sucursal' then
      insert into public.cp_accesos (ubicacion_id, correo) select distinct e::bigint, v_correo from jsonb_array_elements_text(coalesce(p->'ubicaciones', '[]')) e;
      if not found then raise exception 'Elige al menos una sucursal.'; end if;
    end if;
  end if;

  for x in select * from jsonb_array_elements(coalesce(p->'cocinas', '[]')) loop
    v_c := (x->>'id')::bigint; v_rol := x->>'rol';
    perform public.coc_exigir(v_c, true);
    if v_yo and v_rol is distinct from 'admin' then raise exception 'No puedes quitarte a ti mismo como administrador de una cocina. Pídeselo a otro administrador.'; end if;
    if v_rol is null then delete from public.coc_accesos where cocina_id = v_c and correo = v_correo;
    else insert into public.coc_accesos (cocina_id, correo, rol, nombre) values (v_c, v_correo, v_rol, v_nombre)
      on conflict (cocina_id, correo) do update set rol = excluded.rol, nombre = coalesce(excluded.nombre, public.coc_accesos.nombre);
    end if;
  end loop;
  if v_nombre is not null and not public.cp_usr_fuera(v_correo) then
    insert into public.cp_personas (correo, nombre) values (v_correo, v_nombre) on conflict (correo) do update set nombre = excluded.nombre;
  end if;
  return public.cp_usr_lista();
end $$;

-- La consulta la función "usuarios" de Supabase, con la sesión de quien la llama, antes de crear una cuenta o cambiar una contraseña.
-- Regresa { user_id, confirmada }: sin user_id, la cuenta no existe.
create or replace function public.cp_usr_puede(p_correo text, p_accion text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_correo text := lower(trim(p_correo)); v_uid uuid; v_conf boolean;
begin
  perform public.cp_usr_exigir();
  select id, email_confirmed_at is not null into v_uid, v_conf from auth.users where lower(email) = v_correo;
  if p_accion = 'clave' then
    if v_uid is null then raise exception 'Esa persona todavía no tiene cuenta.'; end if;
    if v_correo = public.coc_correo() then raise exception 'Tu propia contraseña se cambia en Mi contraseña.'; end if;
    if public.cp_usr_fuera(v_correo) then raise exception 'Esta persona también entra a algo que tú no administras. Solo quien administre todo puede cambiar su contraseña.'; end if;
    if not exists (select 1 from public.coc_accesos where correo = v_correo) and not exists (select 1 from public.cp_accesos where correo = v_correo) and not exists (select 1 from public.cp_duenos where user_id = v_uid)
    then raise exception 'Esa persona no está en tu lista de usuarios.'; end if;
  elsif p_accion is distinct from 'crear' then raise exception 'Acción inválida.'; end if;
  return jsonb_build_object('user_id', v_uid, 'confirmada', coalesce(v_conf, false));
end $$;

-- ---------- Permisos ----------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    and (p.proname like 'cp\_suc\_%' or p.proname like 'cp\_usr\_%' or p.proname in ('cp_mis_ubicaciones', 'cp_mi_acceso', 'cp_ub', 'cp_hoy')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.cp_mi_acceso(), public.cp_suc_cargar(bigint), public.cp_suc_alta(bigint, jsonb), public.cp_suc_pesar(bigint, jsonb), public.cp_suc_terminar(bigint, bigint),
  public.cp_suc_borrar_alta(bigint, bigint), public.cp_suc_contar(bigint, jsonb), public.cp_usr_lista(), public.cp_usr_guardar(jsonb), public.cp_usr_puede(text, text) to authenticated;
revoke execute on function public.cp_recibir_traspaso(bigint, jsonb, text, bigint[]) from public, anon;
grant execute on function public.cp_recibir_traspaso(bigint, jsonb, text, bigint[]) to authenticated;

notify pgrst, 'reload schema';

-- ########## 2026-12-29_usuarios_barra_roles.sql ##########
-- Barra con los mismos permisos que Cocina: por sucursal, administrador u operador, y un permiso que se activa o desactiva.
-- Se ejecuta DESPUÉS de 2026-12-29_usuarios.sql. SOLO AGREGA: dos columnas en cp_accesos, la tabla cp_capturas y funciones. Se puede repetir.
--
--  * Administrador general (cp_duenos): igual que siempre, todas las sucursales, costos, precios y catálogo.
--  * Administrador de sucursal: existencias, conteo, mermas y usuarios de su sucursal. Los que ya estaban como encargados quedan aquí.
--  * Operador: solo captura pesos y conteos, da de alta botellas y recibe traspasos. La base nunca le manda existencias, pesajes
--    anteriores, ventas ni resultados: no puede saber cuánto debería haber.
--  * cp_capturas guarda lo que anota el operador hasta que un administrador lo compara (con el reporte de Wansoft o con la existencia).
--  * activo = false: la persona no entra a Barra, pero se conservan su sucursal y su tipo para volver a activarla.

do $$ begin
  if to_regclass('public.cp_accesos') is null or to_regprocedure('public.cp_usr_lista()') is null then raise exception 'Falta 2026-12-29_usuarios.sql. Ejecútalo primero.'; end if;
end $$;

alter table public.cp_accesos add column if not exists rol text not null default 'admin' check (rol in ('admin', 'operador'));
alter table public.cp_accesos alter column rol drop default;
alter table public.cp_accesos add column if not exists activo boolean not null default true;

create table if not exists public.cp_capturas (
  ubicacion_id bigint not null references public.cp_ubicaciones(id) on delete cascade,
  tipo text not null check (tipo in ('peso', 'conteo')),
  clave text not null,                 -- peso: id de la botella; conteo: sku
  valor numeric not null check (valor >= 0),
  correo text,
  actualizado timestamptz not null default now(),
  primary key (ubicacion_id, tipo, clave)
);
alter table public.cp_capturas enable row level security;
revoke all on public.cp_capturas from anon, authenticated;
grant select, delete on public.cp_capturas to authenticated;
drop policy if exists cp_capturas_dueno on public.cp_capturas;
create policy cp_capturas_dueno on public.cp_capturas for all to authenticated using (public.cp_es_dueno()) with check (public.cp_es_dueno());

-- ---------- Quién puede ----------
create or replace function public.cp_mis_ubicaciones() returns setof bigint language sql stable security definer set search_path = '' as $$
  select a.ubicacion_id from public.cp_accesos a join public.cp_ubicaciones u on u.id = a.ubicacion_id and u.activa
  where a.correo = public.coc_correo() and a.activo
$$;
create or replace function public.cp_ub_admin() returns setof bigint language sql stable security definer set search_path = '' as $$
  select u.id from public.cp_ubicaciones u where public.cp_es_dueno()
    or (u.activa and exists (select 1 from public.cp_accesos a where a.ubicacion_id = u.id and a.correo = public.coc_correo() and a.activo and a.rol = 'admin'))
$$;
create or replace function public.cp_suc_exigir_admin(p_ubicacion bigint) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then raise exception 'Esto solo lo puede hacer un administrador de la sucursal.'; end if;
end $$;
create or replace function public.cp_mi_acceso() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('dueno', public.cp_es_dueno(), 'cocina', exists (select 1 from public.coc_mias()), 'ubicaciones', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'rol', a.rol) order by u.orden, u.nombre)
    from public.cp_ubicaciones u join public.cp_accesos a on a.ubicacion_id = u.id and a.correo = public.coc_correo() where u.id in (select public.cp_mis_ubicaciones())), '[]'))
$$;

-- ---------- Lo que ve cada quien ----------
create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then
    -- Operador: nada que diga cuánto hay o cuánto debería quedar. Por eso tampoco van las botellas con etiqueta del almacén.
    return jsonb_build_object('rol', 'operador',
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion), '[]'),
    -- Botellas con etiqueta: solo las que vienen en camino y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)
        or u.id in (select tu.unidad_id from public.cp_traspaso_unidades tu join public.cp_traspasos t on t.id = tu.traspaso_id where t.destino_id = p_ubicacion and t.estatus = 'En tránsito')), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'sku', b.sku, 'producto', b.producto, 'estado', b.estado, 'unidad_id', b.unidad_id, 'fecha_alta', b.fecha_alta) order by b.producto, b.id)
      from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'traspasos', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'folio', t.folio, 'fecha', t.fecha, 'estatus', t.estatus, 'nota', t.nota,
        'origen', (select nombre from public.cp_ubicaciones where id = t.origen_id),
        'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'sku', i.sku, 'cantidad', i.cantidad) order by i.id) from public.cp_traspaso_items i where i.traspaso_id = t.id),
        'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', tu.id, 'item_id', tu.item_id, 'unidad_id', tu.unidad_id) order by tu.id) from public.cp_traspaso_unidades tu where tu.traspaso_id = t.id), '[]')) order by t.id)
      from public.cp_traspasos t where t.destino_id = p_ubicacion and t.estatus = 'En tránsito'), '[]'));
  end if;
  return jsonb_build_object('rol', 'admin',
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion), '[]'),
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'wansoft_items', coalesce((select jsonb_agg(jsonb_build_object('clave', w.clave, 'nombre', w.nombre, 'grupo', w.grupo, 'contar', w.contar) order by w.clave) from public.cp_wansoft_items w), '[]'),
    'wansoft_recetas', coalesce((select jsonb_agg(jsonb_build_object('clave', r.clave, 'sku', r.sku, 'ml', r.ml)) from public.cp_wansoft_recetas r), '[]'),
    'existencias', coalesce((select jsonb_agg(jsonb_build_object('sku', e.sku, 'cantidad', e.cantidad)) from public.cp_suc_existencias(p_ubicacion) e), '[]'),
    -- Botellas con etiqueta: las que están aquí, las que vienen en camino y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where (u.estado = 'en_almacen' and public.cp_ub(u.ubicacion_id) = p_ubicacion)
        or u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)
        or u.id in (select tu.unidad_id from public.cp_traspaso_unidades tu join public.cp_traspasos t on t.id = tu.traspaso_id where t.destino_id = p_ubicacion and t.estatus = 'En tránsito')), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(to_jsonb(b) - 'usuario' order by b.id) from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'pesajes', coalesce((select jsonb_agg(to_jsonb(x) - 'usuario' order by x.id) from public.cp_pesajes x join public.cp_botellas_peso b on b.id = x.botella_id where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'traspasos', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'folio', t.folio, 'fecha', t.fecha, 'estatus', t.estatus, 'nota', t.nota,
        'origen', (select nombre from public.cp_ubicaciones where id = t.origen_id),
        'items', (select jsonb_agg(jsonb_build_object('id', i.id, 'sku', i.sku, 'cantidad', i.cantidad) order by i.id) from public.cp_traspaso_items i where i.traspaso_id = t.id),
        'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', tu.id, 'item_id', tu.item_id, 'unidad_id', tu.unidad_id) order by tu.id) from public.cp_traspaso_unidades tu where tu.traspaso_id = t.id), '[]')) order by t.id)
      from public.cp_traspasos t where t.destino_id = p_ubicacion and t.estatus = 'En tránsito'), '[]'));
end $$;

-- Etiqueta escaneada por el operador: qué producto es y si esa botella está aquí. Una por una, para no revelar cuántas hay.
create or replace function public.cp_suc_etiqueta(p_ubicacion bigint, p_serie text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  return (select jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado) from public.cp_unidades u where u.serie = p_serie and public.cp_ub(u.ubicacion_id) = p_ubicacion);
end $$;

-- ---------- Captura del operador ----------
-- Sin valor = borrar lo anotado. Se rechazan errores de dedo evidentes, sin decir cuánto se esperaba.
create or replace function public.cp_suc_capturar(p_ubicacion bigint, p_tipo text, p_clave text, p_valor numeric) returns void language plpgsql security definer set search_path = '' as $$
declare b public.cp_botellas_peso;
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_tipo = 'peso' then
    select * into b from public.cp_botellas_peso x where x.id::text = p_clave and x.estado = 'En barra' and public.cp_ub(x.ubicacion_id) = p_ubicacion;
    if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
    if p_valor < b.tara_g * 0.9 or p_valor > b.peso_lleno_g * 1.1 then raise exception 'Ese peso no puede ser de esta botella. Revisa la báscula y que sea la botella correcta.'; end if;
  elsif p_tipo = 'conteo' then
    if not exists (select 1 from public.cp_productos where sku = p_clave) then raise exception 'Ese producto no está en el Catálogo.'; end if;
    if p_valor < 0 then raise exception 'La cantidad no puede ser negativa.'; end if;
  else raise exception 'Captura inválida.'; end if;
  if p_valor is null then delete from public.cp_capturas where ubicacion_id = p_ubicacion and tipo = p_tipo and clave = p_clave;
  else insert into public.cp_capturas (ubicacion_id, tipo, clave, valor, correo) values (p_ubicacion, p_tipo, p_clave, p_valor, public.coc_correo())
    on conflict (ubicacion_id, tipo, clave) do update set valor = excluded.valor, correo = excluded.correo, actualizado = now();
  end if;
end $$;
-- Al guardar el pesaje (desde la sucursal o desde Barra), queda anotado quién pesó y la captura deja de estar pendiente.
create or replace function public.cp_pesajes_captura() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.cp_capturas;
begin
  delete from public.cp_capturas where tipo = 'peso' and clave = new.botella_id::text returning * into c;
  if c.valor = new.peso_bruto_g then new.nota := concat_ws(' · ', new.nota, 'Pesó ' || c.correo); end if;
  return new;
end $$;
drop trigger if exists cp_pesajes_captura on public.cp_pesajes;
create trigger cp_pesajes_captura before insert on public.cp_pesajes for each row execute function public.cp_pesajes_captura();

-- ---------- Lo que ahora es solo del administrador (mismas funciones de 2026-12-29_usuarios.sql) ----------
create or replace function public.cp_suc_pesar(p_ubicacion bigint, p jsonb) returns setof public.cp_pesajes language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  if exists (select 1 from jsonb_array_elements(p) e where not exists (select 1 from public.cp_botellas_peso b where b.id = (e->>'botella_id')::bigint and public.cp_ub(b.ubicacion_id) = p_ubicacion))
  then raise exception 'Esa botella no es de esta sucursal.'; end if;
  if exists (select 1 from jsonb_array_elements(p) e where (e->>'fecha')::date > public.cp_hoy()) then raise exception 'La fecha del pesaje no puede ser futura.'; end if;
  return query insert into public.cp_pesajes (botella_id, fecha, peso_bruto_g, shots_vendidos, folio_wansoft, nota)
    select (e->>'botella_id')::bigint, coalesce((e->>'fecha')::date, public.cp_hoy()), (e->>'peso_bruto_g')::numeric, (e->>'shots_vendidos')::numeric, nullif(trim(e->>'folio_wansoft'), ''), nullif(trim(e->>'nota'), '')
    from jsonb_array_elements(p) e returning *;
end $$;
create or replace function public.cp_suc_terminar(p_ubicacion bigint, p_id bigint) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  return query update public.cp_botellas_peso b set estado = 'Terminada', fecha_fin = public.cp_hoy() where b.id = p_id and b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion returning *;
  if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
end $$;
create or replace function public.cp_suc_borrar_alta(p_ubicacion bigint, p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  if exists (select 1 from public.cp_pesajes where botella_id = p_id) then raise exception 'Esa botella ya tiene pesajes: su alta no se borra.'; end if;
  delete from public.cp_botellas_peso b where b.id = p_id and public.cp_ub(b.ubicacion_id) = p_ubicacion;
  if not found then raise exception 'Esa botella no es de esta sucursal.'; end if;
end $$;
create or replace function public.cp_suc_contar(p_ubicacion bigint, p jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0; v_lote text := 'CONTEO ' || to_char(now() at time zone 'America/Mexico_City', 'YYYY-MM-DD HH24:MI');
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  perform pg_advisory_xact_lock(hashtext('cp_suc_contar'), p_ubicacion::int);  -- dos personas aplicando a la vez no ajustan doble
  for r in select e->>'sku' sku, (e->>'contado')::numeric contado, (e->>'sistema')::numeric sistema, coalesce(x.cantidad, 0) hay
    from jsonb_array_elements(p) e left join public.cp_suc_existencias(p_ubicacion) x on x.sku = e->>'sku' loop
    if r.contado is null or r.contado < 0 then raise exception 'Cantidad inválida en %.', r.sku; end if;
    if r.sistema is distinct from r.hay then raise exception 'La existencia de % cambió mientras contabas. Se actualizó la pantalla: revisa y vuelve a aplicar.', r.sku; end if;
    if r.contado <> r.hay then
      insert into public.cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (public.cp_hoy(), r.sku, r.contado - r.hay, 'conteo', 'Conteo físico · ' || (select nombre from public.cp_ubicaciones where id = p_ubicacion) || ' · ' || coalesce((select c.correo from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'conteo' and c.clave = r.sku and c.valor = r.contado), public.coc_correo()), v_lote, p_ubicacion);
      n := n + 1;
    end if;
    delete from public.cp_capturas where ubicacion_id = p_ubicacion and tipo = 'conteo' and clave = r.sku;
  end loop;
  return n;
end $$;

-- ---------- Pantalla de usuarios ----------
create or replace function public.cp_usr_fuera(p_correo text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.coc_accesos a where a.correo = p_correo and a.cocina_id not in (select public.coc_admin()))
    or exists (select 1 from public.cp_accesos a where a.correo = p_correo and a.ubicacion_id not in (select public.cp_ub_admin()))
    or (not public.cp_es_dueno() and exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = p_correo))
$$;
create or replace function public.cp_usr_exigir() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cp_es_dueno() and not exists (select 1 from public.coc_admin()) and not exists (select 1 from public.cp_ub_admin()) then raise exception 'Solo un administrador puede ver y cambiar usuarios.'; end if;
end $$;
create or replace function public.cp_usr_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dueno boolean := public.cp_es_dueno();
begin
  perform public.cp_usr_exigir();
  return jsonb_build_object('general', v_dueno,
    'ubicaciones', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by orden, nombre), '[]') from public.cp_ubicaciones where activa and id in (select public.cp_ub_admin())),
    'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by nombre), '[]') from public.coc_cocinas where id in (select public.coc_admin())),
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('correo', c.correo,
        'nombre', coalesce((select nombre from public.cp_personas where correo = c.correo), (select max(nombre) from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))),
        'yo', c.correo = public.coc_correo(), 'cuenta', exists (select 1 from auth.users u where lower(u.email) = c.correo and u.email_confirmed_at is not null), 'otros', public.cp_usr_fuera(c.correo),
        'general', v_dueno and exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = c.correo),
        'barra', (select coalesce(jsonb_agg(jsonb_build_object('id', ubicacion_id, 'rol', rol, 'activo', activo)), '[]') from public.cp_accesos where correo = c.correo and ubicacion_id in (select public.cp_ub_admin())),
        'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', cocina_id, 'rol', rol)), '[]') from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))) order by c.correo), '[]')
      from (select correo from public.coc_accesos where cocina_id in (select public.coc_admin())
        union select correo from public.cp_accesos where ubicacion_id in (select public.cp_ub_admin())
        union select lower(u.email) from public.cp_duenos d join auth.users u on u.id = d.user_id where v_dueno) c));
end $$;
-- p = { correo, nombre, general?: true|false, barra?: [{ id, rol: 'admin' | 'operador' | null, activo }], cocinas?: [{ id, rol }] }.
-- Solo cambia lo que administra quien guarda; una sucursal o cocina que no venga en la lista se queda como está.
create or replace function public.cp_usr_guardar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(trim(p->>'correo')); v_nombre text := nullif(trim(p->>'nombre'), ''); v_yo boolean; v_uid uuid; x jsonb; v_c bigint; v_rol text;
begin
  perform public.cp_usr_exigir();
  if v_correo is null or v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido.'; end if;
  v_yo := v_correo = public.coc_correo();
  select id into v_uid from auth.users where lower(email) = v_correo and email_confirmed_at is not null;

  if p ? 'ubicaciones' or jsonb_typeof(p->'barra') is distinct from 'array' and p ? 'barra' then raise exception 'La página se actualizó. Recárgala e inténtalo otra vez.'; end if;
  if p ? 'general' then
    if not public.cp_es_dueno() then raise exception 'Solo un administrador general puede dar o quitar ese permiso.'; end if;
    lock table public.cp_duenos in share row exclusive mode;
    if (p->>'general')::boolean then
      if v_uid is null then raise exception 'Primero hay que crear la cuenta de esta persona.'; end if;
      insert into public.cp_duenos (user_id) select v_uid where not exists (select 1 from public.cp_duenos where user_id = v_uid);
    elsif exists (select 1 from public.cp_duenos where user_id = v_uid) then
      if v_yo then raise exception 'No puedes quitarte a ti mismo como administrador de Barra. Pídeselo a otro administrador.'; end if;
      delete from public.cp_duenos where user_id = v_uid;
    end if;
  end if;
  for x in select * from jsonb_array_elements(coalesce(p->'barra', '[]')) loop
    v_c := (x->>'id')::bigint; v_rol := x->>'rol';
    if v_c is null or v_c not in (select public.cp_ub_admin()) then raise exception 'Sin permiso para esta sucursal.'; end if;
    if v_yo and not public.cp_es_dueno() and (v_rol is distinct from 'admin' or not coalesce((x->>'activo')::boolean, true)) then raise exception 'No puedes quitarte a ti mismo como administrador de una sucursal. Pídeselo a otro administrador.'; end if;
    if v_rol is null then delete from public.cp_accesos where ubicacion_id = v_c and correo = v_correo;
    else insert into public.cp_accesos (ubicacion_id, correo, rol, activo) values (v_c, v_correo, v_rol, coalesce((x->>'activo')::boolean, true))
      on conflict (ubicacion_id, correo) do update set rol = excluded.rol, activo = excluded.activo;
    end if;
  end loop;

  for x in select * from jsonb_array_elements(coalesce(p->'cocinas', '[]')) loop
    v_c := (x->>'id')::bigint; v_rol := x->>'rol';
    perform public.coc_exigir(v_c, true);
    if v_yo and v_rol is distinct from 'admin' then raise exception 'No puedes quitarte a ti mismo como administrador de una cocina. Pídeselo a otro administrador.'; end if;
    if v_rol is null then delete from public.coc_accesos where cocina_id = v_c and correo = v_correo;
    else insert into public.coc_accesos (cocina_id, correo, rol, nombre) values (v_c, v_correo, v_rol, v_nombre)
      on conflict (cocina_id, correo) do update set rol = excluded.rol, nombre = coalesce(excluded.nombre, public.coc_accesos.nombre);
    end if;
  end loop;
  if v_nombre is not null and not public.cp_usr_fuera(v_correo) then
    insert into public.cp_personas (correo, nombre) values (v_correo, v_nombre) on conflict (correo) do update set nombre = excluded.nombre;
  end if;
  return public.cp_usr_lista();
end $$;

-- ---------- Permisos ----------
revoke execute on function public.cp_mis_ubicaciones(), public.cp_ub_admin(), public.cp_suc_exigir_admin(bigint), public.cp_pesajes_captura(), public.cp_usr_fuera(text), public.cp_usr_exigir() from public, anon, authenticated;
revoke execute on function public.cp_suc_etiqueta(bigint, text), public.cp_suc_capturar(bigint, text, text, numeric) from public, anon;
grant execute on function public.cp_suc_etiqueta(bigint, text), public.cp_suc_capturar(bigint, text, text, numeric) to authenticated;

notify pgrst, 'reload schema';

-- ########## 2026-12-29_usuarios_tres_permisos.sql ##########
-- Barra con tres permisos separados. Se ejecuta DESPUÉS de 2026-12-29_usuarios_barra_roles.sql. No borra datos y se puede repetir;
-- si algún día se vuelve a ejecutar un archivo anterior, hay que volver a ejecutar este.
--
--  * Operador (por sucursal): solo pesa las botellas que ya están en barra. Ya no da de alta, no cuenta y no recibe traspasos.
--  * Administrador (por sucursal): control por peso completo: alta de botellas (y del producto, si falta), pesajes contra Wansoft,
--    items y recetas, y los usuarios de su sucursal. No ve precios, compras, ventas ni inventario de botellas cerradas.
--  * Control de precios (cp_duenos, antes "administrador general"): todo lo demás, en todas las sucursales, y quién tiene este permiso.

do $$ begin
  if to_regclass('public.cp_capturas') is null or to_regprocedure('public.cp_ub_admin()') is null then raise exception 'Falta 2026-12-29_usuarios_barra_roles.sql. Ejecútalo primero.'; end if;
end $$;

-- ---------- Lo que ve cada quien ----------
create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then
    -- Operador: solo las botellas que se pesan aquí, sin nada que diga cuánto hay o cuánto debería quedar.
    return jsonb_build_object('rol', 'operador',
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p where p.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c where c.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where u.id in (select b.unidad_id from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'sku', b.sku, 'producto', b.producto, 'estado', b.estado, 'unidad_id', b.unidad_id, 'fecha_alta', b.fecha_alta) order by b.producto, b.id)
      from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
  end if;
  return jsonb_build_object('rol', 'admin',
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'wansoft_items', coalesce((select jsonb_agg(jsonb_build_object('clave', w.clave, 'nombre', w.nombre, 'grupo', w.grupo, 'contar', w.contar) order by w.clave) from public.cp_wansoft_items w), '[]'),
    'wansoft_recetas', coalesce((select jsonb_agg(jsonb_build_object('clave', r.clave, 'sku', r.sku, 'ml', r.ml)) from public.cp_wansoft_recetas r), '[]'),
    -- Botellas con etiqueta: las que están aquí (para darlas de alta) y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where (u.estado = 'en_almacen' and public.cp_ub(u.ubicacion_id) = p_ubicacion)
        or u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(to_jsonb(b) - 'usuario' order by b.id) from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'pesajes', coalesce((select jsonb_agg(to_jsonb(x) - 'usuario' order by x.id) from public.cp_pesajes x join public.cp_botellas_peso b on b.id = x.botella_id where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
end $$;

-- ---------- Operador: solo pesos ----------
create or replace function public.cp_suc_capturar(p_ubicacion bigint, p_tipo text, p_clave text, p_valor numeric) returns void language plpgsql security definer set search_path = '' as $$
declare b public.cp_botellas_peso;
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_tipo = 'peso' then
    select * into b from public.cp_botellas_peso x where x.id::text = p_clave and x.estado = 'En barra' and public.cp_ub(x.ubicacion_id) = p_ubicacion;
    if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
    if p_valor < b.tara_g * 0.9 or p_valor > b.peso_lleno_g * 1.1 then raise exception 'Ese peso no puede ser de esta botella. Revisa la báscula y que sea la botella correcta.'; end if;
  else raise exception 'Captura inválida.'; end if;
  if p_valor is null then delete from public.cp_capturas where ubicacion_id = p_ubicacion and tipo = p_tipo and clave = p_clave;
  else insert into public.cp_capturas (ubicacion_id, tipo, clave, valor, correo) values (p_ubicacion, p_tipo, p_clave, p_valor, public.coc_correo())
    on conflict (ubicacion_id, tipo, clave) do update set valor = excluded.valor, correo = excluded.correo, actualizado = now();
  end if;
end $$;

-- ---------- Administrador de sucursal ----------
create or replace function public.cp_suc_alta(p_ubicacion bigint, p jsonb) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
declare v_p public.cp_productos; v_dens numeric; v_unidad bigint := (p->>'unidad_id')::bigint;
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  select * into v_p from public.cp_productos where sku = p->>'sku';
  if not found then raise exception 'Ese producto no está en el Catálogo. Dalo de alta primero.'; end if;
  select densidad into v_dens from public.cp_densidades where categoria = v_p.categoria;
  if v_dens is null or v_p.presentacion_ml is null then raise exception 'A ese producto le falta la presentación o la densidad de su categoría. Pide a quien lleva Control de precios que lo complete.'; end if;
  if v_unidad is not null and not exists (select 1 from public.cp_unidades u where u.id = v_unidad and u.sku = v_p.sku and public.cp_ub(u.ubicacion_id) = p_ubicacion) then raise exception 'Esa botella no está en esta sucursal.'; end if;
  return query insert into public.cp_botellas_peso (sku, producto, categoria, unidad_id, ubicacion_id, presentacion_ml, densidad, peso_lleno_g, shot_ml, sellada, fecha_alta, nota)
    values (v_p.sku, v_p.producto, v_p.categoria, v_unidad, p_ubicacion, v_p.presentacion_ml, v_dens, (p->>'peso_lleno_g')::numeric,
      (select c.shot_ml from public.cp_config c where c.id = 1), coalesce((p->>'sellada')::boolean, false), public.cp_hoy(), nullif(trim(p->>'nota'), '')) returning *;
end $$;
-- Producto que falta en el Catálogo: solo lo necesario para pesarlo. El precio y lo demás los completa Control de precios.
create or replace function public.cp_suc_producto(p_ubicacion bigint, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_nombre text := trim(p->>'producto'); v_ml numeric := (p->>'presentacion_ml')::numeric; v_cod text := nullif(regexp_replace(coalesce(p->>'codigo', ''), '[\s-]', '', 'g'), ''); v_sku text;
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  if v_nombre is null or length(v_nombre) < 3 or length(v_nombre) > 120 then raise exception 'Escribe el nombre del producto.'; end if;
  if v_ml is null or v_ml <= 0 or v_ml > 20000 then raise exception 'Escribe la presentación en ml.'; end if;
  if not exists (select 1 from public.cp_densidades where categoria = p->>'categoria') then raise exception 'Elige una categoría de la lista.'; end if;
  perform pg_advisory_xact_lock(hashtext('cp_suc_producto'));  -- dos altas a la vez no toman la misma clave
  if exists (select 1 from public.cp_productos where lower(trim(producto)) = lower(v_nombre) and presentacion_ml = v_ml) then raise exception 'Ese producto ya está en el Catálogo. Elígelo en la lista.'; end if;
  if v_cod is not null and exists (select 1 from public.cp_codigos where codigo = v_cod) then raise exception 'Ese código de barras ya es de otro producto.'; end if;
  v_sku := 'PESO-' || lpad((select coalesce(max(substring(sku from '(?i)^PESO-(\d{1,9})$')::bigint), 0) + 1 from public.cp_productos)::text, 4, '0');
  insert into public.cp_productos (sku, producto, categoria, presentacion_ml, notas)
  values (v_sku, v_nombre, p->>'categoria', v_ml, 'Alta desde Control por peso (' || public.cp_hoy() || ', ' || public.coc_correo() || '). Completar precio y datos en Catálogo.');
  if v_cod is not null then insert into public.cp_codigos (sku, codigo, tipo, unidades) values (v_sku, v_cod, 'botella', 1); end if;
  return jsonb_build_object('sku', v_sku, 'producto', v_nombre, 'categoria', p->>'categoria', 'presentacion_ml', v_ml);
end $$;
-- Items y recetas de Wansoft: los comparten todas las sucursales. La tabla sigue cerrada; un administrador guarda por aquí.
create or replace function public.cp_wansoft_guardar(p_items jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare x jsonb; n integer := 0;
begin
  if not exists (select 1 from public.cp_ub_admin()) then raise exception 'Sin permiso'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    insert into cp_wansoft_items (clave, nombre, grupo, contar)
    values (x->>'clave', x->>'nombre', x->>'grupo', (x->>'contar')::boolean)
    on conflict (clave) do update set nombre = excluded.nombre, grupo = excluded.grupo, contar = excluded.contar, actualizado = now(), usuario = auth.uid();
    if jsonb_typeof(x->'receta') = 'array' then
      delete from cp_wansoft_recetas where clave = x->>'clave';
      insert into cp_wansoft_recetas (clave, sku, ml)
      select x->>'clave', r->>'sku', (r->>'ml')::numeric from jsonb_array_elements(x->'receta') r;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- Botellas cerradas: ahora solo con Control de precios ----------
create or replace function public.cp_recibir_traspaso(p_id bigint, p_recibidas jsonb default null, p_nota text default null, p_unidades_recibidas bigint[] default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  t cp_traspasos; i cp_traspaso_items; v_rec numeric; v_dado jsonb; v_todas bigint[]; v_llegaron bigint[]; v_faltan bigint[]; v_cod int; v_cod_ok int;
begin
  select * into t from cp_traspasos where id = p_id for update;
  if not public.cp_es_dueno() then raise exception 'Sin permiso'; end if;
  if t.id is null then raise exception 'El traspaso no existe'; end if;
  if t.estatus <> 'En tránsito' then raise exception 'El traspaso % ya está %', t.folio, lower(t.estatus); end if;
  v_todas := coalesce((select array_agg(unidad_id) from cp_traspaso_unidades where traspaso_id = p_id), '{}');
  if p_unidades_recibidas is null then v_llegaron := v_todas;
  else
    v_llegaron := coalesce((select array_agg(distinct e) from unnest(p_unidades_recibidas) e), '{}');
    if exists (select 1 from unnest(v_llegaron) e where e <> all(v_todas)) then raise exception 'Alguna botella escaneada no pertenece a este traspaso'; end if;
  end if;
  v_faltan := coalesce((select array_agg(e) from unnest(v_todas) e where e <> all(v_llegaron)), '{}');

  for i in select * from cp_traspaso_items where traspaso_id = p_id order by id loop
    v_dado := (select e from jsonb_array_elements(coalesce(p_recibidas, '[]')) e where (e->>'item_id')::bigint = i.id limit 1);
    v_cod := (select count(*) from cp_traspaso_unidades where item_id = i.id);
    v_cod_ok := (select count(*) from cp_traspaso_unidades where item_id = i.id and unidad_id = any(v_llegaron));
    v_rec := case when v_dado is null then i.cantidad - (v_cod - v_cod_ok) else (v_dado->>'cantidad')::numeric end;
    if v_rec is null or v_rec < 0 then raise exception 'Cantidad recibida inválida en %', i.sku; end if;
    if v_rec > i.cantidad then raise exception 'No se puede recibir más de lo enviado en % (enviado %, recibido %)', i.sku, i.cantidad, v_rec; end if;
    if v_rec < v_cod_ok then raise exception 'En % se escanearon % botellas con código, pero la cantidad recibida es %', i.sku, v_cod_ok, v_rec; end if;
    if v_rec > i.cantidad - (v_cod - v_cod_ok) then raise exception 'En % faltan % botellas con código; no pueden llegar % de %', i.sku, v_cod - v_cod_ok, v_rec, i.cantidad; end if;
    update cp_traspaso_items set cantidad_recibida = v_rec where id = i.id;
    if v_rec < i.cantidad then
      insert into cp_ajustes (fecha, sku, cantidad, tipo, motivo, lote, ubicacion_id)
      values (current_date, i.sku, v_rec - i.cantidad, 'correccion', 'Faltante en traspaso ' || t.folio, t.folio, t.destino_id);
    end if;
  end loop;

  if cardinality(v_todas) > 0 then
    perform set_config('cp.doc', t.folio, true);
    perform set_config('cp.desde', public.cp_ub_nombre(t.origen_id), true);
    perform set_config('cp.hacia', public.cp_ub_nombre(t.destino_id), true);
    update cp_traspaso_unidades set recibida = (unidad_id = any(v_llegaron)) where traspaso_id = p_id;
    update cp_unidades set estado = 'en_almacen', ubicacion_id = t.destino_id where id = any(v_llegaron);
    update cp_unidades set estado = 'extraviada', ubicacion_id = t.destino_id where id = any(v_faltan);
    perform set_config('cp.doc', '', true); perform set_config('cp.desde', '', true); perform set_config('cp.hacia', '', true);
  end if;
  update cp_traspasos set estatus = 'Recibido', fecha_recibido = current_date, nota_recibo = nullif(trim(p_nota), '') where id = p_id;
  return public.cp_traspaso_json(p_id);
end $$;

revoke execute on function public.cp_suc_contar(bigint, jsonb), public.cp_suc_etiqueta(bigint, text) from public, anon, authenticated;

-- ---------- Pantalla de usuarios (solo cambian los mensajes) ----------
create or replace function public.cp_usr_guardar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(trim(p->>'correo')); v_nombre text := nullif(trim(p->>'nombre'), ''); v_yo boolean; v_uid uuid; x jsonb; v_c bigint; v_rol text;
begin
  perform public.cp_usr_exigir();
  if v_correo is null or v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido.'; end if;
  v_yo := v_correo = public.coc_correo();
  select id into v_uid from auth.users where lower(email) = v_correo and email_confirmed_at is not null;

  if p ? 'ubicaciones' or jsonb_typeof(p->'barra') is distinct from 'array' and p ? 'barra' then raise exception 'La página se actualizó. Recárgala e inténtalo otra vez.'; end if;
  if p ? 'general' then
    if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede darlo o quitarlo.'; end if;
    lock table public.cp_duenos in share row exclusive mode;
    if (p->>'general')::boolean then
      if v_uid is null then raise exception 'Primero hay que crear la cuenta de esta persona.'; end if;
      insert into public.cp_duenos (user_id) select v_uid where not exists (select 1 from public.cp_duenos where user_id = v_uid);
    elsif exists (select 1 from public.cp_duenos where user_id = v_uid) then
      if v_yo then raise exception 'No puedes quitarte a ti mismo Control de precios. Pídeselo a otra persona que lo tenga.'; end if;
      delete from public.cp_duenos where user_id = v_uid;
    end if;
  end if;
  for x in select * from jsonb_array_elements(coalesce(p->'barra', '[]')) loop
    v_c := (x->>'id')::bigint; v_rol := x->>'rol';
    if v_c is null or v_c not in (select public.cp_ub_admin()) then raise exception 'Sin permiso para esta sucursal.'; end if;
    if v_yo and not public.cp_es_dueno() and (v_rol is distinct from 'admin' or not coalesce((x->>'activo')::boolean, true)) then raise exception 'No puedes quitarte a ti mismo como administrador de una sucursal. Pídeselo a otro administrador.'; end if;
    if v_rol is null then delete from public.cp_accesos where ubicacion_id = v_c and correo = v_correo;
    else insert into public.cp_accesos (ubicacion_id, correo, rol, activo) values (v_c, v_correo, v_rol, coalesce((x->>'activo')::boolean, true))
      on conflict (ubicacion_id, correo) do update set rol = excluded.rol, activo = excluded.activo;
    end if;
  end loop;

  for x in select * from jsonb_array_elements(coalesce(p->'cocinas', '[]')) loop
    v_c := (x->>'id')::bigint; v_rol := x->>'rol';
    perform public.coc_exigir(v_c, true);
    if v_yo and v_rol is distinct from 'admin' then raise exception 'No puedes quitarte a ti mismo como administrador de una cocina. Pídeselo a otro administrador.'; end if;
    if v_rol is null then delete from public.coc_accesos where cocina_id = v_c and correo = v_correo;
    else insert into public.coc_accesos (cocina_id, correo, rol, nombre) values (v_c, v_correo, v_rol, v_nombre)
      on conflict (cocina_id, correo) do update set rol = excluded.rol, nombre = coalesce(excluded.nombre, public.coc_accesos.nombre);
    end if;
  end loop;
  if v_nombre is not null and not public.cp_usr_fuera(v_correo) then
    insert into public.cp_personas (correo, nombre) values (v_correo, v_nombre) on conflict (correo) do update set nombre = excluded.nombre;
  end if;
  return public.cp_usr_lista();
end $$;

-- ---------- Permisos ----------
revoke execute on function public.cp_suc_producto(bigint, jsonb), public.cp_wansoft_guardar(jsonb) from public, anon;
grant execute on function public.cp_suc_producto(bigint, jsonb), public.cp_wansoft_guardar(jsonb) to authenticated;

notify pgrst, 'reload schema';

-- ########## 2026-12-31_clientes.sql ##########
-- Clientes: un solo sistema para todos, con cliente -> tiendas -> usuarios (como Wansoft).
-- Se ejecuta DESPUÉS de 2026-12-29_usuarios_tres_permisos.sql. No borra datos y se puede repetir. Si algún día se vuelve a ejecutar
-- un archivo anterior, hay que volver a ejecutar este. Incluye la carga rápida de Cocina (2026-12-29_cocina_carga_rapida.sql).
--
--  * cp_clientes: cada empresa. Una tienda es una sucursal de Barra (cp_ubicaciones), una de Cocina (coc_cocinas) o las dos con el
--    mismo nombre; las dos tablas llevan cliente_id y ninguna se queda sin cliente.
--  * Quién ve qué lo siguen decidiendo los permisos por tienda (cp_accesos, coc_accesos). Lo único que se compartía entre sucursales,
--    los items y recetas de Wansoft en Barra, ahora es de cada cliente.
--  * El catálogo de botellas (nombre, categoría, ml y código de barras, sin precios) sigue siendo común a todos.
--  * Solo Control de precios (cp_duenos) da de alta clientes y tiendas.
--
-- Al instalar: las tiendas que están en Barra y en Cocina con el mismo nombre quedan como un cliente con ese nombre; lo demás
-- (almacén principal, cocina de pruebas) queda en "Socaire". Se corrige en la pantalla Clientes.

do $$ begin
  if to_regprocedure('public.cp_suc_producto(bigint,jsonb)') is null then raise exception 'Falta 2026-12-29_usuarios_tres_permisos.sql (4_tres_permisos.sql). Ejecútalo primero. No se cambió nada.'; end if;
end $$;

create table if not exists public.cp_clientes (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) > 0),
  creado timestamptz not null default now()
);
create unique index if not exists cp_clientes_nombre_uq on public.cp_clientes (lower(trim(nombre)));
alter table public.cp_clientes enable row level security;
revoke all on public.cp_clientes from anon, authenticated;
grant select on public.cp_clientes to authenticated;
drop policy if exists cp_clientes_dueno on public.cp_clientes;
create policy cp_clientes_dueno on public.cp_clientes for select to authenticated using (public.cp_es_dueno());

-- ---------- Cada tienda es de un cliente ----------
alter table public.cp_ubicaciones add column if not exists cliente_id bigint references public.cp_clientes(id) on delete restrict;
alter table public.coc_cocinas add column if not exists cliente_id bigint references public.cp_clientes(id) on delete restrict;
do $$
declare r record; v bigint; v_socaire bigint;
begin
  if not exists (select 1 from public.cp_clientes) then
    insert into public.cp_clientes (nombre) values ('Socaire') returning id into v_socaire;
    for r in select u.id, trim(u.nombre) nombre from public.cp_ubicaciones u where not u.principal and lower(trim(u.nombre)) <> 'socaire'
      and exists (select 1 from public.coc_cocinas c where lower(trim(c.nombre)) = lower(trim(u.nombre))) order by u.id loop
      insert into public.cp_clientes (nombre) values (r.nombre) returning id into v;
      update public.cp_ubicaciones set cliente_id = v where id = r.id;
      update public.coc_cocinas set cliente_id = v where lower(trim(nombre)) = lower(r.nombre);
    end loop;
    update public.cp_ubicaciones set cliente_id = v_socaire where cliente_id is null;
    update public.coc_cocinas set cliente_id = v_socaire where cliente_id is null;
  end if;
end $$;
alter table public.cp_ubicaciones alter column cliente_id set not null;
alter table public.coc_cocinas alter column cliente_id set not null;
create index if not exists cp_ubicaciones_cliente on public.cp_ubicaciones (cliente_id);
create index if not exists coc_cocinas_cliente on public.coc_cocinas (cliente_id);

-- Tienda creada sin decir de quién: en Barra es del cliente del almacén principal; en Cocina, del cliente de quien la crea.
create or replace function public.cp_poner_cliente() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_ids bigint[];
begin
  if new.cliente_id is not null then return new; end if;
  if tg_table_name = 'coc_cocinas' and auth.uid() is not null then
    select array_agg(distinct c.cliente_id) into v_ids from public.coc_cocinas c where c.id in (select public.coc_admin());
    if cardinality(v_ids) is distinct from 1 then raise exception 'Manejas cocinas de varios clientes. Crea la tienda en Barra, en Clientes, para elegir de quién es.'; end if;
    new.cliente_id := v_ids[1];
  else
    new.cliente_id := (select cliente_id from public.cp_ubicaciones where principal);
  end if;
  return new;
end $$;
drop trigger if exists cp_ubicaciones_cliente on public.cp_ubicaciones;
create trigger cp_ubicaciones_cliente before insert on public.cp_ubicaciones for each row execute function public.cp_poner_cliente();
drop trigger if exists coc_cocinas_cliente on public.coc_cocinas;
create trigger coc_cocinas_cliente before insert on public.coc_cocinas for each row execute function public.cp_poner_cliente();

-- ---------- Items y recetas de Wansoft: de cada cliente ----------
-- Lo que ya estaba configurado se copia a cada cliente con sucursal en Barra: nadie pierde lo que hoy ve, y desde aquí se separan.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cp_wansoft_items' and column_name = 'cliente_id') then
    alter table public.cp_wansoft_recetas drop constraint if exists cp_wansoft_recetas_clave_fkey;
    alter table public.cp_wansoft_recetas drop constraint cp_wansoft_recetas_pkey;
    alter table public.cp_wansoft_items drop constraint cp_wansoft_items_pkey;
    alter table public.cp_wansoft_items add column cliente_id bigint references public.cp_clientes(id) on delete cascade;
    alter table public.cp_wansoft_recetas add column cliente_id bigint;
    insert into public.cp_wansoft_items (cliente_id, clave, nombre, grupo, contar, actualizado, usuario)
      select c.id, i.clave, i.nombre, i.grupo, i.contar, i.actualizado, i.usuario from public.cp_wansoft_items i
      cross join (select distinct cliente_id id from public.cp_ubicaciones) c where i.cliente_id is null;
    insert into public.cp_wansoft_recetas (cliente_id, clave, sku, ml)
      select c.id, r.clave, r.sku, r.ml from public.cp_wansoft_recetas r
      cross join (select distinct cliente_id id from public.cp_ubicaciones) c where r.cliente_id is null;
    delete from public.cp_wansoft_recetas where cliente_id is null;
    delete from public.cp_wansoft_items where cliente_id is null;
    alter table public.cp_wansoft_items add primary key (cliente_id, clave);
    alter table public.cp_wansoft_recetas add primary key (cliente_id, clave, sku);
    alter table public.cp_wansoft_recetas add constraint cp_wansoft_recetas_item_fkey foreign key (cliente_id, clave) references public.cp_wansoft_items(cliente_id, clave) on update cascade on delete cascade;
  end if;
end $$;

-- Sin cliente (página anterior, o quien solo maneja uno) se toma el único que administra; si son varios, no adivina.
drop function if exists public.cp_wansoft_guardar(jsonb);
create or replace function public.cp_wansoft_guardar(p_items jsonb, p_cliente bigint default null)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare x jsonb; n integer := 0; v_mios bigint[]; v_c bigint := p_cliente;
begin
  select coalesce(array_agg(distinct u.cliente_id), '{}') into v_mios from cp_ubicaciones u where u.id in (select public.cp_ub_admin());
  if cardinality(v_mios) = 0 then raise exception 'Sin permiso'; end if;
  if v_c is null then
    if cardinality(v_mios) > 1 then raise exception 'La página se actualizó. Recárgala e inténtalo otra vez.'; end if;
    v_c := v_mios[1];
  end if;
  if v_c <> all(v_mios) then raise exception 'Sin permiso para este cliente.'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    insert into cp_wansoft_items (cliente_id, clave, nombre, grupo, contar)
    values (v_c, x->>'clave', x->>'nombre', x->>'grupo', (x->>'contar')::boolean)
    on conflict (cliente_id, clave) do update set nombre = excluded.nombre, grupo = excluded.grupo, contar = excluded.contar, actualizado = now(), usuario = auth.uid();
    if jsonb_typeof(x->'receta') = 'array' then
      delete from cp_wansoft_recetas where cliente_id = v_c and clave = x->>'clave';
      insert into cp_wansoft_recetas (cliente_id, clave, sku, ml)
      select v_c, x->>'clave', r->>'sku', (r->>'ml')::numeric from jsonb_array_elements(x->'receta') r;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Igual que en 2026-12-29_usuarios_tres_permisos.sql; solo cambia que los items y recetas son los del cliente de la sucursal.
create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cliente bigint := (select u.cliente_id from public.cp_ubicaciones u where u.id = p_ubicacion);
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then
    -- Operador: solo las botellas que se pesan aquí, sin nada que diga cuánto hay o cuánto debería quedar.
    return jsonb_build_object('rol', 'operador',
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p where p.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c where c.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where u.id in (select b.unidad_id from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'sku', b.sku, 'producto', b.producto, 'estado', b.estado, 'unidad_id', b.unidad_id, 'fecha_alta', b.fecha_alta) order by b.producto, b.id)
      from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
  end if;
  return jsonb_build_object('rol', 'admin', 'cliente_id', v_cliente,
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'config', (select jsonb_build_object('shot_ml', c.shot_ml, 'peso_tolerancia', c.peso_tolerancia) from public.cp_config c where c.id = 1),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'wansoft_items', coalesce((select jsonb_agg(jsonb_build_object('clave', w.clave, 'nombre', w.nombre, 'grupo', w.grupo, 'contar', w.contar) order by w.clave) from public.cp_wansoft_items w where w.cliente_id = v_cliente), '[]'),
    'wansoft_recetas', coalesce((select jsonb_agg(jsonb_build_object('clave', r.clave, 'sku', r.sku, 'ml', r.ml)) from public.cp_wansoft_recetas r where r.cliente_id = v_cliente), '[]'),
    -- Botellas con etiqueta: las que están aquí (para darlas de alta) y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where (u.estado = 'en_almacen' and public.cp_ub(u.ubicacion_id) = p_ubicacion)
        or u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(to_jsonb(b) - 'usuario' order by b.id) from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'pesajes', coalesce((select jsonb_agg(to_jsonb(x) - 'usuario' order by x.id) from public.cp_pesajes x join public.cp_botellas_peso b on b.id = x.botella_id where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
end $$;

-- ---------- Cocina: de qué cliente es cada una ----------
create or replace function public.coc_cliente(p_cocina bigint) returns text language sql stable security definer set search_path = '' as $$
  select k.nombre from public.coc_cocinas c join public.cp_clientes k on k.id = c.cliente_id where c.id = p_cocina and c.id in (select public.coc_mias())
$$;
-- Igual que en 2026-12-29_cocina_carga_rapida.sql, con el nombre del cliente en cada cocina.
create or replace function public.coc_cargar(p_cocina bigint default null) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare cs jsonb; c bigint; abiertas bigint[]; ultimas bigint[];
begin
  select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('cliente', public.coc_cliente(m.id))), '[]') into cs from public.coc_mis_cocinas() m;
  select (x->>'id')::bigint into c from jsonb_array_elements(cs) with ordinality t(x, n) order by (x->>'id')::bigint is distinct from p_cocina, n limit 1;
  if c is null then return jsonb_build_object('cocinas', cs); end if;
  -- El detalle solo hace falta de las semanas abiertas; el conteo, también de la anterior a cada una (de ahí sale el inicial).
  select coalesce(array_agg(id) filter (where estado = 'abierta'), '{}'), coalesce(array_agg(id) filter (where n <= 4), '{}') into abiertas, ultimas
  from (select id, estado, row_number() over (order by lunes desc) n from public.coc_semanas where cocina_id = c) s;
  return jsonb_build_object('cocinas', cs, 'cocina_id', c,
    'insumos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.orden, x.id), '[]') from public.coc_insumos x where x.cocina_id = c),
    'semanas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.lunes), '[]') from public.coc_semanas x where x.cocina_id = c),
    'movimientos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.coc_movimientos x where x.cocina_id = c and x.semana_id = any(abiertas)),
    'conteos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.insumo_id), '[]') from public.coc_conteos x where x.cocina_id = c and x.semana_id = any(ultimas)),
    'ventas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.platillo_id), '[]') from public.coc_ventas x where x.cocina_id = c and x.semana_id = any(abiertas)),
    'precios', (select coalesce(jsonb_agg(to_jsonb(x) order by x.insumo_id, x.desde), '[]') from public.coc_precios x where x.cocina_id = c),
    'platillos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.nombre, x.id), '[]') from public.coc_platillos x where x.cocina_id = c),
    'recetas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from public.coc_recetas x where x.cocina_id = c),
    'items', (select coalesce(jsonb_agg(to_jsonb(x) order by x.receta_id, x.insumo_id), '[]') from public.coc_receta_items x where x.cocina_id = c),
    'cierres', (select coalesce(jsonb_agg(to_jsonb(x) order by x.semana_id, x.insumo_id), '[]') from public.coc_cierres x where x.cocina_id = c),
    'accesos', (select coalesce(jsonb_agg(to_jsonb(x) order by x.correo), '[]') from public.coc_accesos x where x.cocina_id = c));
end $$;
revoke execute on function public.coc_cargar(bigint) from public, anon;
grant execute on function public.coc_cargar(bigint) to authenticated;

-- ---------- Pantalla de usuarios: igual que antes, y de qué cliente es cada tienda ----------
create or replace function public.cp_usr_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dueno boolean := public.cp_es_dueno();
begin
  perform public.cp_usr_exigir();
  return jsonb_build_object('general', v_dueno,
    'clientes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre) order by c.nombre), '[]') from public.cp_clientes c
      where c.id in (select u.cliente_id from public.cp_ubicaciones u where u.id in (select public.cp_ub_admin())) or c.id in (select k.cliente_id from public.coc_cocinas k where k.id in (select public.coc_admin()))),
    'ubicaciones', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'cliente_id', cliente_id) order by orden, nombre), '[]') from public.cp_ubicaciones where activa and id in (select public.cp_ub_admin())),
    'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'cliente_id', cliente_id) order by nombre), '[]') from public.coc_cocinas where id in (select public.coc_admin())),
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('correo', c.correo,
        'nombre', coalesce((select nombre from public.cp_personas where correo = c.correo), (select max(nombre) from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))),
        'yo', c.correo = public.coc_correo(), 'cuenta', exists (select 1 from auth.users u where lower(u.email) = c.correo and u.email_confirmed_at is not null), 'otros', public.cp_usr_fuera(c.correo),
        'general', v_dueno and exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = c.correo),
        'barra', (select coalesce(jsonb_agg(jsonb_build_object('id', ubicacion_id, 'rol', rol, 'activo', activo)), '[]') from public.cp_accesos where correo = c.correo and ubicacion_id in (select public.cp_ub_admin())),
        'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', cocina_id, 'rol', rol)), '[]') from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))) order by c.correo), '[]')
      from (select correo from public.coc_accesos where cocina_id in (select public.coc_admin())
        union select correo from public.cp_accesos where ubicacion_id in (select public.cp_ub_admin())
        union select lower(u.email) from public.cp_duenos d join auth.users u on u.id = d.user_id where v_dueno) c));
end $$;

-- ---------- Pantalla de clientes (solo Control de precios) ----------
create or replace function public.cp_cli_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'nombre', k.nombre, 'tiendas', (
      select coalesce(jsonb_agg(jsonb_build_object('nombre', coalesce(u.nombre, c.nombre), 'ubicacion_id', u.id, 'cocina_id', c.id, 'principal', coalesce(u.principal, false), 'activa', coalesce(u.activa, true)) order by coalesce(u.nombre, c.nombre)), '[]')
      from (select * from public.cp_ubicaciones where cliente_id = k.id) u full join (select * from public.coc_cocinas where cliente_id = k.id) c on lower(trim(c.nombre)) = lower(trim(u.nombre)))) order by k.nombre), '[]')
    from public.cp_clientes k);
end $$;
-- p = { id?, nombre }. Sin id, lo crea. Regresa la lista y el id.
create or replace function public.cp_cli_guardar(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint := (p->>'id')::bigint; v_nombre text := trim(p->>'nombre');
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  if coalesce(v_nombre, '') = '' then raise exception 'Escribe el nombre del cliente.'; end if;
  if exists (select 1 from public.cp_clientes where lower(trim(nombre)) = lower(v_nombre) and id is distinct from v_id) then raise exception 'Ya hay un cliente con ese nombre.'; end if;
  if v_id is null then insert into public.cp_clientes (nombre) values (v_nombre) returning id into v_id;
  else
    update public.cp_clientes set nombre = v_nombre where id = v_id;
    if not found then raise exception 'Ese cliente ya no existe.'; end if;
  end if;
  return jsonb_build_object('id', v_id, 'clientes', public.cp_cli_lista());
end $$;
-- p = { cliente_id, nombre, barra, cocina }. Si la tienda ya está en uno de los dos sistemas, le agrega el otro.
create or replace function public.cp_cli_tienda(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_c bigint := (p->>'cliente_id')::bigint; v_nombre text := trim(p->>'nombre'); v_barra boolean := coalesce((p->>'barra')::boolean, false); v_cocina boolean := coalesce((p->>'cocina')::boolean, false); v_de bigint; v_k bigint;
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  perform 1 from public.cp_clientes where id = v_c for update;
  if not found then raise exception 'Ese cliente ya no existe.'; end if;
  if coalesce(v_nombre, '') = '' then raise exception 'Escribe el nombre de la tienda.'; end if;
  if not v_barra and not v_cocina then raise exception 'Elige Barra, Cocina o las dos.'; end if;
  if v_barra then
    select cliente_id into v_de from public.cp_ubicaciones where lower(trim(nombre)) = lower(v_nombre);
    if v_de = v_c then raise exception 'Este cliente ya tiene esa tienda en Barra.'; end if;
    if found then raise exception 'Otro cliente ya tiene en Barra una tienda con ese nombre. Agrégale el del cliente, por ejemplo: % %.', (select nombre from public.cp_clientes where id = v_c), v_nombre; end if;
    insert into public.cp_ubicaciones (nombre, orden, cliente_id) select v_nombre, coalesce(max(orden), 0) + 1, v_c from public.cp_ubicaciones;
  end if;
  if v_cocina then
    if exists (select 1 from public.coc_cocinas where cliente_id = v_c and lower(trim(nombre)) = lower(v_nombre)) then raise exception 'Este cliente ya tiene esa tienda en Cocina.'; end if;
    insert into public.coc_cocinas (nombre, cliente_id) values (v_nombre, v_c) returning id into v_k;
    insert into public.coc_accesos (cocina_id, correo, rol) values (v_k, public.coc_correo(), 'admin');
  end if;
  return public.cp_cli_lista();
end $$;
-- Pasa una tienda a otro cliente. Sus botellas, semanas y usuarios se van con ella; los items y recetas de Barra son del cliente y se quedan.
create or replace function public.cp_cli_mover(p_ubicacion bigint, p_cocina bigint, p_cliente bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_nombre text := coalesce((select nombre from public.cp_ubicaciones where id = p_ubicacion), (select nombre from public.coc_cocinas where id = p_cocina));
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  if v_nombre is null then raise exception 'Esa tienda ya no existe.'; end if;
  if not exists (select 1 from public.cp_clientes where id = p_cliente) then raise exception 'Ese cliente ya no existe.'; end if;
  if exists (select 1 from public.cp_ubicaciones where id = p_ubicacion and principal) then raise exception 'El almacén principal no se puede pasar a otro cliente.'; end if;
  if exists (select 1 from public.coc_cocinas where cliente_id = p_cliente and p_cocina is not null and id <> p_cocina and lower(trim(nombre)) = lower(trim(v_nombre))) then raise exception 'Ese cliente ya tiene una tienda con ese nombre en Cocina.'; end if;
  update public.cp_ubicaciones set cliente_id = p_cliente where id = p_ubicacion;
  update public.coc_cocinas set cliente_id = p_cliente where id = p_cocina;
  return public.cp_cli_lista();
end $$;
create or replace function public.cp_cli_borrar(p_id bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.cp_es_dueno() then raise exception 'Solo quien tiene Control de precios puede ver y cambiar clientes.'; end if;
  if exists (select 1 from public.cp_ubicaciones where cliente_id = p_id) or exists (select 1 from public.coc_cocinas where cliente_id = p_id) then raise exception 'Este cliente tiene tiendas. Pásalas antes a otro cliente.'; end if;
  delete from public.cp_clientes where id = p_id;
  return public.cp_cli_lista();
end $$;

-- ---------- Permisos ----------
revoke execute on function public.cp_poner_cliente() from public, anon, authenticated;
revoke execute on function public.cp_wansoft_guardar(jsonb, bigint), public.coc_cliente(bigint), public.cp_cli_lista(), public.cp_cli_guardar(jsonb), public.cp_cli_tienda(jsonb), public.cp_cli_mover(bigint, bigint, bigint), public.cp_cli_borrar(bigint) from public, anon;
grant execute on function public.cp_wansoft_guardar(jsonb, bigint), public.coc_cliente(bigint), public.cp_cli_lista(), public.cp_cli_guardar(jsonb), public.cp_cli_tienda(jsonb), public.cp_cli_mover(bigint, bigint, bigint), public.cp_cli_borrar(bigint) to authenticated;

notify pgrst, 'reload schema';

-- Comprobación: cada tienda con su cliente
select k.nombre as cliente, 'Barra' as sistema, u.nombre as tienda from public.cp_ubicaciones u join public.cp_clientes k on k.id = u.cliente_id
union all select k.nombre, 'Cocina', c.nombre from public.coc_cocinas c join public.cp_clientes k on k.id = c.cliente_id order by 1, 3, 2;

-- ########## 2026-12-31_sudo.sql ##########
-- SUDO: entra a todo Barra y todo Cocina, y nadie puede quitarle el acceso, bajarle el permiso ni cambiarle la contraseña.
-- Se ejecuta DESPUÉS de 2026-12-31_clientes.sql. No borra datos y se puede repetir. Si algún día se vuelve a ejecutar un archivo
-- anterior, hay que volver a ejecutar este.
--
--  * Hay un SUDO principal (el dueño del sistema). A él no lo puede quitar nadie, ni otro SUDO.
--  * Solo el principal nombra a otros SUDO y solo él se los puede quitar.
--  * SUDO incluye Control de precios y administrador en todas las cocinas, también en las que se creen después.
--  * Lo cuidan disparadores en las tablas: vale igual desde la pantalla, por la API o con cualquier otra función.
--
-- El principal es quien hoy tiene Control de precios. Si lo tienen varias personas, el archivo se detiene sin cambiar nada y dice
-- cuáles son: escribe el correo del principal entre las comillas de la línea "v_correo" y ejecútalo otra vez.

do $$ begin
  if to_regprocedure('public.cp_cli_lista()') is null then raise exception 'Falta 2026-12-31_clientes.sql (5_clientes.sql). Ejecútalo primero. No se cambió nada.'; end if;
end $$;

create table if not exists public.cp_sudo (
  user_id uuid primary key references auth.users(id) on delete restrict,
  principal boolean not null default false,
  creado timestamptz not null default now()
);
create unique index if not exists cp_sudo_un_principal on public.cp_sudo (principal) where principal;
alter table public.cp_sudo enable row level security;  -- sin políticas ni permisos: solo la usan las funciones
revoke all on public.cp_sudo from anon, authenticated;

do $$
declare v_correo text := '';   -- correo del SUDO principal; vacío = la única persona con Control de precios
  v_ids uuid[]; v_lista text;
begin
  if exists (select 1 from public.cp_sudo where principal) then return; end if;
  select array_agg(u.id), string_agg(u.email, ', ' order by u.email) into v_ids, v_lista from public.cp_duenos d join auth.users u on u.id = d.user_id
    where u.email_confirmed_at is not null and (trim(v_correo) = '' or lower(u.email) = lower(trim(v_correo)));
  if v_ids is null then raise exception 'Nadie con Control de precios tiene ese correo. No se cambió nada.'; end if;
  if cardinality(v_ids) > 1 then raise exception 'Varias personas tienen Control de precios: %. Escribe el correo del SUDO principal en la línea v_correo y ejecuta otra vez. No se cambió nada.', v_lista; end if;
  insert into public.cp_sudo (user_id, principal) values (v_ids[1], true);
end $$;

-- ---------- Quién es SUDO ----------
create or replace function public.cp_es_sudo(p_correo text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cp_sudo s join auth.users u on u.id = s.user_id where lower(u.email) = p_correo)
$$;
create or replace function public.cp_sudo_principal() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cp_sudo where user_id = auth.uid() and principal)
$$;

-- ---------- Lo que nadie puede hacerle a un SUDO ----------
create or replace function public.cp_proteger_sudo() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'cp_duenos' then
    if exists (select 1 from public.cp_sudo where user_id = old.user_id) and (tg_op = 'DELETE' or new.user_id is distinct from old.user_id)
    then raise exception 'Esta persona es SUDO: no se le puede quitar el acceso.'; end if;
  elsif tg_table_name = 'coc_accesos' then
    if tg_op = 'INSERT' then
      if public.cp_es_sudo(new.correo) then
        if exists (select 1 from public.coc_accesos where cocina_id = new.cocina_id and correo = new.correo) then return null; end if;  -- ya entra
        new.rol := 'admin';
      end if;
      return new;
    end if;
    if public.cp_es_sudo(old.correo) and exists (select 1 from public.coc_cocinas where id = old.cocina_id)
      and (tg_op = 'DELETE' or (new.cocina_id, new.correo, new.rol) is distinct from (old.cocina_id, old.correo, old.rol))
    then raise exception 'Esta persona es SUDO: no se le puede quitar ni cambiar el acceso.'; end if;
  else  -- cp_personas: su nombre
    if public.cp_es_sudo(old.correo) and old.correo is distinct from public.coc_correo() and not public.cp_sudo_principal()
      and (tg_op = 'DELETE' or new is distinct from old) then raise exception 'Esta persona es SUDO: solo ella puede cambiar sus datos.'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists cp_duenos_sudo on public.cp_duenos;
create trigger cp_duenos_sudo before update or delete on public.cp_duenos for each row execute function public.cp_proteger_sudo();
drop trigger if exists coc_accesos_sudo on public.coc_accesos;
create trigger coc_accesos_sudo before insert or update or delete on public.coc_accesos for each row execute function public.cp_proteger_sudo();
drop trigger if exists cp_personas_sudo on public.cp_personas;
create trigger cp_personas_sudo before update or delete on public.cp_personas for each row execute function public.cp_proteger_sudo();

-- ---------- SUDO entra a todo ----------
create or replace function public.cp_sudo_abrir() returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cp_duenos (user_id) select s.user_id from public.cp_sudo s where not exists (select 1 from public.cp_duenos d where d.user_id = s.user_id);
  -- Si ya estaba como operador, primero sube a administrador.
  update public.coc_accesos a set rol = 'admin' where a.rol <> 'admin' and public.cp_es_sudo(a.correo);
  insert into public.coc_accesos (cocina_id, correo, rol) select c.id, lower(u.email), 'admin' from public.coc_cocinas c cross join public.cp_sudo s join auth.users u on u.id = s.user_id
    where not exists (select 1 from public.coc_accesos a where a.cocina_id = c.id and a.correo = lower(u.email));
end $$;
create or replace function public.cp_sudo_cocina_nueva() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.cp_sudo_abrir(); return null; end $$;
drop trigger if exists coc_cocinas_sudo on public.coc_cocinas;
create trigger coc_cocinas_sudo after insert on public.coc_cocinas for each statement execute function public.cp_sudo_cocina_nueva();

-- Nombrar o quitar un SUDO: solo el principal. Al quitarlo conserva Control de precios y sus cocinas, ya como cualquier otra persona.
create or replace function public.cp_sudo_poner(p_correo text, p_sudo boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_correo text := lower(trim(p_correo)); v_uid uuid;
begin
  if not public.cp_sudo_principal() then raise exception 'Solo el SUDO principal puede nombrar o quitar a otros SUDO.'; end if;
  select id into v_uid from auth.users where lower(email) = v_correo and email_confirmed_at is not null;
  if v_uid is null then raise exception 'Primero hay que crear la cuenta de esta persona.'; end if;
  if v_uid = auth.uid() then raise exception 'Eres el SUDO principal: tu acceso no se puede quitar.'; end if;
  if p_sudo then
    insert into public.cp_sudo (user_id) values (v_uid) on conflict do nothing;
    perform public.cp_sudo_abrir();
  else delete from public.cp_sudo where user_id = v_uid and not principal;
  end if;
  return public.cp_usr_lista();
end $$;

-- ---------- Pantalla de usuarios: igual que antes, y quién es SUDO ----------
create or replace function public.cp_usr_lista() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_dueno boolean := public.cp_es_dueno();
begin
  perform public.cp_usr_exigir();
  return jsonb_build_object('general', v_dueno, 'principal', public.cp_sudo_principal(),
    'clientes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre) order by c.nombre), '[]') from public.cp_clientes c
      where c.id in (select u.cliente_id from public.cp_ubicaciones u where u.id in (select public.cp_ub_admin())) or c.id in (select k.cliente_id from public.coc_cocinas k where k.id in (select public.coc_admin()))),
    'ubicaciones', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'cliente_id', cliente_id) order by orden, nombre), '[]') from public.cp_ubicaciones where activa and id in (select public.cp_ub_admin())),
    'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'cliente_id', cliente_id) order by nombre), '[]') from public.coc_cocinas where id in (select public.coc_admin())),
    'personas', (select coalesce(jsonb_agg(jsonb_build_object('correo', c.correo,
        'nombre', coalesce((select nombre from public.cp_personas where correo = c.correo), (select max(nombre) from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))),
        'yo', c.correo = public.coc_correo(), 'sudo', public.cp_es_sudo(c.correo), 'cuenta', exists (select 1 from auth.users u where lower(u.email) = c.correo and u.email_confirmed_at is not null), 'otros', public.cp_usr_fuera(c.correo),
        'general', v_dueno and exists (select 1 from public.cp_duenos d join auth.users u on u.id = d.user_id where lower(u.email) = c.correo),
        'barra', (select coalesce(jsonb_agg(jsonb_build_object('id', ubicacion_id, 'rol', rol, 'activo', activo)), '[]') from public.cp_accesos where correo = c.correo and ubicacion_id in (select public.cp_ub_admin())),
        'cocinas', (select coalesce(jsonb_agg(jsonb_build_object('id', cocina_id, 'rol', rol)), '[]') from public.coc_accesos where correo = c.correo and cocina_id in (select public.coc_admin()))) order by c.correo), '[]')
      from (select correo from public.coc_accesos where cocina_id in (select public.coc_admin())
        union select correo from public.cp_accesos where ubicacion_id in (select public.cp_ub_admin())
        union select lower(u.email) from public.cp_duenos d join auth.users u on u.id = d.user_id where v_dueno) c));
end $$;

-- Igual que en 2026-12-29_usuarios.sql; ahora nadie más que el principal puede cambiar la contraseña de un SUDO.
create or replace function public.cp_usr_puede(p_correo text, p_accion text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_correo text := lower(trim(p_correo)); v_uid uuid; v_conf boolean;
begin
  perform public.cp_usr_exigir();
  select id, email_confirmed_at is not null into v_uid, v_conf from auth.users where lower(email) = v_correo;
  if p_accion = 'clave' then
    if v_uid is null then raise exception 'Esa persona todavía no tiene cuenta.'; end if;
    if v_correo = public.coc_correo() then raise exception 'Tu propia contraseña se cambia en Mi contraseña.'; end if;
    if public.cp_es_sudo(v_correo) and not public.cp_sudo_principal() then raise exception 'Esta persona es SUDO: nadie más puede cambiar su contraseña.'; end if;
    if public.cp_usr_fuera(v_correo) then raise exception 'Esta persona también entra a algo que tú no administras. Solo quien administre todo puede cambiar su contraseña.'; end if;
    if not exists (select 1 from public.coc_accesos where correo = v_correo) and not exists (select 1 from public.cp_accesos where correo = v_correo) and not exists (select 1 from public.cp_duenos where user_id = v_uid)
    then raise exception 'Esa persona no está en tu lista de usuarios.'; end if;
  elsif p_accion is distinct from 'crear' then raise exception 'Acción inválida.'; end if;
  return jsonb_build_object('user_id', v_uid, 'confirmada', coalesce(v_conf, false));
end $$;

-- ---------- Permisos ----------
revoke execute on function public.cp_es_sudo(text), public.cp_sudo_principal(), public.cp_proteger_sudo(), public.cp_sudo_abrir(), public.cp_sudo_cocina_nueva() from public, anon, authenticated;
revoke execute on function public.cp_sudo_poner(text, boolean) from public, anon;
grant execute on function public.cp_sudo_poner(text, boolean) to authenticated;

select public.cp_sudo_abrir();
notify pgrst, 'reload schema';

-- Comprobación: quién quedó como SUDO y a cuántas cocinas entra
select u.email as sudo, s.principal, (select count(*) from public.coc_accesos a where a.correo = lower(u.email) and a.rol = 'admin') || ' de ' || (select count(*) from public.coc_cocinas) as cocinas
from public.cp_sudo s join auth.users u on u.id = s.user_id;

-- ########## 2026-12-31_respaldo_completo.sql ##########
-- Respaldo completo de Barra y Cocina en un archivo, y su restauración en una instalación nueva.
-- Se ejecuta DESPUÉS de 2026-12-31_sudo.sql. Solo agrega funciones: no cambia ni borra datos, y se puede repetir.
--
--  * El Excel de Datos y respaldo solo trae la parte de precios e inventario de Barra. Este archivo trae TODAS las tablas cp_ y coc_
--    (también las que se agreguen después): clientes, tiendas, permisos, botellas de barra, pesajes, items, recetas y todo Cocina.
--  * Solo lo descarga un SUDO, porque trae los datos de todos los clientes. No trae contraseñas: esas cuentas son de Supabase.
--  * Restaurar es solo para el SUDO principal y solo en una instalación recién hecha. Si ya hay datos, se detiene: nunca reemplaza.
--  * Va como texto, no como JSON, para que el navegador no redondee ningún número.

do $$ begin
  if to_regprocedure('public.cp_sudo_principal()') is null then raise exception 'Falta 2026-12-31_sudo.sql (6_sudo.sql). Ejecútalo primero. No se cambió nada.'; end if;
end $$;

-- Tablas de los dos sistemas, cada una después de las que necesita.
create or replace function public.cp_resp_tablas() returns text[] language plpgsql stable security definer set search_path = '' as $$
declare v_todas text[]; v_orden text[] := '{}'; v_sig text[];
begin
  select array_agg(c.relname::text order by c.relname) into v_todas from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (c.relname like 'cp\_%' or c.relname like 'coc\_%');
  loop
    select array_agg(t order by t) into v_sig from unnest(v_todas) t where t <> all(v_orden) and not exists (
      select 1 from pg_catalog.pg_constraint k join pg_catalog.pg_class d on d.oid = k.confrelid
      where k.contype = 'f' and k.conrelid = format('public.%I', t)::regclass and k.confrelid <> k.conrelid
        and d.relnamespace = 'public'::regnamespace and d.relname::text <> all(v_orden));
    exit when v_sig is null;
    v_orden := v_orden || v_sig;
  end loop;
  if cardinality(v_orden) <> cardinality(v_todas) then raise exception 'Hay tablas que dependen unas de otras en círculo.'; end if;
  return v_orden;
end $$;

-- Recién instalada: solo lo que pone el instalador (configuración, almacén principal y quien instaló).
create or replace function public.cp_resp_vacia() returns boolean language plpgsql stable security definer set search_path = '' as $$
declare t text; v boolean;
begin
  foreach t in array public.cp_resp_tablas() loop
    continue when t in ('cp_config', 'cp_ieps_tramos', 'cp_categorias', 'cp_palabras_categoria', 'cp_densidades', 'cp_personas');
    execute format('select count(*) > %s from public.%I', case when t in ('cp_ubicaciones', 'cp_clientes', 'cp_duenos', 'cp_sudo') then 1 else 0 end, t) into v;
    if v then return false; end if;
  end loop;
  return true;
end $$;

create or replace function public.cp_respaldo_estado() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('sudo', exists (select 1 from public.cp_sudo where user_id = auth.uid()), 'restaurar', public.cp_sudo_principal() and public.cp_resp_vacia())
$$;

create or replace function public.cp_respaldo_completo() returns text language plpgsql stable security definer set search_path = '' set statement_timeout = '120s' as $$
declare t text; v_filas jsonb; v_tablas jsonb := '{}';
begin
  if not exists (select 1 from public.cp_sudo where user_id = auth.uid()) then raise exception 'Solo un SUDO puede descargar el respaldo completo.'; end if;
  foreach t in array public.cp_resp_tablas() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x', t) into v_filas;
    v_tablas := v_tablas || jsonb_build_object(t, v_filas);
  end loop;
  return jsonb_build_object('formato', 'socaire-respaldo-completo', 'version', 1, 'generado', now(), 'tablas', v_tablas,
    'contadores', (select coalesce(jsonb_object_agg(s.sequencename, s.last_value), '{}') from pg_catalog.pg_sequences s
      where s.schemaname = 'public' and (s.sequencename like 'cp\_%' or s.sequencename like 'coc\_%') and s.last_value is not null),
    -- Quién es cada cuenta, para reconocerla en otro proyecto. Sin contraseñas.
    'cuentas', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'correo', lower(u.email))), '[]') from auth.users u
      where u.id in (select user_id from public.cp_duenos) or lower(u.email) in (select correo from public.cp_accesos union select correo from public.coc_accesos union select correo from public.cp_personas)))::text;
end $$;

create or replace function public.cp_restaurar_completo(p text) returns jsonb language plpgsql security definer set search_path = '' set statement_timeout = '120s' as $$
declare r jsonb; v_orden text[]; t text; v_cols text; v_malas text; c record; n bigint; v_total bigint := 0; v_pendientes jsonb;
begin
  if not public.cp_sudo_principal() then raise exception 'Solo el SUDO principal puede restaurar un respaldo completo.'; end if;
  perform pg_advisory_xact_lock(hashtext('cp_restaurar_completo'));
  if not public.cp_resp_vacia() then raise exception 'Este sistema ya tiene datos. El respaldo completo solo se restaura en una instalación nueva. No se cambió nada.'; end if;
  begin r := p::jsonb; exception when others then raise exception 'El archivo está incompleto o dañado. No se cambió nada.'; end;
  if r->>'formato' is distinct from 'socaire-respaldo-completo' or r->>'version' is distinct from '1' then raise exception 'Este archivo no es un respaldo completo de Barra y Cocina.'; end if;
  -- Las cuentas que ya existen aquí con el mismo correo tienen otro número: se cambia en todo el respaldo.
  for c in select x->>'id' antes, u.id::text ahora from jsonb_array_elements(r->'cuentas') x join auth.users u on lower(u.email) = x->>'correo' and u.email_confirmed_at is not null where u.id::text <> x->>'id' loop
    p := replace(p, c.antes, c.ahora);
  end loop;
  r := p::jsonb;

  v_orden := public.cp_resp_tablas();
  select string_agg(k, ', ') into v_malas from jsonb_object_keys(r->'tablas') k where k <> all(v_orden);
  if v_malas is not null then raise exception 'El respaldo es de una versión más nueva (trae %). Instala primero esa versión. No se cambió nada.', v_malas; end if;
  foreach t in array v_orden loop execute format('alter table public.%I disable trigger user', t); end loop;
  for i in reverse cardinality(v_orden)..1 loop
    continue when v_orden[i] in ('cp_duenos', 'cp_sudo');
    execute format('delete from public.%I where true', v_orden[i]);  -- Supabase no acepta por la API un delete sin where
  end loop;
  foreach t in array v_orden loop
    continue when t in ('cp_duenos', 'cp_sudo') or not r->'tablas' ? t or jsonb_array_length(r->'tablas'->t) = 0;
    select string_agg(k, ', ') into v_malas from jsonb_object_keys(r->'tablas'->t->0) k
      where not exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = format('public.%I', t)::regclass and a.attname = k and a.attnum > 0 and not a.attisdropped);
    if v_malas is not null then raise exception 'El respaldo es de una versión más nueva (% trae %). Instala primero esa versión. No se cambió nada.', t, v_malas; end if;
    select string_agg(quote_ident(k), ', ') into v_cols from jsonb_object_keys(r->'tablas'->t->0) k;
    execute format('insert into public.%1$I (%2$s) overriding system value select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)', t, v_cols) using r->'tablas'->t;
    get diagnostics n = row_count;
    if n <> jsonb_array_length(r->'tablas'->t) then raise exception 'No entraron todos los renglones de %. No se cambió nada.', t; end if;
    v_total := v_total + n;
  end loop;
  foreach t in array v_orden loop execute format('alter table public.%I enable trigger user', t); end loop;
  for c in select key, value::bigint v from jsonb_each_text(r->'contadores') loop
    if to_regclass(format('public.%I', c.key)) is not null then perform setval(format('public.%I', c.key)::regclass, c.v, true); end if;
  end loop;

  -- Control de precios y SUDO: solo quien ya tiene cuenta aquí. El principal sigue siendo quien instaló.
  insert into public.cp_duenos (user_id) select u.id from jsonb_array_elements(r->'tablas'->'cp_duenos') x join auth.users u on u.id::text = x->>'user_id' and u.email_confirmed_at is not null on conflict do nothing;
  insert into public.cp_sudo (user_id) select u.id from jsonb_array_elements(r->'tablas'->'cp_sudo') x join auth.users u on u.id::text = x->>'user_id' and u.email_confirmed_at is not null on conflict do nothing;
  perform public.cp_sudo_abrir();
  select coalesce(jsonb_agg(x->>'correo' order by x->>'correo'), '[]') into v_pendientes from jsonb_array_elements(r->'cuentas') x
    where not exists (select 1 from auth.users u where lower(u.email) = x->>'correo' and u.email_confirmed_at is not null);
  return jsonb_build_object('renglones', v_total, 'generado', r->>'generado', 'sin_cuenta', v_pendientes);
end $$;

revoke execute on function public.cp_resp_tablas(), public.cp_resp_vacia() from public, anon, authenticated;
revoke execute on function public.cp_respaldo_estado(), public.cp_respaldo_completo(), public.cp_restaurar_completo(text) from public, anon;
grant execute on function public.cp_respaldo_estado(), public.cp_respaldo_completo(), public.cp_restaurar_completo(text) to authenticated;

notify pgrst, 'reload schema';

-- ########## 2026-12-31_aviso_de_pago.sql ##########
-- Aviso de pago del sistema: al entrar, los administradores de un cliente ven el monto pendiente y su fecha de corte.
-- Se ejecuta DESPUÉS de 2026-12-31_sudo.sql. No borra datos y se puede repetir.
--
--  * No es automático: un SUDO pone monto y fecha de cada cliente, y el aviso se ve desde ese momento hasta que un SUDO lo quita.
--  * Solo avisa: no bloquea nada, ni cuando la fecha ya pasó.
--  * Lo ven los administradores de las tiendas del cliente, en Barra o en Cocina. El operador no recibe nada, ni por la API.
--  * SUDO y Control de precios no lo ven al entrar: son quienes cobran.

do $$ begin
  if to_regprocedure('public.cp_sudo_principal()') is null then raise exception 'Falta 2026-12-31_sudo.sql (6_sudo.sql). Ejecútalo primero. No se cambió nada.'; end if;
end $$;

create table if not exists public.cp_cobros (
  cliente_id bigint primary key references public.cp_clientes(id) on delete cascade,
  monto numeric(12,2) not null check (monto > 0),
  fecha_corte date not null,
  activo boolean not null default true,  -- false = ya pagó; se conserva el monto para la próxima vez
  actualizado timestamptz not null default now()
);
alter table public.cp_cobros enable row level security;  -- sin políticas ni permisos: solo la usan las funciones
revoke all on public.cp_cobros from anon, authenticated;

-- Los avisos de todos los clientes, para la pantalla Clientes. Regresa null a quien no es SUDO: así la pantalla no muestra esa parte.
create or replace function public.cp_cobro_lista() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.cp_sudo where user_id = auth.uid()) then
    (select coalesce(jsonb_agg(jsonb_build_object('cliente_id', c.cliente_id, 'monto', c.monto, 'fecha_corte', c.fecha_corte, 'activo', c.activo,
      'dias', c.fecha_corte - (now() at time zone 'America/Mexico_City')::date)), '[]') from public.cp_cobros c) end
$$;

create or replace function public.cp_cobro_poner(p_cliente bigint, p_monto numeric, p_fecha date) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cp_sudo where user_id = auth.uid()) then raise exception 'Solo un SUDO puede poner o quitar avisos de pago.'; end if;
  if not exists (select 1 from public.cp_clientes where id = p_cliente) then raise exception 'Ese cliente ya no existe.'; end if;
  if p_monto is null or p_monto < 0.01 or p_monto >= 10000000000 then raise exception 'Escribe el monto a pagar.'; end if;
  if p_fecha is null then raise exception 'Elige la fecha de corte.'; end if;
  insert into public.cp_cobros (cliente_id, monto, fecha_corte) values (p_cliente, p_monto, p_fecha)
    on conflict (cliente_id) do update set monto = excluded.monto, fecha_corte = excluded.fecha_corte, activo = true, actualizado = now();
  return public.cp_cobro_lista();
end $$;

create or replace function public.cp_cobro_quitar(p_cliente bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cp_sudo where user_id = auth.uid()) then raise exception 'Solo un SUDO puede poner o quitar avisos de pago.'; end if;
  update public.cp_cobros set activo = false, actualizado = now() where cliente_id = p_cliente;
  return public.cp_cobro_lista();
end $$;

-- Lo que ve quien entra: solo los avisos de los clientes donde es administrador de alguna tienda.
create or replace function public.cp_aviso_pago() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('cliente', k.nombre, 'monto', c.monto, 'fecha_corte', c.fecha_corte,
    'dias', c.fecha_corte - (now() at time zone 'America/Mexico_City')::date) order by c.fecha_corte, k.nombre), '[]')
  from public.cp_cobros c join public.cp_clientes k on k.id = c.cliente_id
  where c.activo and not public.cp_es_dueno() and not exists (select 1 from public.cp_sudo where user_id = auth.uid())
    and (c.cliente_id in (select u.cliente_id from public.cp_ubicaciones u where u.id in (select public.cp_ub_admin()))
      or c.cliente_id in (select q.cliente_id from public.coc_cocinas q where q.id in (select public.coc_admin())))
$$;

revoke execute on function public.cp_cobro_lista(), public.cp_cobro_poner(bigint, numeric, date), public.cp_cobro_quitar(bigint), public.cp_aviso_pago() from public, anon;
grant execute on function public.cp_cobro_lista(), public.cp_cobro_poner(bigint, numeric, date), public.cp_cobro_quitar(bigint), public.cp_aviso_pago() to authenticated;

notify pgrst, 'reload schema';

-- Comprobación
select 'Aviso de pago listo' as resultado, (select count(*) from public.cp_cobros where activo) as avisos_activos;

-- ########## 2026-12-31_configuracion_de_barra.sql ##########
-- Configuración de cada barra, su bitácora y aviso a los SUDO cuando alguien crea una barra o una cocina.
-- Se ejecuta DESPUÉS de 2026-12-31_sudo.sql. No borra datos y se puede repetir. Si algún día se vuelve a ejecutar un archivo anterior,
-- hay que volver a ejecutar este.
--
--  * El tamaño del shot y la tolerancia de peso pasan a ser de cada barra. Todas empiezan con el valor general que había.
--  * El administrador de una barra cambia su nombre, su shot y su tolerancia, crea otra barra de su mismo cliente y ve su bitácora.
--    El operador no recibe nada de esto, ni por la API.
--  * El sistema se cobra por barra y por cocina: cada alta queda en cp_avisos y los SUDO la ven al entrar. Lo hace un disparador, así
--    que avisa sin importar desde dónde se creó.

do $$ begin
  if to_regprocedure('public.cp_sudo_principal()') is null then raise exception 'Falta 2026-12-31_sudo.sql (6_sudo.sql). Ejecútalo primero. No se cambió nada.'; end if;
end $$;

-- ---------- Shot y tolerancia por barra ----------
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cp_ubicaciones' and column_name = 'shot_ml') then
    alter table public.cp_ubicaciones add column shot_ml numeric not null default 44 check (shot_ml > 0 and shot_ml <= 500),
      add column peso_tolerancia numeric not null default 0.05 check (peso_tolerancia >= 0 and peso_tolerancia <= 0.5);
    update public.cp_ubicaciones u set shot_ml = c.shot_ml, peso_tolerancia = c.peso_tolerancia from public.cp_config c where c.id = 1;
  end if;
end $$;

-- ---------- Bitácora de cada barra ----------
create table if not exists public.cp_bitacora (
  id bigint generated always as identity primary key,
  cliente_id bigint references public.cp_clientes(id) on delete cascade,        -- cambios que valen para todas sus barras (recetas)
  ubicacion_id bigint references public.cp_ubicaciones(id) on delete cascade,
  accion text not null,
  detalle text not null default '',
  correo text,
  fecha timestamptz not null default now()
);
create index if not exists cp_bitacora_ubicacion on public.cp_bitacora (ubicacion_id, id);
create index if not exists cp_bitacora_cliente on public.cp_bitacora (cliente_id, id);
alter table public.cp_bitacora enable row level security;  -- sin políticas ni permisos: solo la usan las funciones
revoke all on public.cp_bitacora from anon, authenticated;

create or replace function public.cp_bitacora_peso() returns trigger language plpgsql security definer set search_path = '' as $$
declare b public.cp_botellas_peso; v_accion text; v_det text;
begin
  if tg_table_name = 'cp_pesajes' then
    select * into b from public.cp_botellas_peso where id = new.botella_id;
    v_accion := 'Pesaje'; v_det := new.peso_bruto_g || ' g en báscula, ' || new.shots_vendidos || ' shots vendidos: ' || lower(new.resultado) || case when new.resultado = 'Cuadra' then '' else ' de ' || abs(new.diferencia_g) || ' g' end;
  elsif tg_op = 'INSERT' then b := new; v_accion := 'Alta de botella'; v_det := new.peso_lleno_g || ' g llena';
  elsif tg_op = 'DELETE' then b := old; v_accion := 'Alta borrada';
  elsif new.estado is distinct from old.estado then b := new; v_accion := case when new.estado = 'Terminada' then 'Botella terminada' else 'Botella de regreso en barra' end;
  else return null; end if;
  insert into public.cp_bitacora (ubicacion_id, accion, detalle, correo) values (public.cp_ub(b.ubicacion_id), v_accion, coalesce(b.producto, b.sku) || ' #' || b.id || coalesce(', ' || v_det, ''), public.coc_correo());
  return null;
end $$;
drop trigger if exists cp_botellas_peso_anotar on public.cp_botellas_peso;
create trigger cp_botellas_peso_anotar after insert or update or delete on public.cp_botellas_peso for each row execute function public.cp_bitacora_peso();
drop trigger if exists cp_pesajes_anotar on public.cp_pesajes;
create trigger cp_pesajes_anotar after insert on public.cp_pesajes for each row execute function public.cp_bitacora_peso();

create or replace function public.cp_bitacora_barra() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_det text := concat_ws(', ',
    case when new.nombre is distinct from old.nombre then 'nombre: ' || old.nombre || ' → ' || new.nombre end,
    case when new.shot_ml is distinct from old.shot_ml then 'shot: ' || trim_scale(old.shot_ml) || ' → ' || trim_scale(new.shot_ml) || ' ml' end,
    case when new.peso_tolerancia is distinct from old.peso_tolerancia then 'tolerancia: ' || trim_scale(old.peso_tolerancia * 100) || ' → ' || trim_scale(new.peso_tolerancia * 100) || '%' end,
    case when new.activa is distinct from old.activa then case when new.activa then 'activada' else 'desactivada' end end);
begin
  if v_det <> '' then insert into public.cp_bitacora (ubicacion_id, accion, detalle, correo) values (new.id, 'Configuración', v_det, public.coc_correo()); end if;
  return null;
end $$;
drop trigger if exists cp_ubicaciones_anotar on public.cp_ubicaciones;
create trigger cp_ubicaciones_anotar after update on public.cp_ubicaciones for each row execute function public.cp_bitacora_barra();

-- ---------- Aviso a los SUDO: barra o cocina nueva ----------
create table if not exists public.cp_avisos (
  id bigint generated always as identity primary key,
  sistema text not null check (sistema in ('Barra', 'Cocina')),
  tienda text not null,      -- como se llamaba al crearla: el aviso no cambia si luego le cambian el nombre
  cliente text not null,
  correo text,               -- quién la creó
  creado timestamptz not null default now()
);
alter table public.cp_avisos enable row level security;  -- sin políticas ni permisos: solo la usan las funciones
revoke all on public.cp_avisos from anon, authenticated;
alter table public.cp_sudo add column if not exists avisos_hasta bigint not null default 0;  -- el último que ya vio cada SUDO

create or replace function public.cp_avisar_alta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cp_avisos (sistema, tienda, cliente, correo) values (case tg_table_name when 'coc_cocinas' then 'Cocina' else 'Barra' end, new.nombre,
    coalesce((select nombre from public.cp_clientes where id = new.cliente_id), ''), public.coc_correo());
  return null;
end $$;
drop trigger if exists cp_ubicaciones_avisar on public.cp_ubicaciones;
create trigger cp_ubicaciones_avisar after insert on public.cp_ubicaciones for each row execute function public.cp_avisar_alta();
drop trigger if exists coc_cocinas_avisar on public.coc_cocinas;
create trigger coc_cocinas_avisar after insert on public.coc_cocinas for each row execute function public.cp_avisar_alta();

-- Las altas que este SUDO no ha visto, sin las que hizo él ni las de antes de que fuera SUDO. A los demás les regresa una lista vacía.
create or replace function public.cp_avisos_altas() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'sistema', a.sistema, 'tienda', a.tienda, 'cliente', a.cliente, 'correo', a.correo, 'creado', a.creado,
    'nombre', (select p.nombre from public.cp_personas p where p.correo = a.correo)) order by a.id desc), '[]')
  from public.cp_avisos a join public.cp_sudo s on s.user_id = auth.uid() and a.id > s.avisos_hasta and a.creado > s.creado
  where a.correo is distinct from public.coc_correo()
$$;
create or replace function public.cp_avisos_vistos(p_hasta bigint) returns void language sql security definer set search_path = '' as $$
  update public.cp_sudo set avisos_hasta = greatest(avisos_hasta, least(p_hasta, (select coalesce(max(id), 0) from public.cp_avisos))) where user_id = auth.uid()
$$;

-- ---------- Lo que hace el administrador de una barra ----------
-- Su administrador, o Control de precios en cualquiera (cp_suc_exigir_admin solo deja pasar a la gente de la sucursal).
create or replace function public.cp_barra_exigir(p_ubicacion bigint) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_ubicacion is null or p_ubicacion not in (select public.cp_ub_admin()) then raise exception 'Esto solo lo puede hacer un administrador de la barra.'; end if;
end $$;
-- p = { nombre?, shot_ml?, peso_tolerancia? }: solo cambia lo que viene.
create or replace function public.cp_suc_config(p_ubicacion bigint, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v_nombre text := trim(p->>'nombre'); v_shot numeric := (p->>'shot_ml')::numeric; v_tol numeric := (p->>'peso_tolerancia')::numeric;
begin
  perform public.cp_barra_exigir(p_ubicacion);
  if p ? 'nombre' then
    if coalesce(v_nombre, '') = '' or length(v_nombre) > 80 then raise exception 'Escribe el nombre de la barra.'; end if;
    if exists (select 1 from public.cp_ubicaciones where id <> p_ubicacion and lower(trim(nombre)) = lower(v_nombre)) then raise exception 'Ese nombre ya está en uso. Agrégale el de tu negocio para distinguirla.'; end if;
  end if;
  if p ? 'shot_ml' and (v_shot is null or v_shot <= 0 or v_shot > 500) then raise exception 'El tamaño del shot debe estar entre 1 y 500 ml.'; end if;
  if p ? 'peso_tolerancia' and (v_tol is null or v_tol < 0 or v_tol > 0.5) then raise exception 'La tolerancia debe estar entre 0%% y 50%%.'; end if;
  update public.cp_ubicaciones set nombre = coalesce(v_nombre, nombre), shot_ml = coalesce(v_shot, shot_ml), peso_tolerancia = coalesce(v_tol, peso_tolerancia) where id = p_ubicacion;
end $$;
-- Otra barra del mismo cliente, con el shot y la tolerancia de esta. Quien la crea queda como su administrador. Regresa su id.
create or replace function public.cp_suc_nueva(p_ubicacion bigint, p_nombre text) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_nombre text := trim(p_nombre); v_id bigint;
begin
  perform public.cp_barra_exigir(p_ubicacion);
  if coalesce(v_nombre, '') = '' or length(v_nombre) > 80 then raise exception 'Escribe el nombre de la barra.'; end if;
  if exists (select 1 from public.cp_ubicaciones where lower(trim(nombre)) = lower(v_nombre)) then raise exception 'Ese nombre ya está en uso. Agrégale el de tu negocio para distinguirla.'; end if;
  insert into public.cp_ubicaciones (nombre, orden, cliente_id, shot_ml, peso_tolerancia)
    select v_nombre, (select coalesce(max(orden), 0) + 1 from public.cp_ubicaciones), u.cliente_id, u.shot_ml, u.peso_tolerancia from public.cp_ubicaciones u where u.id = p_ubicacion returning id into v_id;
  if not public.cp_es_dueno() then insert into public.cp_accesos (ubicacion_id, correo, rol, activo) values (v_id, public.coc_correo(), 'admin', true); end if;
  return v_id;
end $$;
create or replace function public.cp_suc_bitacora(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.cp_barra_exigir(p_ubicacion);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'fecha', b.fecha, 'accion', b.accion, 'detalle', b.detalle, 'correo', b.correo) order by b.id desc), '[]')
    from (select * from public.cp_bitacora where ubicacion_id = p_ubicacion or cliente_id = (select cliente_id from public.cp_ubicaciones where id = p_ubicacion) order by id desc limit 200) b);
end $$;

-- ---------- Las funciones de antes, ahora con el shot y la tolerancia de la barra ----------
-- Igual que en 2026-11-22_control_por_peso.sql.
create or replace function public.cp_botellas_peso_alta()
returns trigger language plpgsql set search_path to 'public' as $$
declare v_tol numeric; v_ref numeric; v_tolg numeric;
begin
  if tg_op = 'UPDATE' then
    -- Después del alta solo cambia el estado, la fecha de fin y la nota.
    if (new.sku, new.unidad_id, new.presentacion_ml, new.densidad, new.peso_lleno_g, new.shot_ml, new.sellada)
       is distinct from (old.sku, old.unidad_id, old.presentacion_ml, old.densidad, old.peso_lleno_g, old.shot_ml, old.sellada) then
      raise exception 'Los datos del alta de una botella no se cambian. Si se capturó mal y aún no tiene pesajes, bórrala y dala de alta otra vez.';
    end if;
    new.liquido_g := old.liquido_g; new.tara_g := old.tara_g; new.gramos_shot := old.gramos_shot; new.shots := old.shots;
    return new;
  end if;
  if new.sellada is not true then
    raise exception 'Solo se dan de alta botellas llenas, cerradas y con su sello. Una botella abierta no se acepta.';
  end if;
  new.liquido_g := round(new.presentacion_ml * new.densidad, 1);
  new.tara_g := round(new.peso_lleno_g - new.liquido_g, 1);
  new.gramos_shot := round(new.shot_ml * new.densidad, 2);
  new.shots := floor(new.presentacion_ml / new.shot_ml + 1e-9);
  if new.tara_g < 50 then
    raise exception 'La botella pesa casi lo mismo que su líquido (% g): no está llena o el peso está mal escrito.', new.liquido_g;
  end if;
  select peso_tolerancia into v_tol from cp_ubicaciones where id = new.ubicacion_id or (new.ubicacion_id is null and principal);
  select avg(tara_g) into v_ref from cp_botellas_peso where sku = new.sku;
  v_tolg := coalesce(v_tol, 0.05) * new.liquido_g;
  if v_ref is not null and abs(new.tara_g - v_ref) > v_tolg then
    raise exception 'El vidrio de esta botella saldría de % g y las otras del mismo producto pesan % g: puede estar abierta o incompleta. No se acepta.',
      new.tara_g, round(v_ref, 1);
  end if;
  return new;
end $$;
create or replace function public.cp_pesajes_calcular()
returns trigger language plpgsql set search_path to 'public' as $$
declare b cp_botellas_peso; v_tol numeric; v_base numeric;
begin
  select * into b from cp_botellas_peso where id = new.botella_id for update;
  if not found then raise exception 'La botella no existe'; end if;
  if b.estado <> 'En barra' then raise exception 'La botella ya está terminada'; end if;
  select peso_tolerancia into v_tol from cp_ubicaciones where id = b.ubicacion_id or (b.ubicacion_id is null and principal);
  v_tol := coalesce(v_tol, 0.05);
  select real_g into v_base from cp_pesajes where botella_id = b.id order by id desc limit 1;
  new.base_g := round(coalesce(v_base, b.liquido_g), 1);
  new.real_g := round(new.peso_bruto_g - b.tara_g, 1);
  new.tolerancia_g := round(v_tol * b.liquido_g, 1);
  if new.real_g < -new.tolerancia_g then
    raise exception 'La báscula marca menos (% g) que el vidrio solo (% g). Revisa que sea la botella correcta.', new.peso_bruto_g, b.tara_g;
  end if;
  if new.base_g - new.shots_vendidos * b.gramos_shot < -new.tolerancia_g then
    raise exception 'Wansoft registra más shots (%) de los que cabían en la botella. Revisa el corte.', new.shots_vendidos;
  end if;
  new.teorico_g := round(greatest(0, new.base_g - new.shots_vendidos * b.gramos_shot), 1);
  new.diferencia_g := round(new.real_g - new.teorico_g, 1);
  new.real_g := greatest(0, new.real_g);
  new.resultado := case when abs(new.diferencia_g) <= new.tolerancia_g then 'Cuadra'
                        when new.diferencia_g < 0 then 'Merma' else 'Sobrante' end;
  return new;
end $$;
-- Igual que en 2026-12-29_usuarios_tres_permisos.sql.
create or replace function public.cp_suc_alta(p_ubicacion bigint, p jsonb) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
declare v_p public.cp_productos; v_dens numeric; v_unidad bigint := (p->>'unidad_id')::bigint;
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  select * into v_p from public.cp_productos where sku = p->>'sku';
  if not found then raise exception 'Ese producto no está en el Catálogo. Dalo de alta primero.'; end if;
  select densidad into v_dens from public.cp_densidades where categoria = v_p.categoria;
  if v_dens is null or v_p.presentacion_ml is null then raise exception 'A ese producto le falta la presentación o la densidad de su categoría. Pide a quien lleva Control de precios que lo complete.'; end if;
  if v_unidad is not null and not exists (select 1 from public.cp_unidades u where u.id = v_unidad and u.sku = v_p.sku and public.cp_ub(u.ubicacion_id) = p_ubicacion) then raise exception 'Esa botella no está en esta sucursal.'; end if;
  return query insert into public.cp_botellas_peso (sku, producto, categoria, unidad_id, ubicacion_id, presentacion_ml, densidad, peso_lleno_g, shot_ml, sellada, fecha_alta, nota)
    values (v_p.sku, v_p.producto, v_p.categoria, v_unidad, p_ubicacion, v_p.presentacion_ml, v_dens, (p->>'peso_lleno_g')::numeric,
      (select u.shot_ml from public.cp_ubicaciones u where u.id = p_ubicacion), coalesce((p->>'sellada')::boolean, false), public.cp_hoy(), nullif(trim(p->>'nota'), '')) returning *;
end $$;
-- Igual que en 2026-12-31_clientes.sql. "configura" le dice a la página que ya puede mostrar Configuración.
create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cliente bigint := (select u.cliente_id from public.cp_ubicaciones u where u.id = p_ubicacion);
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then
    -- Operador: solo las botellas que se pesan aquí, sin nada que diga cuánto hay o cuánto debería quedar.
    return jsonb_build_object('rol', 'operador',
    'config', (select jsonb_build_object('shot_ml', u.shot_ml, 'peso_tolerancia', u.peso_tolerancia) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p where p.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c where c.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where u.id in (select b.unidad_id from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'sku', b.sku, 'producto', b.producto, 'estado', b.estado, 'unidad_id', b.unidad_id, 'fecha_alta', b.fecha_alta) order by b.producto, b.id)
      from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
  end if;
  return jsonb_build_object('rol', 'admin', 'configura', true, 'cliente_id', v_cliente,
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'config', (select jsonb_build_object('shot_ml', u.shot_ml, 'peso_tolerancia', u.peso_tolerancia) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'wansoft_items', coalesce((select jsonb_agg(jsonb_build_object('clave', w.clave, 'nombre', w.nombre, 'grupo', w.grupo, 'contar', w.contar) order by w.clave) from public.cp_wansoft_items w where w.cliente_id = v_cliente), '[]'),
    'wansoft_recetas', coalesce((select jsonb_agg(jsonb_build_object('clave', r.clave, 'sku', r.sku, 'ml', r.ml)) from public.cp_wansoft_recetas r where r.cliente_id = v_cliente), '[]'),
    -- Botellas con etiqueta: las que están aquí (para darlas de alta) y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where (u.estado = 'en_almacen' and public.cp_ub(u.ubicacion_id) = p_ubicacion)
        or u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(to_jsonb(b) - 'usuario' order by b.id) from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'pesajes', coalesce((select jsonb_agg(to_jsonb(x) - 'usuario' order by x.id) from public.cp_pesajes x join public.cp_botellas_peso b on b.id = x.botella_id where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
end $$;
-- Igual que en 2026-12-31_clientes.sql; además lo anota en la bitácora de las barras del cliente.
create or replace function public.cp_wansoft_guardar(p_items jsonb, p_cliente bigint default null)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare x jsonb; n integer := 0; v_mios bigint[]; v_c bigint := p_cliente;
begin
  select coalesce(array_agg(distinct u.cliente_id), '{}') into v_mios from cp_ubicaciones u where u.id in (select public.cp_ub_admin());
  if cardinality(v_mios) = 0 then raise exception 'Sin permiso'; end if;
  if v_c is null then
    if cardinality(v_mios) > 1 then raise exception 'La página se actualizó. Recárgala e inténtalo otra vez.'; end if;
    v_c := v_mios[1];
  end if;
  if v_c <> all(v_mios) then raise exception 'Sin permiso para este cliente.'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    insert into cp_wansoft_items (cliente_id, clave, nombre, grupo, contar)
    values (v_c, x->>'clave', x->>'nombre', x->>'grupo', (x->>'contar')::boolean)
    on conflict (cliente_id, clave) do update set nombre = excluded.nombre, grupo = excluded.grupo, contar = excluded.contar, actualizado = now(), usuario = auth.uid();
    if jsonb_typeof(x->'receta') = 'array' then
      delete from cp_wansoft_recetas where cliente_id = v_c and clave = x->>'clave';
      insert into cp_wansoft_recetas (cliente_id, clave, sku, ml)
      select v_c, x->>'clave', r->>'sku', (r->>'ml')::numeric from jsonb_array_elements(x->'receta') r;
    end if;
    n := n + 1;
  end loop;
  if n > 0 then
    insert into cp_bitacora (cliente_id, accion, detalle, correo) select v_c, 'Items y recetas de Wansoft',
      (select string_agg(y->>'nombre', ', ') from (select y from jsonb_array_elements(p_items) with ordinality t(y, i) order by i limit 5) z) || case when n > 5 then ' y ' || n - 5 || ' más' else '' end, public.coc_correo();
  end if;
  return n;
end $$;

-- ---------- Permisos ----------
revoke execute on function public.cp_bitacora_peso(), public.cp_bitacora_barra(), public.cp_avisar_alta(), public.cp_barra_exigir(bigint) from public, anon, authenticated;
revoke execute on function public.cp_avisos_altas(), public.cp_avisos_vistos(bigint), public.cp_suc_config(bigint, jsonb), public.cp_suc_nueva(bigint, text), public.cp_suc_bitacora(bigint) from public, anon;
grant execute on function public.cp_avisos_altas(), public.cp_avisos_vistos(bigint), public.cp_suc_config(bigint, jsonb), public.cp_suc_nueva(bigint, text), public.cp_suc_bitacora(bigint) to authenticated;

notify pgrst, 'reload schema';

-- Comprobación: cada barra con su shot y su tolerancia
select nombre as barra, shot_ml, peso_tolerancia * 100 as tolerancia_pct from public.cp_ubicaciones order by orden, nombre;

-- ########## 2026-12-31_altas_solo_control_de_precios.sql ##########
-- Los administradores ya no crean barras ni cocinas: solo quien tiene Control de precios (los SUDO lo tienen), en la pantalla Clientes.
-- Se ejecuta DESPUÉS de 2026-12-31_configuracion_de_barra.sql. No borra datos y se puede repetir.
--
-- Lo cuida un disparador en las dos tablas, no cada función: vale igual desde la pantalla, por la API o si se repite un archivo anterior.
-- Las barras y cocinas que ya existen, y sus administradores, no cambian.

create or replace function public.cp_exigir_alta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Sin sesión es el SQL Editor de Supabase o el instalador.
  if auth.uid() is not null and not public.cp_es_dueno() then raise exception 'Los administradores no pueden crear barras ni cocinas. Pídela a soporte.'; end if;
  return new;
end $$;
drop trigger if exists cp_ubicaciones_alta on public.cp_ubicaciones;
create trigger cp_ubicaciones_alta before insert on public.cp_ubicaciones for each row execute function public.cp_exigir_alta();
drop trigger if exists coc_cocinas_alta on public.coc_cocinas;
create trigger coc_cocinas_alta before insert on public.coc_cocinas for each row execute function public.cp_exigir_alta();
revoke execute on function public.cp_exigir_alta() from public, anon, authenticated;

-- Comprobación: deben salir dos renglones
select tgrelid::regclass as tabla, 'Solo Control de precios y SUDO' as quien_puede_crear from pg_trigger where tgname in ('cp_ubicaciones_alta', 'coc_cocinas_alta') order by 1;

-- ########## 2027-01-02_guia_de_productos.sql ##########
-- Guía de productos con revisión de los SUDO (pedido de Soren, 2027-01-02).
-- Se ejecuta DESPUÉS de 2026-12-31_altas_solo_control_de_precios.sql. No borra datos y se puede repetir.
--
-- El catálogo es una guía general para todos los clientes. Un producto nuevo lo usa de inmediato el cliente que lo dio de alta, pero
-- los demás no lo ven hasta que un SUDO lo agrega a la guía. Lo que da de alta un SUDO entra directo. Lo que ya existe se queda en la guía.
-- Control de precios sigue viendo todo el catálogo, porque lleva precios y compras.

-- Sin llave a cp_productos, igual que cp_botellas_peso: restaurar un Excel borra y vuelve a crear el catálogo, y esto no se debe perder.
create table if not exists public.cp_guia_productos (
  sku text primary key,
  estado text not null check (estado in ('general', 'pendiente', 'privado')),  -- privado: un SUDO decidió dejarlo solo a su cliente
  cliente_id bigint references public.cp_clientes(id) on delete set null,      -- quién lo usa mientras tanto; null = lo dio de alta Control de precios
  codigo text,  -- código de barras mientras no está en la guía: así no le estorba a otro cliente que tenga la misma botella
  correo text,
  creado timestamptz not null default now(),
  revisado timestamptz,
  reviso text
);
alter table public.cp_guia_productos enable row level security;
revoke all on public.cp_guia_productos from anon, authenticated;
grant select on public.cp_guia_productos to authenticated;  -- se cambia solo con las funciones de abajo
drop policy if exists cp_guia_productos_dueno on public.cp_guia_productos;
create policy cp_guia_productos_dueno on public.cp_guia_productos for select to authenticated using (public.cp_es_dueno());
insert into public.cp_guia_productos (sku, estado) select p.sku, 'general' from public.cp_productos p on conflict do nothing;

create or replace function public.cp_soy_sudo() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cp_sudo where user_id = auth.uid())
$$;

-- ---------- Qué ve cada cliente ----------
-- La guía, lo suyo y lo que ya se pesa en sus barras.
create or replace function public.cp_productos_de(p_cliente bigint) returns setof text language sql stable security definer set search_path = '' as $$
  select p.sku from public.cp_productos p left join public.cp_guia_productos g on g.sku = p.sku
  where coalesce(g.estado, 'general') = 'general' or g.cliente_id = p_cliente
    or p.sku in (select b.sku from public.cp_botellas_peso b join public.cp_ubicaciones u on u.id = public.cp_ub(b.ubicacion_id) where u.cliente_id = p_cliente)
$$;
create or replace function public.cp_codigos_de(p_cliente bigint) returns table (id bigint, sku text, codigo text, tipo text, unidades numeric) language sql stable security definer set search_path = '' as $$
  select null::bigint, g.sku, g.codigo, 'botella', 1::numeric from public.cp_guia_productos g where g.cliente_id = p_cliente and g.codigo is not null
  union all
  select c.id, c.sku, c.codigo, c.tipo, c.unidades from public.cp_codigos c where c.sku in (select public.cp_productos_de(p_cliente))
$$;

-- ---------- Altas, cambios de clave y borrados ----------
create or replace function public.cp_guia_alta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Si ya tiene renglón (lo puso cp_suc_producto, o se está restaurando un Excel), se respeta. Sin sesión es el SQL Editor.
  insert into public.cp_guia_productos (sku, estado, correo)
  values (new.sku, case when auth.uid() is null or public.cp_soy_sudo() then 'general' else 'pendiente' end, public.coc_correo()) on conflict do nothing;
  return null;
end $$;
drop trigger if exists cp_productos_guia on public.cp_productos;
create trigger cp_productos_guia after insert on public.cp_productos for each row execute function public.cp_guia_alta();

-- Las botellas en barra y las recetas guardan la clave: si cambiara, los shots vendidos ya no se descontarían de las botellas nuevas.
create or replace function public.cp_guia_clave() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.cp_botellas_peso where sku = old.sku) or exists (select 1 from public.cp_wansoft_recetas where sku = old.sku) then
    raise exception 'La clave % ya se usa en botellas de barra o en recetas: no se puede cambiar. Lo demás del producto sí.', old.sku;
  end if;
  update public.cp_guia_productos set sku = new.sku where sku = old.sku;
  return null;
end $$;
drop trigger if exists cp_productos_clave on public.cp_productos;
create trigger cp_productos_clave after update of sku on public.cp_productos for each row when (old.sku is distinct from new.sku) execute function public.cp_guia_clave();

-- Se revisa al terminar la operación: al restaurar un Excel el producto se borra y vuelve, y conserva su lugar.
create or replace function public.cp_guia_baja() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.cp_guia_productos g where g.sku = old.sku and not exists (select 1 from public.cp_productos p where p.sku = old.sku);
  return null;
end $$;
drop trigger if exists cp_productos_guia_baja on public.cp_productos;
create constraint trigger cp_productos_guia_baja after delete on public.cp_productos deferrable initially deferred for each row execute function public.cp_guia_baja();

-- ---------- Revisión: solo SUDO ----------
create or replace function public.cp_guia_revisar(p_sku text, p_agregar boolean, p_nombre text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_g public.cp_guia_productos; v_p public.cp_productos; v_nombre text := nullif(trim(p_nombre), ''); v_otro text;
begin
  if not public.cp_soy_sudo() then raise exception 'Solo un SUDO puede revisar los productos nuevos.'; end if;
  if p_agregar is null then raise exception 'Falta decir si se agrega a la guía.'; end if;
  perform pg_advisory_xact_lock(hashtext('cp_suc_producto'));
  select * into v_p from public.cp_productos where sku = p_sku;
  select * into v_g from public.cp_guia_productos where sku = p_sku for update;
  if v_p.sku is null or v_g.sku is null then raise exception 'Ese producto ya no está en el Catálogo.'; end if;
  if v_g.estado = 'general' then raise exception 'Ese producto ya está en la guía.'; end if;
  if v_nombre is not null and length(v_nombre) not between 3 and 120 then raise exception 'Escribe el nombre del producto.'; end if;
  v_nombre := coalesce(v_nombre, v_p.producto);
  if p_agregar then
    select p.sku into v_otro from public.cp_productos p left join public.cp_guia_productos g on g.sku = p.sku
      where p.sku <> p_sku and coalesce(g.estado, 'general') = 'general' and lower(trim(p.producto)) = lower(v_nombre) and p.presentacion_ml is not distinct from v_p.presentacion_ml limit 1;
    if v_otro is not null then raise exception 'Ese producto ya está en la guía con la clave %. Deja este fuera de la guía.', v_otro; end if;
    if v_g.codigo is not null then
      select p.producto into v_otro from public.cp_codigos c join public.cp_productos p on p.sku = c.sku where c.codigo = v_g.codigo and c.sku <> p_sku;
      if v_otro is not null then raise exception 'Su código de barras ya es de "%". Deja este fuera de la guía.', v_otro; end if;
      insert into public.cp_codigos (sku, codigo, tipo, unidades) values (p_sku, v_g.codigo, 'botella', 1) on conflict (codigo) do nothing;
    end if;
  end if;
  if v_nombre is distinct from v_p.producto then update public.cp_productos set producto = v_nombre where sku = p_sku; end if;
  update public.cp_guia_productos set estado = case when p_agregar then 'general' else 'privado' end, codigo = case when p_agregar then null else codigo end,
    revisado = now(), reviso = public.coc_correo() where sku = p_sku;
end $$;

-- ---------- Sucursal ----------
-- Producto que falta: lo usa su cliente desde ya. Solo se compara con lo que ese cliente puede ver.
create or replace function public.cp_suc_producto(p_ubicacion bigint, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_nombre text := trim(p->>'producto'); v_ml numeric := (p->>'presentacion_ml')::numeric; v_cod text := nullif(regexp_replace(coalesce(p->>'codigo', ''), '[\s-]', '', 'g'), ''); v_sku text;
  v_cliente bigint := (select u.cliente_id from public.cp_ubicaciones u where u.id = p_ubicacion); v_general boolean := public.cp_soy_sudo();
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  if v_nombre is null or length(v_nombre) < 3 or length(v_nombre) > 120 then raise exception 'Escribe el nombre del producto.'; end if;
  if v_ml is null or v_ml <= 0 or v_ml > 20000 then raise exception 'Escribe la presentación en ml.'; end if;
  if not exists (select 1 from public.cp_densidades where categoria = p->>'categoria') then raise exception 'Elige una categoría de la lista.'; end if;
  perform pg_advisory_xact_lock(hashtext('cp_suc_producto'));  -- dos altas a la vez no toman la misma clave
  if exists (select 1 from public.cp_productos where lower(trim(producto)) = lower(v_nombre) and presentacion_ml = v_ml and sku in (select public.cp_productos_de(v_cliente))) then raise exception 'Ese producto ya está en el Catálogo. Elígelo en la lista.'; end if;
  if v_cod is not null and exists (select 1 from public.cp_codigos_de(v_cliente) c where c.codigo = v_cod) then raise exception 'Ese código de barras ya es de otro producto.'; end if;
  v_sku := 'PESO-' || lpad((select coalesce(max(substring(sku from '(?i)^PESO-(\d{1,9})$')::bigint), 0) + 1 from public.cp_productos)::text, 4, '0');
  insert into public.cp_guia_productos (sku, estado, cliente_id, codigo, correo)
  values (v_sku, case when v_general then 'general' else 'pendiente' end, v_cliente, case when v_general then null else v_cod end, public.coc_correo());
  insert into public.cp_productos (sku, producto, categoria, presentacion_ml, notas)
  values (v_sku, v_nombre, p->>'categoria', v_ml, 'Alta desde Control por peso (' || public.cp_hoy() || ', ' || public.coc_correo() || '). Completar precio y datos en Catálogo.');
  if v_general and v_cod is not null then insert into public.cp_codigos (sku, codigo, tipo, unidades) values (v_sku, v_cod, 'botella', 1); end if;
  return jsonb_build_object('sku', v_sku, 'producto', v_nombre, 'categoria', p->>'categoria', 'presentacion_ml', v_ml);
end $$;
-- Igual que en 2026-12-31_configuracion_de_barra.sql; el producto debe ser uno que este cliente puede ver.
create or replace function public.cp_suc_alta(p_ubicacion bigint, p jsonb) returns setof public.cp_botellas_peso language plpgsql security definer set search_path = '' as $$
declare v_p public.cp_productos; v_dens numeric; v_unidad bigint := (p->>'unidad_id')::bigint;
begin
  perform public.cp_suc_exigir_admin(p_ubicacion);
  select * into v_p from public.cp_productos where sku = p->>'sku' and sku in (select public.cp_productos_de((select u.cliente_id from public.cp_ubicaciones u where u.id = p_ubicacion)));
  if not found then raise exception 'Ese producto no está en el Catálogo. Dalo de alta primero.'; end if;
  select densidad into v_dens from public.cp_densidades where categoria = v_p.categoria;
  if v_dens is null or v_p.presentacion_ml is null then raise exception 'A ese producto le falta la presentación o la densidad de su categoría. Pide a quien lleva Control de precios que lo complete.'; end if;
  if v_unidad is not null and not exists (select 1 from public.cp_unidades u where u.id = v_unidad and u.sku = v_p.sku and public.cp_ub(u.ubicacion_id) = p_ubicacion) then raise exception 'Esa botella no está en esta sucursal.'; end if;
  return query insert into public.cp_botellas_peso (sku, producto, categoria, unidad_id, ubicacion_id, presentacion_ml, densidad, peso_lleno_g, shot_ml, sellada, fecha_alta, nota)
    values (v_p.sku, v_p.producto, v_p.categoria, v_unidad, p_ubicacion, v_p.presentacion_ml, v_dens, (p->>'peso_lleno_g')::numeric,
      (select u.shot_ml from public.cp_ubicaciones u where u.id = p_ubicacion), coalesce((p->>'sellada')::boolean, false), public.cp_hoy(), nullif(trim(p->>'nota'), '')) returning *;
end $$;
-- Igual que en 2026-12-31_configuracion_de_barra.sql; los productos y códigos son solo los que este cliente puede ver.
create or replace function public.cp_suc_cargar(p_ubicacion bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_cliente bigint := (select u.cliente_id from public.cp_ubicaciones u where u.id = p_ubicacion);
begin
  perform public.cp_suc_exigir(p_ubicacion);
  if p_ubicacion not in (select public.cp_ub_admin()) then
    -- Operador: solo las botellas que se pesan aquí, sin nada que diga cuánto hay o cuánto debería quedar.
    return jsonb_build_object('rol', 'operador',
    'config', (select jsonb_build_object('shot_ml', u.shot_ml, 'peso_tolerancia', u.peso_tolerancia) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p where p.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos_de(v_cliente) c where c.sku in (select b.sku from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where u.id in (select b.unidad_id from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'sku', b.sku, 'producto', b.producto, 'estado', b.estado, 'unidad_id', b.unidad_id, 'fecha_alta', b.fecha_alta) order by b.producto, b.id)
      from public.cp_botellas_peso b where b.estado = 'En barra' and public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
  end if;
  return jsonb_build_object('rol', 'admin', 'configura', true, 'cliente_id', v_cliente,
    'capturas', coalesce((select jsonb_agg(jsonb_build_object('tipo', c.tipo, 'clave', c.clave, 'valor', c.valor, 'correo', c.correo, 'actualizado', c.actualizado)) from public.cp_capturas c where c.ubicacion_id = p_ubicacion and c.tipo = 'peso'), '[]'),
    'config', (select jsonb_build_object('shot_ml', u.shot_ml, 'peso_tolerancia', u.peso_tolerancia) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'ubicaciones', (select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'principal', u.principal, 'activa', true)) from public.cp_ubicaciones u where u.id = p_ubicacion),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('sku', p.sku, 'producto', p.producto, 'categoria', p.categoria, 'marca', p.marca, 'presentacion_ml', p.presentacion_ml) order by p.orden, p.sku) from public.cp_productos p where p.sku in (select public.cp_productos_de(v_cliente))), '[]'),
    'codigos', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'sku', c.sku, 'codigo', c.codigo, 'tipo', c.tipo, 'unidades', c.unidades)) from public.cp_codigos_de(v_cliente) c), '[]'),
    'densidades', coalesce((select jsonb_agg(jsonb_build_object('categoria', d.categoria, 'densidad', d.densidad)) from public.cp_densidades d), '[]'),
    'wansoft_items', coalesce((select jsonb_agg(jsonb_build_object('clave', w.clave, 'nombre', w.nombre, 'grupo', w.grupo, 'contar', w.contar) order by w.clave) from public.cp_wansoft_items w where w.cliente_id = v_cliente), '[]'),
    'wansoft_recetas', coalesce((select jsonb_agg(jsonb_build_object('clave', r.clave, 'sku', r.sku, 'ml', r.ml)) from public.cp_wansoft_recetas r where r.cliente_id = v_cliente), '[]'),
    -- Botellas con etiqueta: las que están aquí (para darlas de alta) y las que se pesan en esta barra
    'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'serie', u.serie, 'sku', u.sku, 'estado', u.estado)) from public.cp_unidades u
      where (u.estado = 'en_almacen' and public.cp_ub(u.ubicacion_id) = p_ubicacion)
        or u.id in (select b.unidad_id from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion)), '[]'),
    'botellas_peso', coalesce((select jsonb_agg(to_jsonb(b) - 'usuario' order by b.id) from public.cp_botellas_peso b where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'),
    'pesajes', coalesce((select jsonb_agg(to_jsonb(x) - 'usuario' order by x.id) from public.cp_pesajes x join public.cp_botellas_peso b on b.id = x.botella_id where public.cp_ub(b.ubicacion_id) = p_ubicacion), '[]'));
end $$;

-- ---------- Permisos ----------
revoke execute on function public.cp_guia_alta(), public.cp_guia_clave(), public.cp_guia_baja(), public.cp_productos_de(bigint), public.cp_codigos_de(bigint) from public, anon, authenticated;
revoke execute on function public.cp_soy_sudo(), public.cp_guia_revisar(text, boolean, text) from public, anon;
grant execute on function public.cp_soy_sudo(), public.cp_guia_revisar(text, boolean, text) to authenticated;

notify pgrst, 'reload schema';

-- Comprobación: todo lo que ya existía debe salir como "general"
select estado, count(*) as productos from public.cp_guia_productos group by estado order by estado;

-- ########## 2027-01-02_pesar_solo_peso.sql ##########
-- Pesar botella solo guarda el peso (pedido de Soren, 2027-01-02): ni shots vendidos ni folio. Los shots salen del reporte de Wansoft.
-- Se ejecuta DESPUÉS de 2026-12-29_usuarios_tres_permisos.sql. No borra datos y se puede repetir.
--
-- Igual que en 2026-12-29_usuarios_tres_permisos.sql, y ahora también la usa Control de precios en cualquier barra. Antes solo la
-- gente de la barra podía dejar un peso por comparar.
create or replace function public.cp_suc_capturar(p_ubicacion bigint, p_tipo text, p_clave text, p_valor numeric) returns void language plpgsql security definer set search_path = '' as $$
declare b public.cp_botellas_peso;
begin
  if not public.cp_es_dueno() then perform public.cp_suc_exigir(p_ubicacion); end if;
  if p_tipo = 'peso' then
    select * into b from public.cp_botellas_peso x where x.id::text = p_clave and x.estado = 'En barra' and public.cp_ub(x.ubicacion_id) = p_ubicacion;
    if not found then raise exception 'Esa botella ya no está en barra en esta sucursal.'; end if;
    if p_valor < b.tara_g * 0.9 or p_valor > b.peso_lleno_g * 1.1 then raise exception 'Ese peso no puede ser de esta botella. Revisa la báscula y que sea la botella correcta.'; end if;
  else raise exception 'Captura inválida.'; end if;
  if p_valor is null then delete from public.cp_capturas where ubicacion_id = p_ubicacion and tipo = p_tipo and clave = p_clave;
  else insert into public.cp_capturas (ubicacion_id, tipo, clave, valor, correo) values (p_ubicacion, p_tipo, p_clave, p_valor, public.coc_correo())
    on conflict (ubicacion_id, tipo, clave) do update set valor = excluded.valor, correo = excluded.correo, actualizado = now();
  end if;
end $$;
revoke execute on function public.cp_suc_capturar(bigint, text, text, numeric) from public, anon;
grant execute on function public.cp_suc_capturar(bigint, text, text, numeric) to authenticated;
notify pgrst, 'reload schema';

-- Comprobación
select 'Pesar botella, listo' as resultado;

-- ########## cierre ##########
-- Los proyectos nuevos de Supabase ya no dan permisos solos (30/10/2026) y los anteriores daban de más. Aquí se dejan igual en los dos casos:
-- nadie sin sesión toca nada, y con sesión decide la seguridad por fila.
do $$
declare t text; f regprocedure;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (c.relname like 'cp\_%' or c.relname like 'coc\_%') loop
    execute format('revoke all on public.%I from public, anon', t);
  end loop;
  foreach t in array array['cp_config','cp_ieps_tramos','cp_categorias','cp_palabras_categoria','cp_densidades','cp_productos','cp_cargas','cp_historial','cp_compras','cp_ventas','cp_lista_precios',
    'cp_cotizaciones','cp_cotizacion_items','cp_codigos','cp_ajustes','cp_unidades','cp_ubicaciones','cp_traspasos','cp_traspaso_items','cp_traspaso_unidades','cp_botellas_peso'] loop
    execute format('revoke all on public.%I from authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  revoke all on public.cp_unidad_movs, public.cp_pesajes, public.cp_duenos from authenticated;
  grant select, insert on public.cp_unidad_movs, public.cp_pesajes to authenticated;  -- solo se agrega
  grant select on public.cp_duenos to authenticated;
  -- Funciones que quedaban abiertas a cualquiera
  revoke execute on function public.cp_es_dueno(), public.cp_cargar_dia(jsonb), public.cp_siguiente_folio(), public.cp_ean13_interno(bigint), public.cp_codigo_unico(bigint) from public, anon;
  grant execute on function public.cp_es_dueno(), public.cp_cargar_dia(jsonb), public.cp_siguiente_folio(), public.cp_ean13_interno(bigint), public.cp_codigo_unico(bigint) to authenticated;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype and (p.proname like 'cp\_%' or p.proname like 'coc\_%') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'cp\_%' or p.proname like 'coc\_%') loop
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;

-- La cocina de ejemplo no hace falta: las tiendas se dan de alta en Barra > Clientes.
delete from public.coc_cocinas where true;

-- Revisión final: si algo no quedó bien, se cancela todo.
do $$
declare v text;
begin
  select string_agg(c.relname, ', ') into v from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (c.relname like 'cp\_%' or c.relname like 'coc\_%') and not c.relrowsecurity;
  if v is not null then raise exception 'Quedaron tablas sin seguridad por fila: %. No se cambió nada.', v; end if;
  select string_agg(p.proname, ', ') into v from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'cp\_%' or p.proname like 'coc\_%') and has_function_privilege('anon', p.oid, 'execute');
  if v is not null then raise exception 'Quedaron funciones abiertas sin sesión: %. No se cambió nada.', v; end if;
  if (select count(*) from public.cp_sudo where principal) <> 1 then raise exception 'No quedó un SUDO principal. No se cambió nada.'; end if;
end $$;

commit;

select 'Instalado' as resultado, (select u.email from public.cp_sudo s join auth.users u on u.id = s.user_id where s.principal) as sudo_principal,
  (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and (c.relname like 'cp\_%' or c.relname like 'coc\_%')) as tablas,
  (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'cp\_%' or p.proname like 'coc\_%')) as funciones;
