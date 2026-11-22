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
