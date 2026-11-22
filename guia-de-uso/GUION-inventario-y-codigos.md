# Guion de uso: inventario con pistola y código único por botella

Grupo 10 Roduc · Control de precios · versión 10/11/2026

---

## Los dos códigos

| | **Código de fábrica** | **Etiqueta Socaire (código único)** |
|---|---|---|
| Cómo es | El que trae la botella o la caja del proveedor. 13 números (EAN) | La que imprimes tú. 16 números: `0001 01 000000005 3` |
| Qué identifica | **El producto** ("Tequila Don Julio 70"). Todas las botellas iguales tienen el mismo | **Esa botella en concreto**. No hay dos iguales |
| Qué sabe la app al leerlo | Qué producto es, su precio y existencia | Además: cuándo llegó, a quién se vendió, cuándo, en cuánto, y todo su historial |
| Cuándo existe | Siempre | Desde que la etiquetas (normalmente al venderla) |

### Regla de oro

> **Si la botella ya tiene etiqueta Socaire, escanea SIEMPRE la etiqueta. El código de fábrica solo para botellas sin etiqueta y para cajas.**

Si escaneas el código de fábrica de una botella que ya tiene etiqueta, la app no sabe cuál botella es: la cuenta como "una sin etiqueta"
(en Surtir le crearía una segunda etiqueta, y en Conteo la contarías dos veces si también lees la etiqueta).
**En Surtir la app te cuida:** si lees un código de fábrica de un producto que tiene botellas etiquetadas en almacén, sale un aviso rojo
*"¿Esta botella tiene etiqueta Socaire?"* con dos botones: **Sí tiene etiqueta: quitar esta lectura** (y luego escaneas la etiqueta) o
**No tiene etiqueta, seguir** (no vuelve a preguntar por ese producto en esa salida).

**Consejo práctico:** pega la etiqueta Socaire **encima del código de fábrica**. Así la pistola solo puede leer la tuya y el error es imposible.
(Hazlo solo si tu cliente no necesita el código de fábrica para su propio sistema.)

---

## 0. Preparación (una sola vez)

1. **Configuración → Código único por botella**: cuenta `0001` (Socaire) y sitio `01` (CEDIS). Ya están puestos; no los cambies sin motivo.
2. **Ligar los códigos de fábrica** a cada producto (Inventario → **Códigos**, o la primera vez que escanees uno desconocido → **Ligarlo**):
   - El código de la **botella** → tipo *botella*.
   - El código de la **caja** → tipo *caja* y cuántas botellas trae (ej. 12). Así, un escaneo de la caja cuenta 12.
3. **Inventario → Etiquetas**: elige el tamaño de tu rollo (se recuerda en esa computadora).

---

## 1. Pedido al proveedor

**Decisiones del día → Generar pedido.** El pedido queda en Compras como *Por surtir*. Aquí no se escanea nada.

## 2. Llega la mercancía → Inventario → **Recibir**

| Escanea | Código de **fábrica** (botella) o de la **caja** |
|---|---|

1. Elige el pedido (folio `PED-…`).
2. Escanea cada botella o caja que llegó. La tabla compara **pedido contra escaneado**: ✓ completo, ámbar falta, rojo sobra o no viene en el pedido.
3. **Recibir.** Lo recibido entra a existencia; lo que faltó sigue *Por surtir*; lo que sobró no se suma (regístralo como compra aparte).

**Botellas caras (opcional):** marca la casilla *"Crear ya un código único por cada botella recibida"*. Al recibir, la app te lleva a **Etiquetas**:
imprime y **pega las etiquetas antes de acomodar** las botellas. Desde ese momento esas botellas se manejan con su etiqueta (regla de oro).

> Normalmente **no** etiquetas al recibir: la etiqueta se crea al vender.

## 3. En el almacén

### Consultar una botella → Inventario → **Escanear**

| Escanea | El que tenga: etiqueta si la tiene, si no el de fábrica |
|---|---|

- Con código de fábrica: ves producto, existencia, precio de venta y costo de hoy.
- Con etiqueta: además ves **"Esta botella en concreto"** y su historial, y los botones de deshacer venta, merma o muestra (ver paso 5).

### Conteo físico → Inventario → **Conteo físico**

| Escanea | **Etiqueta** en las botellas que la tienen · **fábrica** en las que no · **caja** en cajas cerradas |
|---|---|

1. Escanea todo lo que hay. Cada botella suma 1, cada caja suma sus botellas. Puedes corregir cantidades a mano.
2. Una etiqueta escaneada dos veces **no** cuenta dos veces (la app avisa).
3. Al final revisa dos listas:
   - **"Botellas con código que no has escaneado"**: el sistema dice que están aquí y no las encontraste → búscalas.
   - **"Escaneadas que no deberían estar en el almacén"**: figuran como vendidas, merma o muestra → revísalas.
4. **Aplicar conteo** ajusta la existencia. Cada botella con etiqueta queda anotada como "vista" o "no encontrada" en su historial.

> Cuidado: no escanees la etiqueta **y** el código de fábrica de la misma botella: contaría 2.

