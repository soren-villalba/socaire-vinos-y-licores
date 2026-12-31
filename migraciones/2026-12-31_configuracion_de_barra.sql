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
