// The AI Micro (server/micro) and the desktop shell (electron).
export default {
  // server/micro/config.mjs
  'root@@config': 'raíz',
  'micro.json is not valid: {issues}': 'micro.json no es válido: {issues}',
  'The key set to "{ref}" stays empty: no project has that id, name or folder.': 'La tecla con "{ref}" queda vacía: no hay un proyecto con ese id, nombre o carpeta.',
  'micro.json is not valid JSON: {error}': 'micro.json no es JSON válido: {error}',

  // server/micro/index.mjs
  'minimal': 'mínimo',
  'low': 'bajo',
  'medium': 'medio',
  'high': 'alto',
  'extra high': 'muy alto',
  'max': 'máximo',
  'Open an agent to change its effort': 'Abre un agente para cambiar su effort',
  'This model has no effort levels': 'Este modelo no tiene niveles de effort',
  'Effort: {name} (the lowest)': 'Effort: {name} (el mínimo)',
  'Effort: {name} (the highest)': 'Effort: {name} (el máximo)',
  'Effort: {name}': 'Effort: {name}',

  // server/micro/start.mjs
  'micro.json is not valid JSON: fix it before assigning keys.': 'micro.json no es JSON válido: corrígelo antes de asignar teclas.',
  'The AI Micro key must be between 1 and 6.': 'La tecla del micro va de la 1 a la 6.',
  'That project does not exist.': 'Ese proyecto no existe.',

  // electron/main.mjs
  'Port {port} is in use by another app. Close it or set PUENTE_PORT to a different port.': 'El puerto {port} está ocupado por otra aplicación. Ciérrala o define PUENTE_PORT con otro puerto.',
  '{n} agent working': '{n} agente trabajando',
  '{n} agents working': '{n} agentes trabajando',
  '{n} needs your attention': '{n} pide tu atención',
  '{n} need your attention': '{n} piden tu atención',
  'No active agents': 'Sin agentes activos',
  'Open Puente': 'Abrir Puente',
  'Open at login': 'Abrir al iniciar sesión',
  'Quit Puente': 'Salir de Puente',
  'Open Puente on this machine to sign in.': 'Abre Puente en esta máquina para iniciar sesión.',
  'Agents are working': 'Hay agentes trabajando',
  'If you quit, they stop. Their conversations are kept and you can continue them later.': 'Si sales, se detienen. Sus conversaciones se conservan y puedes continuarlas después.',
  'Quit': 'Salir',
  'Cancel': 'Cancelar',
};