## 4. Salida a un cliente → Inventario → **Surtir**

| Escanea | **Etiqueta** si la botella ya la tiene · **fábrica** si no tiene etiqueta · **caja** si sale una caja |
|---|---|

1. Escribe el **cliente / folio** (o carga la cotización, si viene de una).
2. Revisa que esté marcada **"Etiquetar al vender"** (viene encendida).
3. Escanea lo que sale. Arriba ves:
   - *Botellas con código único: 1 de 5* → cuántas ya traen etiqueta.
   - *Etiquetas nuevas al registrar: 4* → cuántas se van a imprimir.
4. Revisa precios y **Registrar salida**. En un solo paso se guarda la venta, las botellas etiquetadas quedan como *vendidas* a ese
   cliente y se crean los códigos de las que no tenían etiqueta.
5. Se abre la **impresión de las etiquetas nuevas**: imprímelas y **pega cada una en su botella antes de que salga**.
6. Cuando pregunte *"¿Se imprimieron bien?"* → **Sí**. Si no salieron, contesta No y reimprímelas desde el aviso ámbar o desde
   Inventario → Etiquetas (filtro *Por imprimir*).

**Cajas cerradas:** si escaneas una caja de 12 con "Etiquetar al vender", se imprimen 12 etiquetas, una por botella (hay que abrir la caja para
pegarlas). Si para ese cliente no quieres rastrear botella por botella, desmarca la casilla solo en esa salida.

### ¿Y la pantalla Ventas?

**Ventas** es el registro manual (viene del Excel): sirve para revisar o corregir ventas, borrar una venta mal hecha y registrar ventas
que no salen del almacén. **Las botellas físicas se venden en Surtir**, porque solo Surtir marca cada botella como vendida y crea sus etiquetas.

En *+ Registrar venta* el buscador de producto acepta la pistola:
- **Código de fábrica** → elige el producto (si es de caja, pone cuántas botellas trae).
- **Etiqueta Socaire** → no la agrega: sale un aviso rojo con el botón **Ir a Surtir**.
- Si eliges un producto que tiene botellas etiquetadas en almacén, aparece una nota recordándote venderlas en Surtir.

## 5. Después de la venta

| Situación | Qué hacer | Escanea |
|---|---|---|
| El cliente **devuelve** una botella | Escanear → ficha → **Deshacer la venta de esta botella** (motivo). Regresa al almacén y la venta baja en 1 | **Etiqueta** |
| Se **rompió** o se echó a perder (estaba en almacén) | Escanear → **Registrar merma** (motivo) | **Etiqueta** |
| Se usó para **degustación** o regalo | Escanear → **Registrar como muestra** (motivo) | **Etiqueta** |
| Se registró **mal toda una venta** | **Ventas** → abrir la venta → **Borrar**. Sus botellas con etiqueta regresan solas al almacén | — |
| Merma o muestra de una botella **sin etiqueta** | Inventario → Movimientos → **+ Registrar movimiento** (merma o muestra) | — |

Todo queda anotado en el historial de la botella; nadie puede borrarlo.

## 6. Cada semana

**Datos y respaldo → Descargar respaldo (.xlsx).** Incluye botellas e historial. Guárdalo fuera de la computadora (nube o USB).

---

## Resumen: ¿qué código escaneo?

| Momento | Botella **con** etiqueta Socaire | Botella **sin** etiqueta | Caja cerrada |
|---|---|---|---|
| Recibir | (no debería pasar: ya se recibió) | Fábrica | Caja |
| Consultar (Escanear) | **Etiqueta** | Fábrica | Caja |
| Conteo físico | **Etiqueta** | Fábrica | Caja |
| Surtir / vender | **Etiqueta** | Fábrica → la app le crea etiqueta | Caja → la app crea una etiqueta por botella |
| Devolución, merma, muestra | **Etiqueta** | (merma/muestra con ajuste en Movimientos) | — |
| Ventas (registro manual) | **No se vende aquí**: la app avisa y te lleva a Surtir | Fábrica → elige el producto | Caja → pone las botellas que trae |

## Errores comunes

| Error | Qué pasa | Cómo evitarlo |
|---|---|---|
| Escanear el código de fábrica de una botella ya etiquetada al surtir | Sale el aviso rojo; si contestas "No tiene etiqueta" por error, se crea una segunda etiqueta y la original sigue "en almacén" | Pegar la etiqueta encima del código de fábrica; leer bien el aviso |
| No pegar la etiqueta antes de que salga | El cliente no puede identificar la botella | Pegar en el momento, junto a la impresora |
| Contestar "Sí, se imprimieron" sin haber impreso | Dejan de aparecer como *Por imprimir* | Reimprimir desde Etiquetas → filtro *Todas* |
| Escanear etiqueta y código de fábrica de la misma botella en un conteo | Cuenta 2 | Una sola lectura por botella |
| Vender en **Ventas** una botella que tiene etiqueta (eligiéndola por nombre) | La venta se guarda pero la botella sigue "en almacén" y en el conteo saldrá como faltante | Vender botellas en Surtir; si ya pasó, borrar esa venta en Ventas y registrarla en Surtir |
