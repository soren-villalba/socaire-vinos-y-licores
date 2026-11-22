---
name: punto-de-retorno
description: Guarda un punto de retorno del proyecto (commit + tag con fecha) y lo sube a GitHub. Úsalo antes de un cambio grande, al terminar una fase o cuando el usuario diga "respalda", "guarda esta versión" o "punto de retorno".
---

Reemplaza las copias manuales de `_respaldos/`.

1. `git status --short` para ver qué cambió. Si hay archivos sospechosos (llaves secretas, .env, .xlsx de datos reales), detente y avisa.
2. Pregunta el nombre corto si el usuario no lo dio (ej. `pre-multitenant`, `estable`).
3. `git add -A` y `git commit -m "<resumen en español>"` (si no hay cambios, omite el commit).
4. `git tag -a <AAAA-MM-DD>_<nombre> -m "<descripción>"` (usa la fecha de hoy).
5. `git push` y `git push --tags` solo si hay remoto configurado; di en una línea qué se subió.
6. Para volver atrás sin perder lo actual: `git switch -c rescate` y luego `git checkout <tag> -- control-precios`; explícalo al usuario antes de ejecutar nada destructivo. Nunca uses `reset --hard` ni `push --force` sin que el usuario lo pida.
