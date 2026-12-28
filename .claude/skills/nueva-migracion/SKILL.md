---
name: nueva-migracion
description: Crea y aplica una migración SQL a la base Supabase de la app (tablas cp_). Úsalo cuando haya que agregar/cambiar tablas, funciones o políticas.
---

1. Crea `migraciones/AAAA-MM-DD_<descripcion>.sql` (fecha de hoy, minúsculas, guiones bajos). Solo cambios **aditivos** y con prefijo `cp_`; nunca tocar tablas sin ese prefijo (son de la app de pedidos). Usa `if not exists` / `create or replace` para que sea re-ejecutable.
2. Tablas nuevas: activa RLS y limita a dueños (`cp_duenos`), igual que las existentes, y otorga `grant select, insert, update, delete on … to authenticated` (Supabase ya no lo da solo desde el 30/10/2026; sin él la app no ve la tabla). Termina con `notify pgrst, 'reload schema';`. Bitácoras tipo `cp_unidad_movs` son append-only.
3. Antes de aplicar, haz punto de retorno (skill `punto-de-retorno`) y muestra el SQL al usuario para su visto bueno: es la base real.
4. Prueba funciones en una transacción con ROLLBACK. `setval` no se revierte: regresa `cp_unidades_seq` y `cp_ventas_id_seq` a mano.
5. Aplica con el conector de Supabase (proyecto propio de Socaire, ref `pggmxujnqazylkmankar`; nunca en socaire-pedidos) o pide al usuario pegarlo en el SQL Editor, y anota la migración en CLAUDE.md/IDEAS.md si cambia el modelo.
