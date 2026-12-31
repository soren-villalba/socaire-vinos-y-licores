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
