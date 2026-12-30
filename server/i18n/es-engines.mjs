export default {
  'Antigravity runs the hooks and MCP servers a folder brings without asking, so it does not start in one you have not trusted. If you know where this folder comes from, press "Trust this folder" and send your message again.': 'Antigravity ejecuta sin preguntar los hooks y servidores MCP que trae una carpeta, así que no arranca en una en la que no has confiado. Si sabes de dónde viene esta carpeta, presiona «Confiar en esta carpeta» y manda tu mensaje otra vez.',
  // agents.mjs
  '… {n} more characters': '… {n} caracteres más',
  '[image]': '[imagen]',
  "This agent's project no longer exists": 'El proyecto de este agente ya no existe',
  'The Claude Code process ended with an error: {error}': 'El proceso de Claude Code terminó con un error: {error}',
  'The process closed': 'El proceso se cerró',
  'There is no conversation to compact yet': 'Todavía no hay conversación que compactar',
  'Attached image': 'Imagen adjunta',
  'Interrupted': 'Interrumpido',
  'Could not change the model: {error}': 'No se pudo cambiar el modelo: {error}',
  'Could not change the effort: {error}': 'No se pudo cambiar el effort: {error}',
  'Interrupt the agent before turning on bypass permissions mode': 'Interrumpe al agente antes de activar el modo sin permisos',
  'Could not change the mode: {error}': 'No se pudo cambiar el modo: {error}',
  'Could not compact: {error}': 'No se pudo compactar: {error}',
  'Could not compact: unknown error': 'No se pudo compactar: error desconocido',
  'Context compacted · {before} → {after} tokens': 'Contexto compactado · {before} → {after} tokens',
  'Context compacted · {before} tokens': 'Contexto compactado · {before} tokens',
  'Retrying the request ({attempt})': 'Reintentando la solicitud ({attempt})',
  'Model error: {error}': 'Error del modelo: {error}',
  'Model changed to {model}': 'Modelo cambiado a {model}',
  'Stopped because you denied the action': 'Detenido porque rechazaste la acción',
  'Reached the maximum number of turns': 'Se alcanzó el máximo de turnos',
  'Untitled': 'Sin título',
  'Session resumed from Claude Code': 'Sesión reanudada desde Claude Code',

  // antigravity.mjs
  'Antigravity closed (code {code})': 'Antigravity se cerró (código {code})',
  'Antigravity is not running': 'Antigravity no está corriendo',
  'tool': 'herramienta',
  'Antigravity CLI is not installed on this machine. Install it from antigravity.google and sign in by running: agy':
    'Antigravity CLI no está instalado en esta máquina. Instálalo desde antigravity.google e inicia sesión corriendo: agy',
  'Antigravity no longer has this conversation saved, so it does not remember what came before. It continues in a new one.':
    'Antigravity ya no tiene guardada esta conversación, así que no recuerda lo anterior. Sigue en una nueva.',
  'Antigravity did not accept the model "{value}": {error}. It keeps the one it had.': 'Antigravity no aceptó el modelo «{value}»: {error}. Sigue con el que tenía.',
  'Antigravity did not accept the mode "{value}": {error}. It keeps the one it had.': 'Antigravity no aceptó el modo «{value}»: {error}. Sigue con el que tenía.',
  'Antigravity did not accept the reasoning level "{value}": {error}. It keeps the one it had.': 'Antigravity no aceptó el nivel de razonamiento «{value}»: {error}. Sigue con el que tenía.',
  'Antigravity refused to go on with this turn': 'Antigravity se negó a seguir con este turno',
  'Antigravity cut the turn short at its own limit. Tell it to continue if needed.': 'Antigravity cortó el turno por su propio límite. Dile que continúe si hace falta.',
  'Antigravity is not signed in on this machine. Sign in by running in a terminal: agy ({error})': 'Antigravity no tiene sesión en esta máquina. Inicia sesión corriendo en una terminal: agy ({error})',
  'Antigravity ended with an error: {error}': 'Antigravity terminó con un error: {error}',
  'Did not finish': 'No terminó',
  'Puente did not let Antigravity change {file}: another agent holds it.': 'Puente no dejó a Antigravity cambiar {file}: otro agente lo tiene.',
  'Puente did not let Antigravity change {file}: it could not check whether another agent holds it.': 'Puente no dejó a Antigravity cambiar {file}: no pudo revisar si otro agente lo tiene.',

  // codex.mjs
  'Codex is not installed on this machine. Install it and sign in with: codex login': 'Codex no está instalado en esta máquina. Instálalo e inicia sesión con: codex login',
  'Codex compacts its context on its own; there is nothing to compact by hand here': 'Codex compacta su contexto solo; aquí no hay nada que compactar a mano',
  'Codex is not signed in on this machine. Sign in with: codex login ({error})': 'Codex no tiene sesión en esta máquina. Inicia sesión con: codex login ({error})',
  'Codex ended with an error: {error}': 'Codex terminó con un error: {error}',
  'Codex could not finish the turn': 'Codex no pudo terminar el turno',

  // claude.mjs
  'Claude Code is not installed on this machine. Install it (https://code.claude.com/docs/en/setup) or set its path with PUENTE_CLAUDE_BIN.':
    'Claude Code no está instalado en esta máquina. Instálalo (https://code.claude.com/docs/en/setup) o indica su ruta con PUENTE_CLAUDE_BIN.',

  // history.mjs
  '**Request:** {prompt}': '**Pedido:** {prompt}',
  '**Result:** {summary}': '**Resultado:** {summary}',
  'It was interrupted before finishing.': 'Se interrumpió antes de terminar.',
  'It ended with an error.': 'Terminó con un error.',
  '- Files: {files}': '- Archivos: {files}',
  'Log': 'Bitácora',
  'Compacting the context': 'Compactando el contexto',
  'Interrupting': 'Interrumpiendo',
  'Puente did not let Antigravity run a command that writes to a file another agent holds: {command}': 'Puente no dejó a Antigravity correr un comando que escribe en un archivo que otro agente tiene reservado: {command}',
  'This Antigravity does not take the tools Puente offers, so this agent cannot claim files or write on the channel itself. It is still told what others hold at the start of each turn, and Puente still stops it from changing a file another agent holds.': 'Este Antigravity no acepta las herramientas que Puente ofrece, así que este agente no puede reservar archivos ni escribir en el canal por su cuenta. Sí se le dice qué tienen los demás al empezar cada turno, y Puente sí le impide cambiar un archivo que otro agente tiene reservado.',
  "Antigravity changed {file} without asking: its own permission rules allow it. Puente cannot stop such a change before it happens, and will say so afterwards when the file is another agent's.": 'Antigravity cambió {file} sin preguntar: sus propias reglas de permisos lo permiten. Puente no puede detener un cambio así antes de que ocurra, y lo va a avisar después cuando el archivo sea de otro agente.',
  'This Codex cannot be stopped before it changes a file another agent holds ({why}). Puente will still say so afterwards.': 'A este Codex no se le puede detener antes de que cambie un archivo que otro agente tiene reservado ({why}). Puente lo va a avisar después.',
  'Main': 'Principal',
  'What the agents did in this project, turn by turn. Puente writes it.': 'Lo que hicieron los agentes en este proyecto, turno por turno. La escribe Puente.',
};
