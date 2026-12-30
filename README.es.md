# Puente 1.0

[English](README.md) · Español

Usa Claude Code, Codex y Antigravity en paralelo en un mismo proyecto. Dale una tarea a cada agente y sigue su progreso en el tablero o en la oficina 3D. Puente corre en tu computadora y también puedes abrirlo desde tu red de Tailscale.

Puente es gratuito y de código abierto bajo la [licencia MIT](LICENSE). Tú conectas tus cuentas de agentes. Cada proveedor establece sus propios precios y límites de uso.

## Qué hace

- **Workspaces y proyectos.** Agrupa carpetas en workspaces y mueve proyectos entre ellos. Cada proyecto muestra su rama y cuántos archivos tiene con cambios.
- **Cuentas de agentes.** Conecta ChatGPT para Codex y Google para Antigravity con las herramientas oficiales de cada proveedor. Los agentes de Claude corren con el Claude Code instalado en la máquina; configura la API de Anthropic en el entorno del servidor.
- **Reserva de archivos.** Aparta un archivo o una carpeta para un agente. Puente rechaza reservas que se traslapan y revisa las ediciones cuando el motor consulta antes de escribir. Consulta [cómo funcionan las reservas](#varios-agentes-en-un-proyecto-el-canal).
- **Varios agentes por proyecto**, cada uno con su avatar. El avatar cambia según lo que hace: piensa, trabaja, espera tu respuesta, terminó o se detuvo con un error.
- **Resumen con bandeja.** Arriba, lo que te necesita: cada permiso o pregunta pendiente se responde ahí mismo, sin abrir al agente. Debajo, quién trabaja, quién terminó y quién está quieto.
- **Oficina.** Los mismos agentes en una oficina en 3D: un cuarto por proyecto, un escritorio por agente, y lo que hace cada uno se ve en cómo se porta. Abajo está el detalle.
- **Historial por proyecto.** Cada turno queda en una bitácora con lo que pediste, el resultado, los archivos, los commits, el tiempo y el costo. También lista todas las conversaciones de Claude Code en esa carpeta, las de Puente y las de la terminal, para reabrirlas. Con un interruptor, la bitácora se escribe además en `docs/bitacora.md` del repo.
- **Animaciones.** Donde algo piensa, trabaja o carga hay un orbe animado que cambia según lo que hace el agente: pensar, buscar, escribir o correr un comando.
- **Uso.** Un tablero con los tokens y el costo por modelo, por proyecto y por agente, de hoy, de la semana, del mes o de siempre, con una barra por hora o por día. Tocar un modelo o un proyecto deja solo su uso en toda la pantalla. Sale de `~/.puente/usage.jsonl`, donde Puente anota cada lectura; lo anterior a ese archivo se reconstruye de los totales de cada agente y se marca como aproximado.
- **Por agente:** ventana de contexto (con desglose), costo acumulado, botón de compactar, botón de interrumpir (o `Esc`), y selector de modelo, effort y modo de permisos que aplican en vivo.
- **Permisos en la interfaz.** Cada edición o comando que requiere permiso aparece como tarjeta con su diff o comando: permitir, permitir siempre o rechazar con una nota. También responde preguntas del agente y aprueba planes.
- **Sesiones de la terminal.** Reanuda en Puente una sesión que empezaste con `claude`, o copia el comando para seguir en la terminal una que empezaste aquí.
- **Worktrees.** Lanza un agente en su propia rama y carpeta para que varios trabajen el mismo repo sin pisarse.
- **Archivar.** Un agente archivado sale de la lista y queda en el historial, de donde se puede restaurar.
- **Conversación legible.** Las herramientas seguidas se pliegan en una línea («Leyó 4 archivos, editó 2, corrió 1 comando») que se abre si quieres el detalle.
- **Enlaces a archivos.** En los mensajes, toca una imagen enlazada de la máquina anfitriona para verla dentro del chat. Los demás archivos del enlace se pueden descargar también desde el teléfono.
- **Barra lateral corta.** Solo los proyectos con agentes o fijados; el resto queda bajo «Todos los proyectos».
- **Cambios.** El diff de lo que hay sin commit en el proyecto o en el worktree del agente, archivo por archivo, con un botón para pedirle el commit.
- **Imágenes y archivos.** Pega, arrastra o adjunta capturas en el mensaje; desde el teléfono, fotos. También cualquier otro archivo, con el clip, arrastrándolo o pegándolo: Markdown, texto, CSV, JSON, código, PDF, Word y lo que sea. Cada archivo se guarda en `~/.puente/uploads` y al agente le llega su ruta para que lo lea con sus propias herramientas (Claude Code abre los PDF directamente). Los de texto de hasta 100 KB van además completos dentro del mensaje, y de un `.docx` va su texto, sin formato, para que el agente no tenga que abrir nada. Para otros formatos (Excel, PowerPoint, un zip) el agente usa sus comandos, y en «Pedir permiso» te preguntará antes de correrlos. Hasta 8 archivos por mensaje, 20 MB cada uno y 30 MB entre todos. En la conversación quedan como fichas que se descargan; Puente nunca abre un archivo adjunto en su propia página. El chat de Hermes sigue aceptando solo imágenes.
- **Comandos y skills.** Escribe `/` y elige de la lista de comandos de Claude Code.
- **Buscar** con `⌘K`: salta a cualquier agente, lanza uno nuevo en un proyecto o cambia de workspace.
- **Recientes.** Al agregar un proyecto, las carpetas donde ya usaste Claude Code aparecen primero.
- **Buscar una carpeta por nombre.** En «Agregar proyecto», la pestaña «Buscar» encuentra el proyecto cuando solo recuerdas cómo se llama: por el nombre de la carpeta, por el del repositorio del que se clonó (`dueño/nombre`), o por el de una carpeta que tenga dentro, y en ese caso ofrece el repositorio que la contiene. Muestra la rama de cada uno y un clic lo agrega. Busca en tu carpeta personal y en donde viven los proyectos que ya están en Puente, hasta seis niveles de profundidad y dos dentro de cada repositorio, sin entrar a `node_modules`, carpetas ocultas ni las del sistema; otros discos no los recorre, para eso está «Explorar». Solo lee nombres de carpetas y, de cada repositorio, su rama y su origen: ningún archivo del proyecto. Lo que encuentra se guarda dos minutos, así que una carpeta recién creada puede tardar eso en aparecer.
- **Proyecto nuevo.** Desde «Agregar proyecto» crea una carpeta que no existe, la inicia como repositorio git y abre un agente en ella, también desde el teléfono.
- **Clonar desde GitHub.** En «Agregar proyecto», la pestaña «GitHub» lista los repositorios de tu cuenta, el más reciente primero, y trae a la máquina el que elijas: lo clona en la carpeta que indiques y abre un agente en él, también desde el teléfono. Los que ya están clonados en la máquina lo dicen y un clic agrega esa carpeta en vez de hacer otra copia. Para el repositorio de alguien más, escribe `dueño/nombre` o pega su dirección. Usa el programa de GitHub (`gh`) con la sesión que ya tiene la máquina (`gh auth login`); Puente no guarda ningún token. La lista se guarda un minuto y trae hasta 400 repositorios de tu cuenta, sin los de organizaciones, que se clonan escribiéndolos. Un clon que falla no deja nada a medias, y uno que pasa de quince minutos se cancela.
- **Memoria.** Una página para lo que tus agentes saben antes del primer mensaje, en tres partes. *Instrucciones*: escribe cómo quieres que trabajen tus agentes, para todos los proyectos o para uno; Puente se lo da a cada agente con su siguiente mensaje, corra en el motor que corra (Claude Code, Codex o Antigravity), otra vez cada que lo cambies y después de compactar una conversación. *Archivos*: los archivos que cada motor lee por su cuenta (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, en tu carpeta personal y en el proyecto) y las notas que Claude Code guarda sobre un proyecto, abiertos y guardados donde están; un archivo que cambió mientras lo editabas no se sobrescribe. *Skills*: las skills de la máquina y qué motores tienen cada una. Conectar una skill a un motor pone un enlace a ella en la carpeta de skills de ese motor, así que hay una sola copia que editar (en `~/.agents/skills`); quitársela nunca la borra. Las skills se pueden escribir aquí o traer de un repositorio de GitHub (`dueño/nombre`, o la dirección de una skill), con la sesión de `gh` de la máquina. Nada se borra para siempre: lo que quitas va a `~/.puente/trash`. Las skills que vienen dentro de un plugin de Claude Code no aparecen.
- **Máquina.** El estado de la computadora donde corre Puente, una terminal real y sus archivos, desde el navegador o el teléfono. Abajo está el detalle.
- **Otros agentes.** Si la máquina tiene Hermes o Grok Bot, aparecen junto a los agentes de Claude Code con su estado. Abajo está qué se puede hacer con cada uno.
- **AI Micro.** Un macropad (clon del Codex Micro) con una tecla por proyecto que se ilumina según lo que hacen sus agentes, y teclas, perilla y joystick para aprobar, rechazar, interrumpir, cambiar de agente o de effort. Viene apagado; cómo encenderlo está en `docs/micro.md`.
- **MCP.** Otros agentes de la máquina pueden mandarle trabajo a tus agentes, sin poder aprobar nada por ti. Abajo está el detalle.
- **Acceso desde tu tailnet** con un botón: activa Tailscale Serve y muestra la dirección y un código QR.
- Abrir el proyecto en tu editor, la terminal o la carpeta (cuando estás en la misma máquina).
- Avisos cuando un agente termina o te necesita, tema claro y oscuro, y diseño para teléfono; en el teléfono se puede agregar a la pantalla de inicio.

## Requisitos

- Node 20 o superior
- Para enviar mensajes a un agente, configura al menos un proveedor en esa máquina. Consulta [Cuentas de agentes](#cuentas-de-agentes).
- Tailscale, si lo vas a abrir desde otros dispositivos

## App de escritorio

```bash
npm install
npm run dist -- --publish never
```

Deja `Puente.app` en `release/mac-arm64/` (en Windows y Linux, el instalador de esa plataforma). Arrástrala a Aplicaciones.

Para revisar qué lleva un paquete antes de distribuirlo, ejecuta `node docs/release/distribution/check-artifact.mjs` con la ruta de la carpeta `app` del paquete (en macOS, `Puente.app/Contents/Resources/app`).

La app lleva el servidor dentro. Al cerrar la ventana sigue viva en la barra de menús, así los agentes siguen trabajando y la dirección de tu tailnet sigue respondiendo; se cierra de verdad con «Salir de Puente». Desde el menú de la barra o el panel de tailnet puedes hacer que abra al iniciar sesión.

La app no está firmada con un certificado de Apple. En la máquina donde la compilas abre sin avisos; si la copias a otra Mac, macOS pedirá confirmarla en Ajustes, o compílala ahí.

Para probarla sin empaquetar:

```bash
npm run app
```

## Solo el servidor

Si prefieres no usar la app, por ejemplo en un servidor sin pantalla:

```bash
npm install
npm run build
npm start
```

Abre `http://localhost:4517`. La app y el servidor usan el mismo puerto y los mismos datos, así que corre uno u otro.

## Abrirlo en tu tailnet

Puente escucha solo en `127.0.0.1`. La forma recomendada de exponerlo es con Tailscale Serve, que le pone HTTPS y lo deja visible solo dentro de tu tailnet. En la interfaz está en el botón de antena de la barra lateral: «Activar acceso» lo configura y te da la dirección y el QR. Hace lo mismo que este comando:

```bash
tailscale serve --bg 4517
```

Queda en `https://<nombre-de-la-máquina>.<tu-tailnet>.ts.net`. Con HTTPS también funcionan los avisos, incluidos los del teléfono.

Si prefieres escuchar directo en la red, necesita un token. Sin `PUENTE_TOKEN`, Puente no arranca en una dirección que otras máquinas alcanzan, y dice por qué:

```bash
PUENTE_HOST=0.0.0.0 PUENTE_TOKEN=un-token-largo npm start
```

y abre una vez `http://<ip-de-tailscale>:4517/?token=un-token-largo` en cada dispositivo.

## En el teléfono

Puente se usa igual desde el teléfono, con lo que cambia cuando se maneja con el pulgar:

- **Barra inferior** con «Resumen», «Oficina», «Agentes», «Buscar» y «Máquina». Dentro de una conversación no aparece: ahí abajo va la caja de escritura.
- **Deslizar** desde la orilla izquierda abre la lista de proyectos y agentes; deslizarla hacia la izquierda la cierra.
- **Menús y confirmaciones suben desde abajo**, como hojas, con opciones de 48 px. Un diálogo con caja de texto se queda centrado para no quedar bajo el teclado.
- **Toques**: los botones pequeños responden en un área de 44 px, lo que se presiona cede un poco, y las cajas de texto usan 16 px para que iOS no acerque la pantalla.
- **Movimiento**: cada pantalla entra con una transición corta, las tarjetas y los asientos del tablero llegan en cascada, y lo nuevo en una conversación sube a su lugar. Con «Reducir movimiento» activado en el sistema, todo eso se apaga.

## La oficina

«Oficina», en la barra lateral y en la barra inferior del teléfono, muestra a los agentes del workspace en un piso en 3D. Cada proyecto con agentes es un cuarto con su color, su tapete, su ventana y un letrero con su nombre. Cada agente tiene su escritorio y es el mismo personaje de su avatar (forma, color, cara, sombrero, lentes, audífonos y moño; el pelo no se dibuja en 3D). El nombre lo sigue y se encoge a un punto del color de su estado cuando taparía la cara de otro agente.

Lo que hace cada uno se ve sin leer nada:

| Estado | Cómo se ve |
| --- | --- |
| Trabajando | Sentado, tecleando; teclea más rápido mientras más escribe, y le salen símbolos de código |
| Pensando | Recargado, la mano en la barbilla, mirando hacia arriba, con «…» |
| Te necesita | De pie junto a su escritorio, volteando hacia ti, con cara de apuro, la mano levantada y un «?» ámbar |
| Listo | Volteado hacia ti, contento, enseñando una palomita verde |
| Se detuvo | Agachado sobre el escritorio, con un «!» rojo |
| Quieto | No hace nada de trabajo, y se nota: según su temperamento duerme, ve el teléfono, gira en la silla, se estira, se asoma a la pantalla del vecino, va por agua o se para a platicar con otro del mismo cuarto |

El temperamento (dormilón, sociable, inquieto, curioso, tranquilo o distraído) sale del agente y no cambia, como su cara. El monitor de cada escritorio muestra lo mismo (código que corre al trabajar, puntos al pensar, un aviso ámbar, una palomita o un tache) y su lámpara se enciende mientras el agente está activo, así que se distinguen también de lejos.

- **Un toque** en un agente abre una burbuja con lo último: lo que pide si te espera, lo que está haciendo si trabaja, su error, su resumen o lo último que dijo. La burbuja no marca al agente como visto.
- Al pasar el cursor el agente voltea y saluda; las plantas y el garrafón también responden a un toque.
- **Otro toque** en el mismo agente (o el botón de la burbuja) abre su conversación.
- **Desde la oficina no se aprueba nada.** Un permiso se contesta en la conversación o en la bandeja del Resumen, donde se ve completo lo que pide.
- **Moverse**: arrastrar desplaza, la rueda o el pellizco acerca, el clic derecho o dos dedos giran. «Centrar» vuelve a mostrar todo el piso.
- Con «Reducir movimiento» activado nadie pasea ni rebota: cada quien se queda en la postura de su estado.
- Solo aparecen los agentes de esta máquina que no están archivados. Los de otras máquinas, Hermes y Grok Bot no están en la oficina.

Se dibuja con [Three.js](https://threejs.org). El código se carga al abrir la vista. Los personajes se construyen a partir de las formas de `bot-avatars` (`web/src/office/plush.ts`) y el piso está en `web/src/office/world.ts`.

## Varios agentes en un proyecto: el canal

Claude Code, Codex y Antigravity pueden compartir la carpeta de un proyecto o trabajar en distintos worktrees de Git. Se coordinan mediante el **canal** del proyecto.

Por ejemplo, pídele a Codex que reserve `src/checkout.ts`, a Claude Code que trabaje en el inicio de sesión y a Antigravity que ejecute las pruebas. Revisa las rutas en el tablero. Si Claude Code intenta editar directamente el archivo reservado, Puente rechaza la edición e indica que Codex lo tiene. Una vez que Codex lo libera, Claude Code puede editarlo.

- **Tomar y liberar.** Antes de cambiar archivos, un agente avisa qué va a hacer y qué rutas toca (un archivo, una carpeta o un patrón como `src/auth/**`). Si otro agente ya tiene algo que se traslapa, Puente rechaza la toma y le dice quién lo tiene. Al terminar, lo libera.
- **Bloqueo de ediciones.** Si el motor admite la revisión previa, Puente comprueba las ediciones directas antes de ejecutarlas. También puede impedir que dos agentes en la misma carpeta editen el mismo archivo durante el turno de uno de ellos. Revisa el indicador **Sin bloqueo** en el tablero. Por ejemplo, la revisión previa de Codex está desactivada por defecto en Windows. Las reservas coordinan a los agentes dentro de Puente. Aún puede haber conflictos al fusionar ramas en Git.
- **Avisos.** Los agentes dejan notas cortas en el canal cuando cambian algo de lo que otros dependen, y tú puedes escribirles a todos a la vez. Cada agente ve lo nuevo, y quién tiene qué, al empezar su siguiente turno.
- **El tablero.** Cada proyecto con agentes tiene su «Tablero» en la barra lateral (también en el botón «Tablero» del agente y en el menú «⋯» del proyecto). Arriba están los agentes en juego, cada uno con su avatar, lo que hace en ese momento y lo que tiene tomado; los arcos entre ellos muestran quién le habló a quién en los últimos minutos, y en línea punteada a quién detuvo Puente para que no pisara a otro. Abajo queda todo lo que se escriben: avisos, tomas, liberaciones y bloqueos. Desde ahí les escribes a todos y liberas lo que un agente dejó tomado. Archivar o eliminar un agente libera lo suyo.

Sus límites, para no darlos por hechos:

- **Los comandos se leen, no se entienden.** Un comando que escribe de forma evidente en una ruta reservada se niega en los tres motores: una redirección (`>`, `>>`), `tee`, `sed -i`, `rm`, `mv`, `cp`, `git checkout` / `git restore` de esa ruta, `git reset --hard`, `git clean`, `git stash`, y un parche entregado a `apply_patch` dentro del comando. Leer (`cat`, `grep`, `git diff`) nunca se niega. Esto no es un shell: un script, otro programa que escribe (`node fix.js`, `python`), una variable, una sustitución `$(...)` o `find -delete` se le pasan, y un comodín solo se niega cuando están reservados archivos directamente en su carpeta. No cuentes con el bloqueo para lo que hace un comando.
- **A cada motor se le detiene por su propio medio, y Puente dice cuando a uno no se puede.** A Claude Code con un hook antes de cada edición y de cada comando. A Codex con un hook que Puente le pasa al Codex que arranca (ver abajo). A Antigravity porque Puente lo mantiene en el modo que pregunta. Si Puente no logra que un motor pregunte antes, el agente queda marcado «Sin bloqueo» en su encabezado y en el tablero, con el motivo, y un cambio suyo a un archivo ajeno se avisa en el canal después.
- **Una revisión que falla es un no.** Si la ruta no se puede resolver, el canal no se puede leer o el hook no alcanza a Puente, la edición se niega y al agente se le dice por qué.
- **Fuera del proyecto el canal no opina.** Las reservas son rutas dentro del proyecto; una edición en otro lado queda a los permisos propios del motor.
- **Un archivo de canal dañado no es un canal vacío.** Si el archivo del canal de un proyecto no se puede leer, Puente lo aparta, recupera las reservas de la copia del guardado anterior cuando la hay, y te avisa. Sin copia las reservas se pierden y ahí no hay nada reservado hasta que los agentes vuelvan a reservar; el aviso lo dice.
- Los avisos no despiertan a un agente quieto: los lee cuando le escribes.
- Lo tomado no caduca solo. Si un agente no liberó, lo liberas tú desde el canal.
- Los avisos de otros agentes son información, no órdenes: a cada agente se le dice que solo tú diriges su trabajo. Por el MCP de Puente no se puede escribir en el canal ni liberar nada.

## Cuentas de agentes

En Resumen, elige **Conectar una cuenta**. Si ya tienes proyectos, abre **Cuentas de agentes** al pie de la barra lateral. El panel comprueba las sesiones de Codex y Antigravity en la máquina donde corre Puente. Desde la app de escritorio puedes abrir el inicio de sesión oficial del proveedor. Desde el navegador también puedes copiar el comando para ejecutarlo en la máquina anfitriona. Para Claude Code, **Iniciar sesión** (o **Volver a iniciar sesión** cuando la sesión terminó) corre `claude auth login` en la máquina donde corre Puente: abre la página que te da, desde cualquier dispositivo, y pega el código que muestra. Cuando una conversación se detiene porque la sesión terminó, el mismo botón aparece bajo el error. Luego agrega un proyecto y selecciona un motor en «Con» antes de enviar el primer mensaje.

| Motor | Cuenta | Configuración |
| --- | --- | --- |
| Codex | Cuenta de ChatGPT con acceso a Codex | Instala [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) y ejecuta `codex login`. |
| Antigravity | Cuenta de Google con acceso a Antigravity | Instala [Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli) y ejecuta `agy login`. |
| Claude Agent | Anthropic API, con facturación por uso | Instala [Claude Code](https://code.claude.com/docs/en/setup) y configura `ANTHROPIC_API_KEY` en el entorno que inicia Puente. [Guía del Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview#get-started). |

Las herramientas de Codex y Antigravity conservan sus propias credenciales. El panel solo recibe el resultado de la comprobación.

«Claude Agent» es como Puente llama a los agentes que corren sobre Claude Code, de Anthropic. La app de escritorio no trae Claude Code dentro: usa el que está instalado en la máquina, sin modificarlo, y el panel avisa si falta. Al correr desde el código fuente, `npm install` baja la copia que acompaña al Agent SDK y Puente usa esa. Anthropic exige autorización para ofrecer autenticación de Claude.ai o enrutar suscripciones de consumo mediante el Agent SDK de un producto de terceros. [Política de Anthropic](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use).

**Elegir con cuál.** Un agente nuevo trae en su barra de escritura el selector «Con», para elegir Claude Agent, Codex o Antigravity antes del primer mensaje. Después sigue ahí para **cambiar de motor a media conversación** (por ejemplo, cuando se acaba la cuota de uno): la conversación se queda en el mismo agente, el motor nuevo empieza sin memoria y Puente le pasa lo que se habló y se hizo junto con tu siguiente mensaje (si es muy largo, el principio y lo último, y el resto en un archivo que puede leer). Hay que interrumpir al agente antes de cambiarlo. Si vuelves a un motor que ya usó, retoma su propia sesión y solo recibe lo que pasó mientras tanto. Cada proveedor aplica el consumo según la cuenta configurada. Se pueden marcar varios: el agente trabaja con uno y, al enviar el primer mensaje, Puente crea junto a él un agente por cada uno de los otros y les manda el mismo mensaje con sus adjuntos. Cada uno lleva su propia conversación, con el modelo y el modo que usaste la última vez con ese motor; si el agente está en un worktree, los demás reciben uno propio. También se puede crear directo desde el menú «⋯» del proyecto o del agente, con «Nuevo agente de Codex» o «Nuevo agente de Antigravity».

**Ver el consumo por motor.** El pie de la barra lateral muestra los tokens y el importe por motor. Para Claude Code usa el importe que reporta el SDK y muestra la cuota cuando está disponible. Para Codex y Antigravity calcula un estimado a precios de API. Las consultas entre motores aparecen en la conversación.

**Usar los dos en un mismo agente.** Si se lo pides en el mensaje, un agente le pasa trabajo al otro motor:

- Un agente de Claude Code tiene la herramienta `codex`: le entrega una tarea a Codex en la misma carpeta. Pasa por la tarjeta de permiso como cualquier otra herramienta, que muestra la tarea, si Codex podrá editar archivos o solo leer, y con qué modelo.
- Puedes decirle qué modelo de Codex usar y con cuánto esfuerzo, por ejemplo: «usa Fable para planear y pásale la implementación a Codex con Terra, esfuerzo alto». Basta el nombre de la familia («terra», «astra»): Puente lo resuelve al más nuevo de esa familia. Si no dices nada, Codex usa su modelo por defecto. El modelo que orquesta es el del agente, en su selector «Modelo».
- Un agente de Codex tiene la herramienta `claude`: le pide a Claude Code una segunda opinión. Como Codex no puede pedirte permiso, esa consulta solo lee archivos; no edita ni ejecuta nada.

Ninguno conoce la conversación del otro: el agente le escribe lo que necesita saber. Cada consulta a Claude arranca una sesión aparte, así que la primera carga todo tu contexto de Claude Code y cuesta como un primer turno.

Un agente de Codex se maneja igual que los demás (conversación, interrumpir, historial, avisos), con estas diferencias, que vienen de Codex y no de Puente:

- **No pregunta antes de cada acción.** Manejado así, Codex no puede detenerse a pedirte permiso. Lo que puede hacer se fija por agente con el selector «Modo»: «Solo lectura», «Editar el proyecto» (edita y ejecuta dentro de la carpeta, aislado y sin red; es el modo inicial) o «Acceso total», que pide confirmación y nunca se hereda.
- **Le pregunta a Puente antes de cambiar un archivo.** Codex corre un hook antes de cada herramienta cuando hay uno configurado, y Puente le pasa el suyo a cada Codex que arranca, en la línea de comandos de ese proceso: no se escribe nada en `~/.codex` ni en tu repositorio. El hook le pregunta al Puente de esta máquina si el parche o el comando toca un archivo que otro agente tiene reservado, y a Codex se le dice que no, con el motivo, cuando sí. Cuenta cada archivo que nombra un parche (agregado, actualizado, borrado, destino de un movimiento), y un solo archivo reservado niega el parche entero. Codex se salta, sin decirlo, un hook que no le marcaron como confiable, así que antes del primer turno Puente le pregunta al propio Codex cómo ve el hook y le pasa ese único hook como confiable, por su clave y su hash. No usa el interruptor que confía en todos los hooks: un `.codex/hooks.json` que venga en un repositorio clonado sigue sin ejecutarse, y los hooks en los que tú confiaste siguen corriendo. Si el Codex instalado no lista el hook de Puente como confiable (otra versión, por ejemplo), el agente queda marcado «Sin bloqueo». El mismo hook acompaña a una tarea que un agente de Claude Code le pasa a Codex con permiso de editar, a nombre del agente que la pidió. **En Windows todavía no.** Comprobado con Codex 0.172.0 en Linux y macOS. En Windows el mismo hook aparece como confiable y aun así no detiene el cambio: las pruebas ahí vieron un archivo reservado editado con el hook puesto. Por eso en Windows Puente no pasa el hook y marca a todo agente de Codex como «Sin bloqueo»: se le dice qué tienen los demás, y un cambio suyo a un archivo ajeno se avisa en el canal después. `PUENTE_CODEX_HOOK_WINDOWS=1` activa el hook ahí, para probarlo.
- **Uso por turno.** Codex reporta los tokens. El proveedor aplica el consumo a tu plan de ChatGPT o a la cuenta de API según el método de autenticación. [Autenticación de Codex](https://learn.chatgpt.com/docs/codex/auth).
- **Modelo.** Usa el que Codex tenga configurado, o el que elijas en «Modelo». La lista es la que el propio Codex guardó para tu cuenta la última vez que se abrió (`~/.codex/models_cache.json`); si ese archivo no está, queda el modelo por defecto y «Otro modelo» para escribir el nombre.

Si usas Puente desde el repositorio (`npm start`), trae su propia copia de Codex y solo falta iniciar sesión: `npx codex login`. La app de escritorio de macOS no incluye esa copia, que pesa varios cientos de MB, y usa el Codex que ya tengas instalado.

### Agentes de Antigravity (Gemini)

Puente usa Antigravity CLI (`agy`) en la máquina anfitriona y se comunica por Agent Client Protocol (`agy acp`). Autentícate con `agy login`. Las cuotas dependen de tu cuenta y el acceso a modelos en clientes ACP de terceros lo decide Google. [Documentación de ACP](https://antigravity.google/docs/ide/extensions/acp/).

- **Pregunta antes de cada acción**, como Claude Code, y Puente contesta por ti según el modo. Antigravity solo deja entrar a alguien antes de una edición en su propio modo que pregunta; en sus modos propios de «aceptar ediciones» y «automático» edita sin preguntar, y un archivo reservado se cambiaría sin nada en medio. Por eso Puente siempre corre la sesión en el modo que pregunta (o en «Plan») y el modo que eliges decide qué contesta Puente, después de revisar los archivos reservados:
  - **Pedir permiso:** cada edición y cada comando llega como tarjeta, con el diff o el comando, y tú permites o rechazas. Rechazar detiene el turno.
  - **Aceptar ediciones:** las ediciones dentro del proyecto pasan; un comando, o una edición fuera del proyecto, muestra tarjeta.
  - **Automático:** igual que «Aceptar ediciones». Es más estricto que el modo automático propio de Antigravity, que también corre los comandos que juzga seguros: aquí cada comando muestra tarjeta.
  - **Saltar permisos:** todo pasa sin tarjeta, salvo un archivo que otro agente tiene reservado. Pide confirmación al activarlo, y un agente nuevo nunca lo hereda.
  - **Plan:** el modo de planeación propio de Antigravity, sin cambios.
  En todos los modos, una edición que no nombra archivo muestra tarjeta, porque no hay contra qué revisarla, y también se revisan el destino de un archivo que se mueve y cada archivo de una llamada que nombra varios. Antigravity no documenta los nombres de esos argumentos, así que Puente los reconoce por cómo se llaman.
- **Lo que Puente no puede detener.** Las reglas de permisos propias del CLI pueden permitir una acción sin preguntarle a nadie, Puente incluido. Cuando llega una edición por la que nunca se preguntó, el agente queda marcado «Sin bloqueo» y el cambio se avisa en el canal después. Antigravity documenta hooks en `.agents/hooks.json` y `~/.gemini/config/hooks.json`; Puente no escribe en esos archivos tuyos.
- **Modelos.** El selector muestra lo que `agy models` devuelve. El proveedor comprueba la disponibilidad al iniciar el turno. El selector «Effort» ajusta el nivel de razonamiento.
- **Uso por turno.** Antigravity reporta tokens. Puente estima el importe a precios de API de Google. La cuota y la facturación dependen de la cuenta y la configuración de Antigravity. [Planes de Antigravity](https://antigravity.google/docs/plans/).
- **Nombra sus conversaciones** y continúa la misma al reiniciar Puente o la máquina.
- **Reservar archivos.** Cuando el CLI dice, al arrancar, que acepta servidores MCP por HTTP, Puente le da a la sesión el suyo, solo en esta máquina, con las cuatro herramientas del canal: `claim`, `release`, `channel_post` y `channel_read`. Cuando no lo dice, no se le pasa ninguno, una nota en la conversación lo avisa, y al agente se le sigue diciendo qué tienen los demás al empezar cada turno y se le sigue impidiendo cambiar un archivo reservado. Esto se probó contra un sustituto del CLI que habla su protocolo; si el `agy` que tienes instalado acepta el servidor no se ha comprobado contra uno real.
- **Lo que todavía no tiene:** pasarle trabajo a otro motor o recibirlo, el botón «Compactar», y arrancarse desde el MCP de Puente.
- Si el ejecutable no está donde Puente lo busca (`~/.local/bin/agy` o el `PATH`), indícalo con `PUENTE_AGY_BIN`.

**Precios de referencia.** Los estimados usan la tabla de `server/prices.mjs`. Para ajustar un precio o agregar un modelo, crea `~/.puente/precios.json` con la misma estructura que `{ "gpt-6.2 astra": [8, 0.4, 40] }`. Los valores son dólares por millón de tokens de entrada, entrada en caché y salida, en ese orden. Si falta un modelo, Puente aplica un precio intermedio. Los agentes más antiguos pueden tener registros incompletos de tokens de Claude Code.

## La máquina

La sección «Máquina» de la barra lateral trata a la computadora donde corre Puente como un equipo remoto: sirve para dejarlo siempre encendido en un rincón y manejarlo desde otra computadora o desde el teléfono.

- **Estado.** CPU, memoria, disco, tiempo encendida y los procesos que más consumen. Los botones de reiniciar y suspender piden confirmación; una máquina suspendida deja de responder en el tailnet hasta que alguien la despierta.
- **Terminal.** Una terminal real de la máquina: PowerShell en Windows y tu shell en macOS y Linux. Las terminales viven en el servidor, así que siguen corriendo aunque cierres la página o se corte la conexión, y al volver recuperas lo que había en pantalla. En el teléfono hay una fila con las teclas que su teclado no tiene (Esc, Tab, Ctrl C, flechas). Usa `@lydell/node-pty`, que trae binarios ya compilados; si en una máquina no carga, la pestaña lo dice y el resto de Puente sigue funcionando.
- **Pantalla.** La pantalla de la máquina con mouse y teclado, dentro de Puente. Es la sesión real que está abierta, no una nueva, y desconectarte no la bloquea. Puente no captura nada: se conecta a un servidor VNC de la propia máquina (UltraVNC instalado como servicio en Windows, «Compartir pantalla» en macOS) y hace de puente por su misma conexión, así que ese servidor puede quedar cerrado a todo lo que no sea la máquina misma. Por ir como servicio, en Windows alcanza también la pantalla de inicio de sesión y los avisos de administrador. Hay botones para Ctrl Alt Supr y, en el teléfono, para el teclado y las teclas que no tiene. Si no hay servidor VNC escuchando, la pestaña explica qué activar.
- **Archivos.** Navega las carpetas, descarga archivos, sube archivos (arrastrándolos o con el botón) y crea carpetas. Las subidas se escriben al disco conforme llegan y nunca pisan un archivo que ya existe: si el nombre está tomado se guarda como «nombre (2)».
- **Actualizar Puente.** En «Estado», la sección «Puente» dice qué versión está instalada y cuántos cambios nuevos hay en GitHub. «Actualizar» hace lo que harías a mano: `git pull`, `npm install`, `npm run build` y reiniciar Puente, mostrando lo que va saliendo. Si un paso falla, no reinicia y Puente se queda como estaba. «Reiniciar Puente» solo lo reinicia. Reiniciar interrumpe a los agentes que estén trabajando y cierra las terminales, y lo avisa antes. Funciona cuando Puente corre desde el repositorio (`npm start`, pm2, systemd); la app de escritorio se actualiza instalando una versión nueva. Lo que el Puente nuevo dice al arrancar queda en `~/.puente/reinicio.log`.

### Usar otra máquina desde esta

Cada máquina corre su propio Puente, con sus agentes, su terminal y su pantalla. Si tienes más de una en el tailnet (una Mac y una PC, por ejemplo), no hace falta abrir dos ventanas: el nombre de la máquina, arriba de la barra lateral, es un selector. Lista tus otras computadoras del tailnet y, al elegir una, su Puente se muestra dentro de la misma ventana, con una barra arriba para volver. El Puente de esta máquina sigue cargado debajo, así que sus agentes siguen avisando. La misma lista está en la sección «Máquina» y en el buscador.

- Solo aparecen computadoras tuyas (mismo usuario del tailnet), no teléfonos ni equipos que alguien te compartió. Una máquina apagada, o encendida sin Puente respondiendo, aparece sin poder elegirse y dice por qué.
- Para que una máquina aparezca, su Puente tiene que estar abierto con «Acceso desde tu tailnet» activado.
- No hay nada que configurar ni contraseñas que copiar: esta máquina solo pregunta a Tailscale qué equipos hay y a cada uno si responde como Puente. Lo que ves de la otra máquina lo sirve ella misma, por su dirección del tailnet.
- Si la otra máquina usa `PUENTE_TOKEN`, no se puede mostrar dentro de otra: ábrela en su propia dirección.

## Otros agentes: Hermes y Grok Bot

Puente no ejecuta estos agentes: muestra si están vivos y ofrece lo que cada uno expone de verdad. Solo aparecen si están instalados en la máquina.

**Hermes** (Hermes Agent, de Nous Research) tiene línea de comandos y un servidor API local, así que desde Puente se puede:

- Ver si su gateway está activo, e iniciarlo, detenerlo o reiniciarlo (`hermes gateway start|stop|restart`). Detener y reiniciar piden confirmación.
- Leer los registros del gateway (`hermes logs -n 300 gateway`).
- Chatear con él, con imágenes pegadas o adjuntas si su servidor API está activo. Con su servidor API activo es una sola conversación que continúa y la respuesta se va escribiendo conforme llega; la conversación se guarda en `~/.puente/external` y se ve igual desde cualquier dispositivo. Sin el servidor API, cada mensaje se manda suelto con `hermes -z` y Hermes no recuerda los anteriores.

Para activar el servidor API agrega al `.env` de Hermes (`%LOCALAPPDATA%\hermes\.env` en Windows, `~/.hermes/.env` en macOS y Linux) y reinicia el gateway:

```
API_SERVER_ENABLED=true
API_SERVER_KEY=una-llave-larga-que-inventes
```

Puente lee la llave y el puerto de ese mismo archivo; no hay que copiarlos. Solo lee el `.env`: si configuraste el servidor API en `config.yaml`, Puente no lo ve. Para saber si el gateway corre, Puente confía en que su API responda; sin API se guía por el texto de `hermes gateway status`, cuyo formato no está documentado, y dice «no se sabe» cuando no lo entiende.

Que el gateway esté activo no garantiza que Hermes pueda contestar: si no tiene un modelo configurado, falla en cada mensaje y solo su registro dice por qué. Cuando un mensaje falla, Puente lee las últimas líneas de ese registro. Si la causa es que no hay proveedor («No LLM provider configured»), lo dice en español en el chat, marca a Hermes como «sin modelo» en la barra lateral y en el Resumen, y en «Estado» pone el paso: correr `hermes model` en una terminal de esa máquina, elegir proveedor e iniciar sesión o pegar la llave. Eso lo hace una persona; Puente no ve ni guarda esas credenciales. El aviso se quita cuando Hermes contesta un mensaje o cuando se inicia o reinicia su gateway desde Puente. Si falla por otra cosa, el chat muestra la última línea de error de su registro en vez del «algo salió mal» genérico. Puente no revisa la configuración de Hermes por adelantado: se entera cuando un mensaje falla.

**Grok Bot** (la app de escritorio de xAI) no tiene API, línea de comandos ni webhooks. Lo único que ofrece es un enlace que abre la app con un mensaje ya escrito en la caja, sin enviarlo. Por eso su tarjeta solo permite:

- Ver si la app está abierta (por el nombre del proceso, que xAI no documenta).
- Abrirla en la máquina.
- Dejarle escrito un mensaje de hasta 1,000 caracteres, para tu Bot principal o para el que indiques con su ID. Enviarlo se hace en la app; desde lejos, con «Máquina → Pantalla».

## Todas tus máquinas en una lista

Cada máquina corre su propio Puente con sus propios agentes. Para verlos juntos, el Puente que tienes abierto le pide a los de tus otras computadoras del tailnet un resumen de los suyos y los muestra en el mismo Resumen, en los mismos grupos (te necesitan, trabajando, listos, quietos), cada uno con la etiqueta de la máquina donde corre. En la barra lateral aparecen bajo «En <máquina>».

- Solo viaja el resumen: título, proyecto, estado y costo. La conversación y las aprobaciones se quedan en la máquina del agente; al tocarlo se abre el Puente de esa máquina, ya en ese agente, dentro de la misma ventana.
- Un agente de otra máquina que te necesita aparece en «Te necesitan», pero se contesta allá: las aprobaciones no viajan de una máquina a otra.
- Si una máquina está encendida y no aparecen sus agentes, el Resumen dice por qué: su Puente es anterior a esta lista (hay que actualizarlo allá) o no contestó.
- Las máquinas se descubren por el tailnet. Para una que no se alcanza así, nómbrala al arrancar: `PUENTE_PEERS="nombre=http://direccion:4517"`.

## Agentes que nombran su conversación y lanzan ayudantes

Además del canal, cada agente (de Claude Code o de Codex) tiene cuatro herramientas de Puente:

| Herramienta | Qué hace |
| --- | --- |
| `set_title` | Le pone nombre a su conversación en cuanto entiende la tarea, en vez de quedarse con tu primer mensaje. Si tú la renombras, tu nombre se queda |
| `spawn_agent` | Lanza otro agente en el mismo proyecto con una tarea, y lo deja en el tablero |
| `agent_message` | Le escribe a un agente que él mismo lanzó |
| `agents_wait` | Espera a que los suyos terminen y lee lo que contestaron |

Los límites están en el servidor, no en las instrucciones del agente:

- Un ayudante no puede lanzar ayudantes: un solo nivel.
- Un agente tiene a lo más 3 ayudantes trabajando a la vez y 8 en toda su conversación; un proyecto, a lo más 6 agentes trabajando a la vez.
- El ayudante nunca hereda el modo de permisos. Uno de Claude Code empieza en «Pedir permiso»; puedes cambiárselo tú.
- Cuando un agente de Claude Code quiere lanzar uno, lo ves en una tarjeta con la tarea completa y lo apruebas o no. Un agente de Codex no puede mostrarte tarjetas, así que solo puede lanzar ayudantes de Claude Code, que te preguntan antes de actuar.
- Un ayudante de Codex edita sin preguntar, así que solo se lanza cuando viste la petición en una tarjeta.
- Un agente solo le escribe a los que él lanzó, y no mientras esperan una respuesta tuya. Nadie aprueba por ti.
- Cada ayudante es un agente normal: tiene su conversación, su costo, respeta el canal y el bloqueo de archivos, y lo puedes interrumpir.

## MCP: que otros agentes le manden trabajo a los tuyos

Puente incluye un servidor MCP por HTTP para que Hermes u otro agente de la misma máquina use a tus agentes. Viene apagado; se enciende desde el botón del enchufe en la barra lateral, que muestra la dirección, el token y la configuración lista para copiar.

Herramientas que ofrece:

| Herramienta | Qué hace |
| --- | --- |
| `list_projects` | Lista los proyectos |
| `list_agents` | Lista los agentes con su estado |
| `start_agent` | Lanza un agente de Claude Code en un proyecto con su primera instrucción |
| `send_message` | Le escribe a un agente |
| `get_agent` | Lee su estado, su última respuesta y lo que tiene pendiente |

Lo que no puede hacer, a propósito: aprobar un permiso, responder una pregunta de un agente, ni cambiar el modo de permisos. Eso solo se hace en la interfaz. Sin ese límite, un mensaje de Telegram a Hermes podría terminar aprobando comandos en tu máquina. En concreto:

- Los agentes de Claude Code que lanza empiezan siempre en «Pedir permiso», sin heredar el modo de otro agente.
- No lanza agentes de Codex. Codex no puede pedir permiso: edita archivos y corre comandos por su cuenta, así que solo los creas tú, en la interfaz.
- Mientras un agente espera una aprobación o una respuesta tuya, no acepta mensajes por MCP.
- Un agente en un modo que actúa sin preguntar («Sin permisos», «Automático» en Claude Code, Codex con acceso total) no recibe mensajes por MCP: nadie aprobaría lo que el mensaje le haga hacer.
- Los mensajes que empiezan con `/` se rechazan, porque un comando de Claude Code puede traer herramientas ya aprobadas.
- En la conversación, lo que llegó por MCP aparece marcado como «Escrito por otro agente, vía MCP», y el panel lista las llamadas recientes (también en `~/.puente/mcp.log`).

El servidor vive en `/mcp` con su propio token (`Authorization: Bearer …`, guardado en `~/.puente/mcp.json`), porque un cliente MCP no es un navegador: no trae la cookie ni manda `Origin`. Una petición que sí traiga un `Origin` ajeno se rechaza.

**Hermes** se conecta agregando esto a su `config.yaml` (se abre con `hermes config edit`) y reiniciando su gateway:

```yaml
mcp_servers:
  puente:
    url: "http://127.0.0.1:4517/mcp"
    headers:
      Authorization: "Bearer <token>"
```

**Grok Bot** no se puede conectar igual. Sus Bots corren en la nube de xAI y, según su documentación, no alcanzan tu máquina ni tu tailnet: «Route traffic through this computer» solo enruta tráfico web y no abre tu red privada al Bot; lo único documentado para redes privadas es de plan Enterprise. Queda un camino sin probar: con «Execution on this computer» en «Always allow», el Bot ejecuta comandos en tu PC, y desde ahí puede llamar a Puente con el comando que muestra el panel.

## Avisos en el teléfono

Puente te avisa cuando un agente te necesita (un permiso, una pregunta, un plan), cuando termina y cuando se detiene con un error, aunque tengas Puente cerrado en ese dispositivo. Al tocar el aviso se abre en ese agente.

1. Abre Puente en el teléfono por la dirección HTTPS de tu tailnet.
2. En iPhone y iPad, primero agrégalo a la pantalla de inicio (Compartir → Agregar a inicio) y ábrelo desde ese icono; Safari solo permite avisos a las apps instaladas así. En Android basta con el navegador.
3. Toca la campana de la barra lateral y acepta el permiso. Llega un aviso de prueba al momento.

Cada dispositivo se activa por separado, y uno que está mostrando Puente no recibe el aviso de lo que ya tiene en pantalla. El mensaje viaja cifrado de tu máquina al dispositivo: el servicio de avisos del navegador (Apple, Google o Mozilla) lo entrega sin poder leerlo. Las llaves y los dispositivos suscritos se guardan en `~/.puente/push.json`.

## Dejarlo siempre encendido

Con pm2, que funciona igual en macOS, Linux y Windows:

```bash
npm install -g pm2
pm2 start server/index.mjs --name puente
pm2 save
pm2 startup
```

En Linux con systemd, un servicio de usuario en `~/.config/systemd/user/puente.service`:

```ini
[Unit]
Description=Puente

[Service]
WorkingDirectory=%h/puente
ExecStart=/usr/bin/env node server/index.mjs
Restart=on-failure

[Install]
WantedBy=default.target
```

Córrelo con tu usuario habitual. Los agentes usan las cuentas que configuraste y los permisos de archivos de ese usuario.

## Preparar una PC con Windows como anfitrión

Puente puede vivir en una PC con Windows que se queda siempre encendida, y manejarse desde otra computadora o desde el teléfono. Esto la deja lista. **Nada de esta sección se ha ejecutado en Windows todavía**: el script pasó una revisión de sintaxis, no una prueba real, así que córrelo primero con `-DryRun`.

**1. Instala lo que el script no instala.** Node.js 20 o más nuevo, Git y Tailscale (con sesión iniciada y HTTPS activado en el tailnet). Configura un proveedor en la PC según la sección [Cuentas de agentes](#cuentas-de-agentes).

**2. Pon Puente en la PC.** Clona el repositorio y, dentro de él:

```powershell
npm install
npm run dist     # deja el instalador de la app en release\
```

Instala la app con ese instalador. Si prefieres no instalarla, `npm run build` basta: el script hace que Puente corra como servidor.

**3. Corre el script** en una consola de PowerShell abierta como administrador, con el usuario que va a usar la PC:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1 -DryRun   # dice qué haría
powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1           # lo hace
```

Cada paso revisa primero cómo está la máquina y solo cambia lo que falta, así que se puede repetir. Al final lista lo que quedó por resolver a mano.

| Paso | Qué deja listo |
| --- | --- |
| Energía | La PC no se suspende ni hiberna estando conectada, y al despertar no pide contraseña |
| Sesión | Sin protector de pantalla, sin bloqueo dinámico; avisa si una política bloquea por inactividad, si Windows no inicia sesión solo y si no hay monitor |
| Puente | Tarea programada «Puente» que lo abre al iniciar sesión, sin privilegios de administrador, y lo reinicia si se cae |
| Tailscale | Modo desatendido (sigue conectado sin nadie con sesión) y `tailscale serve --bg 4517` |
| Claude Code | Solo revisa que haya sesión iniciada |
| Pantalla remota | Instala UltraVNC con winget, lo registra como servicio, lo limita a conexiones de la propia PC, le pone una contraseña al azar y la guarda en Puente; además bloquea el puerto 5900 en el cortafuegos |
| Hermes | Activa su servidor API con una llave nueva, registra y reinicia su gateway, e instala su control de pantalla |

Opciones: `-NoScreen`, `-NoHermes`, `-Port`, `-Path`, y `-ConnectHermes`, que enciende el MCP de Puente y agrega la conexión al `config.yaml` de Hermes (si ese archivo ya tiene `mcp_servers`, no lo toca y te dice qué pegar). Los nombres anteriores en español (`-Simular`, `-SinPantalla`, `-SinHermes`, `-Puerto`, `-Ruta`, `-ConectarHermes`) siguen funcionando como alias.

**4. Lo que hay que hacer a mano.**

- **Que Windows inicie sesión solo.** Sin esto, tras un reinicio (por ejemplo una actualización) la PC se queda en la pantalla de inicio y Puente no arranca. Se configura con [Autologon de Sysinternals](https://learn.microsoft.com/sysinternals/downloads/autologon), que pide tu contraseña y la guarda cifrada; el script no la toca. Mientras no esté, la pestaña «Pantalla» sirve para iniciar sesión a distancia, porque UltraVNC corre como servicio.
- **Si la PC no tiene monitor.** Windows no dibuja el escritorio sin una pantalla, y tanto la pantalla remota como el control de pantalla de los agentes ven negro. Lo más simple es un adaptador HDMI fantasma. La alternativa es una pantalla virtual; UltraVNC trae una (`winvnc.exe -installdriver`), que no hemos probado.
- **Que encienda sola tras un corte de luz.** Es una opción del BIOS, normalmente «Restore on AC power loss».
- **El control de pantalla de Hermes.** El script lo instala (`hermes computer-use install`), pero activarlo para todas sus sesiones es agregar `computer_use` a sus toolsets, con `hermes tools` o `hermes config edit`. Dos límites de Hermes, según su documentación: no puede manejar ventanas de administrador a menos que él mismo corra como administrador, y ese toolset no está disponible por su servidor API, que es por donde le habla Puente. Para pedirle algo que use la pantalla, háblale por Telegram.
- **Grok Bot.** Para que ejecute comandos en la PC, en su app: Settings → Computer → Your computer → «Execution on this computer» → «Always allow». Que controle la pantalla de tu propia PC no está documentado.

## Idioma

La interfaz está disponible en inglés y en español. La primera vez sigue el idioma del navegador; se cambia con el botón de idioma de la barra lateral, junto al del tema, y la elección se guarda en ese navegador. Lo que dice el propio servidor (errores, avisos, notas a los agentes) sigue el idioma de la última interfaz que se conectó, o se fija con la variable de entorno `PUENTE_LANG` (`en` o `es`).

## Configuración

| Variable | Por defecto | Para qué |
| --- | --- | --- |
| `PUENTE_PORT` | `4517` | Puerto |
| `PUENTE_HOST` | `127.0.0.1` | Interfaz donde escucha |
| `PUENTE_TOKEN` | vacío | Token de acceso. Obligatorio cuando `PUENTE_HOST` no es loopback: sin él Puente no arranca. También un segundo candado si compartes tu tailnet |
| `PUENTE_ALLOWED_HOSTS` | vacío | Nombres de host extra a los que Puente responde, separados por comas, exactamente como se escriben (para un proxy inverso tuyo, por ejemplo) |
| `PUENTE_HOME` | `~/.puente` | Dónde guarda su estado |
| `PUENTE_IDLE_MINUTES` | `30` | Minutos sin uso antes de apagar el proceso de un agente |
| `PUENTE_CLAUDE_BIN` | se busca solo | Ruta del ejecutable `claude` (Claude Code) si no está en su lugar habitual |
| `PUENTE_CODEX_BIN` | se busca solo | Ruta del ejecutable `codex` si no está en su lugar habitual |
| `PUENTE_HERMES_BIN` | se busca solo | Ruta del ejecutable `hermes` si no está en su lugar habitual |
| `PUENTE_AGY_BIN` | se busca solo | Ruta del ejecutable `agy` (Antigravity CLI) si no está en su lugar habitual |
| `PUENTE_DRY_RUN` | vacío | Con `1`, reiniciar, suspender y abrir enlaces hacen todo menos ejecutarse: solo se anotan en la salida del servidor. Para probar sin consecuencias |
| `PUENTE_VNC_PORT` | `5900` | Puerto del servidor VNC de esta máquina para la pestaña «Pantalla» |
| `PUENTE_UPLOAD_MAX_MB` | `8192` | Tamaño máximo de un archivo subido desde «Máquina» |
| `PUENTE_PUSH_CONTACT` | `mailto:notifications@example.com` | Contacto que se envía a los servicios de avisos; pon un `mailto:` tuyo si alguno lo exige |
| `PUENTE_LANG` | vacío | Fija el idioma de lo que dice el servidor, `en` o `es`; vacío, sigue el de la última interfaz que se conectó |

## Cómo funciona

La app de escritorio (`electron/`) es una ventana sobre el mismo servidor. El servidor (`server/`) usa el Claude Agent SDK, que arranca un proceso de Claude Code por agente con tu configuración de siempre: `CLAUDE.md`, skills, hooks, servidores MCP y reglas de permisos. La interfaz (`web/`) habla con el servidor por un WebSocket.

Puente guarda en `~/.puente` la lista de workspaces, proyectos y agentes, una copia de cada conversación para mostrarla y la bitácora de cada proyecto (`history/`). Las sesiones reales siguen viviendo en `~/.claude`, así que nada se pierde si borras un agente de Puente. Un agente sin uso apaga su proceso y se reanuda solo cuando le escribes. La carpeta se crea solo para tu usuario (modo 700, sus archivos 600, en macOS y Linux), y una que una versión anterior dejó abierta se cierra al arrancar; los worktrees que hay dentro son copias de tus repositorios y conservan sus propios modos. Cada guardado de `state.json` y de un canal conserva la versión que reemplaza como `.bak`. Si uno de esos archivos existe y no se puede leer, nunca se toma por vacío: Puente conserva el original como `<nombre>.corrupt-<fecha>`, usa el `.bak` cuando es válido, y te dice en Resumen qué pasó.

El costo que se muestra es el que reporta Claude Code para la sesión. Con un plan de suscripción es el equivalente en precio de API, no un cargo aparte.

## Seguridad

Quien abre Puente puede ejecutar comandos en esa máquina con tu usuario: a través de los agentes y, de forma directa, con la terminal y los archivos de «Máquina». Por eso:

- **Los nombres a los que responde.** Solo `localhost`, el nombre de la máquina, el nombre exacto y las direcciones que Tailscale le da a esta máquina, y los hosts que pongas en `PUENTE_ALLOWED_HOSTS`. No cualquier nombre que termine en `.ts.net`: eso es cualquier tailnet que exista. Puente le pregunta a Tailscale quién es esta máquina y vuelve a preguntar cuando no reconoce un nombre que podría ser el suyo, así que arrancar Puente antes que Tailscale no requiere reiniciar; mientras Tailscale no haya contestado, los nombres de tailnet se rechazan.
- **Las páginas de las que acepta órdenes.** Solo la página que él mismo sirvió: en el socket de la consola, en el de la pantalla y en toda petición que cambia algo, el origen de la página tiene que ser el mismo host y puerto al que iba dirigida la petición. Una página de la tailnet de otra persona, u otra app web en otro puerto de esta misma máquina, se rechaza. En desarrollo la página viene de Vite en el puerto 5173, y ese único origen se permite solo cuando el servidor lo arrancó `npm run dev`.
- **Escuchar más allá de esta máquina requiere token.** Con `PUENTE_HOST` en algo que no sea loopback y sin `PUENTE_TOKEN`, Puente no arranca.
- **Una petición mal formada se contesta; no se obedece y no tumba nada.** Una línea de petición que no es una URL, una ruta mal codificada o un cuerpo que no es JSON reciben un 400, y el servidor sigue corriendo.
- **Su carpeta es solo tuya.** `~/.puente` guarda tus conversaciones, el token del MCP y, si la guardaste, la contraseña de la pantalla: solo la puede leer tu usuario.
- No lo publiques a internet. Tailscale Funnel no es para esto.
- Cualquier dispositivo de tu tailnet que pueda llegar a esta máquina puede abrir Puente. Si compartes el tailnet con más gente, limita el acceso con las ACL de Tailscale o ponle `PUENTE_TOKEN`.
- Puente solo se deja mostrar dentro de otra página si esa página es otro Puente de tu mismo tailnet o la app de escritorio de quien lo mira. Una página cualquiera no puede enmarcarlo para robarte clics.
- La pestaña «Pantalla» solo se conecta al servidor VNC de la propia máquina, nunca a otra dirección. Si guardas su contraseña para no escribirla en cada dispositivo, queda en `~/.puente/screen.json`; el usuario y la contraseña de una cuenta (lo que pide macOS) nunca se guardan.
- Reiniciar y suspender la máquina solo se ejecutan con una confirmación que lleva el nombre del equipo.
- El modo «Sin permisos» pide confirmación y nunca se hereda a agentes nuevos.
- **La configuración propia de una carpeta espera tu sí.** Un repositorio puede traer hooks y servidores MCP que ejecutan programas en cuanto arranca un agente, antes de cualquier tarjeta de permiso. Cuando agregas o clonas una carpeta, Puente te pregunta si confías en ella. Mientras no digas que sí, Claude Code arranca sin el `CLAUDE.md`, los ajustes, los hooks y los servidores MCP de la carpeta, y Antigravity, que no puede dejarlos fuera, no arranca. Codex no corre los hooks de una carpeta en la que no confía. Las carpetas que creas en Puente, y las que ya tenías antes de que Puente preguntara, cuentan como de confianza. La confianza se da solo en la interfaz.
- Confiar en una carpeta se refiere a lo que ejecuta por sí sola. El agente igual lee sus archivos, y un archivo puede intentar convencerlo de algo: con código que no conoces, deja al agente en «Pedir permiso» y lee lo que apruebas.
- **Las imágenes de una respuesta son enlaces.** Cargar una de otro servidor le entregaría lo que lleve su dirección, así que la página solo carga imágenes del propio Puente.

## Desarrollo

```bash
npm run dev
```

Levanta el servidor con recarga y Vite en `http://localhost:5173`. `npm run icons` vuelve a dibujar los íconos a partir de la marca.

Los textos del código se escriben en inglés con `t('…')` y su español vive en `web/src/i18n/es/` y `server/i18n/`; `npm run i18n` revisa que cada texto tenga su español y que no haya español escrito directo en el código. `npm test` corre las pruebas. `npm run test:coverage` mide los módulos que cuidan el acceso, el estado guardado y los archivos reservados (`server/access.mjs`, `safefile.mjs`, `store.mjs`, `channel.mjs`, `guard.mjs`, `codex-guard.mjs`) y el AI Micro, y falla por debajo de 80% de líneas o 75% de ramas; `npm run test:mutation` cambia ese código un pedazo a la vez y falla si se detecta menos del 70% de los cambios. Cada escenario de `docs/*.feature` tiene una prueba con el mismo nombre en `test/`. Las pruebas no necesitan cuenta: Codex corre contra un sustituto local de su modelo, y a Antigravity lo sustituye un programa que habla su protocolo (`test/helpers/`). `npm run test:fast` corre solo lo que no necesita servidor, en cerca de un segundo. Las mismas revisiones corren en GitHub Actions en macOS, Linux y Windows (`.github/workflows/ci.yml`).

## Créditos

- Diseño de interfaz siguiendo [unslop](https://github.com/heydamir/unslop) de Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), CC BY 4.0.
- Ilustración de bienvenida construida con el kit de [Stageshow](https://github.com/benjitaylor/skills/tree/main/stageshow) de Benji Taylor, MIT. El kit está copiado en `web/src/stageshow` con su licencia.
- Efectos de [Libraries.dev](https://libraries.dev) de Jakub Antalik, MIT. Cada librería se usa en un solo lugar, y todas siguen el tema de Puente y la preferencia de movimiento reducido:

  | Librería | Dónde está en Puente |
  | --- | --- |
  | `thinking-orbs` | El orbe de «pensando» y de carga, en toda la app; el de cada agente lleva el color de su cara |
  | `border-beam` | El borde que respira en la tarjeta de un permiso o una pregunta que te espera, y la línea que recorre la caja de Hermes mientras contesta |
  | `voice-glow` | El resplandor al pie de la caja de escritura sube con el texto. Mientras el agente piensa o usa una herramienta, Puente concentra el brillo en un haz que va de lado a lado. Codex usa el estilo de píxeles de la librería |
  | `metal-fx` | El aro de metal del botón de enviar cuando hay algo que mandar; cede bajo el cursor |
  | `liquid-gooey` | El marcador líquido de las pestañas (Máquina, Hermes, historial, agregar proyecto) |
  | `bot-avatars` | La cara de cada agente, y la de Hermes y Grok Bot |
  | `img-fx` | El mosaico mientras conecta la pantalla remota |
  | `voice-ring` | El anillo mientras se abre el Puente de otra máquina |
  | `distortion-waves` | La onda que descubre el Puente de la otra máquina cuando termina de cargar |

  Los envoltorios están en `web/src/fx.tsx`. Puente no usa el micrófono: `voice-glow` y `voice-ring` se mueven con la actividad del agente, no con una voz.

- **La cara de cada agente** se sortea al crearlo y ya no cambia: forma (18), color, ojos o boca, peluche o plástico, largo y rizo del pelo, sombrero (boina, gorro, cono de fiesta o corona), lentes, audífonos y moño, con su color. Dentro de un proyecto se evita repetir la forma mientras queden libres. Lo que hace el agente se ve en cómo se mueve: brinca mientras trabaja, brinca seguido si te espera, se duerme si se detuvo por un error; y una marca junto a la cara dice si te pregunta algo (`?`), si falló (`!`) o si terminó (`✓`). El sorteo está en `server/avatars.mjs`. Los agentes que no tenían una de estas caras la reciben la primera vez que arranca esta versión.

- [Avisos de terceros](THIRD_PARTY_NOTICES.md).

## Licencia

El código de Puente se publica bajo la [licencia MIT](LICENSE). Los componentes de terceros conservan la suya: el resumen está en los [avisos de terceros](THIRD_PARTY_NOTICES.md) y, al compilar, `dist/THIRD_PARTY_LICENSES.txt` reúne el texto de la licencia de cada paquete que va en la app.

Puente es un proyecto independiente. No está afiliado a Anthropic, OpenAI ni Google, ni cuenta con su respaldo. Claude y Claude Code son marcas de Anthropic; Codex y ChatGPT, de OpenAI; Antigravity y Gemini, de Google. Cada persona usa esos servicios con su propia cuenta y bajo las condiciones de cada proveedor.

## Carpetas sincronizadas con la nube

Si un proyecto vive en una carpeta que iCloud, Dropbox o similares sincronizan y dejan «solo en la nube», git y las herramientas de desarrollo pueden tardar minutos en leer archivos. Puente no se bloquea por eso: sus consultas de git tienen límite de tiempo y no se acumulan, pero el proyecto aparecerá sin rama ni conteo de cambios. Para trabajar con fluidez, ten los repos en una carpeta que no se sincronice.
