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
