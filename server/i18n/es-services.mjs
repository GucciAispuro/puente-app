// Spanish for what surrounds the agents: tailnet access, the other agents on the
// machine, the glasses, notifications, the machine itself, updates, files,
// terminals, accounts and GitHub.
export default {
  // extras.mjs
  'Tailscale is not installed on this machine': 'Tailscale no está instalado en esta máquina',
  'Tailscale is off. Turn it on and try again': 'Tailscale está apagado. Enciéndelo y vuelve a intentar',
  'The HTTPS ports of Tailscale Serve are already taken by other services': 'Los puertos HTTPS de Tailscale Serve ya están ocupados por otros servicios',
  'Tailscale Serve could not be turned on': 'Tailscale Serve no pudo activarse',
  'new file, {size} bytes': 'archivo nuevo, {size} bytes',
  'binary file': 'archivo binario',
  'Could not open the folder': 'No se pudo abrir la carpeta',
  'Could not open the terminal': 'No se pudo abrir la terminal',
  'No terminal was found': 'No se encontró una terminal',
  'Could not find Cursor, VS Code or Zed on this machine': 'No se encontró Cursor, VS Code ni Zed en esta máquina',
  'Unknown target': 'Destino desconocido',
  'file': 'archivo',

  // external.mjs
  'Unknown action': 'Acción desconocida',
  'Hermes is not installed on this machine': 'Hermes no está instalado en esta máquina',
  'hermes gateway {action} failed': 'hermes gateway {action} falló',
  'Could not read the logs': 'No se pudieron leer los registros',
  'Hermes has no model configured, so it cannot answer. In a terminal on this machine run "hermes model", choose a provider and sign in or paste its key, then write to it again. The steps are in "Status".':
    'Hermes no tiene un modelo configurado, así que no puede contestar. En una terminal de esta máquina corre «hermes model», elige un proveedor e inicia sesión o pega su llave, y vuelve a escribirle. En «Estado» están los pasos.',
  'Write a message': 'Escribe un mensaje',
  'Hermes is still answering the previous message': 'Hermes todavía está contestando el mensaje anterior',
  'Sending images to Hermes needs its API server running. "Status" says how to turn it on.': 'Para mandarle imágenes a Hermes hace falta su servidor API activo. En «Estado» dice cómo activarlo.',
  'Image attached to this message': 'Imagen adjunta en este mensaje',
  '{n} images attached to this message': '{n} imágenes adjuntas en este mensaje',
  'Hermes rejected the key of its API server (API_SERVER_KEY)': 'Hermes rechazó la llave de su servidor API (API_SERVER_KEY)',
  'The Hermes API server answered {status}: {detail}': 'El servidor API de Hermes respondió {status}: {detail}',
  'The Hermes API server answered {status}': 'El servidor API de Hermes respondió {status}',
  'it did not say why': 'no dijo por qué',
  'Hermes returned no text': 'Hermes no devolvió texto',
  'Hermes could not answer: its log says "{line}". The details are in "Logs".': 'Hermes no pudo contestar: su registro dice «{line}». En «Registros» está el detalle.',
  'Hermes could not answer: {reason}. The details are in "Logs".': 'Hermes no pudo contestar: {reason}. En «Registros» está el detalle.',
  'Hermes finished without writing anything; its log says "{line}". "Logs" shows what it did with the message.': 'Hermes terminó sin escribir nada; su registro dice «{line}». En «Registros» está lo que hizo con el mensaje.',
  'Hermes finished without writing anything. "Logs" shows what it did with the message.': 'Hermes terminó sin escribir nada. En «Registros» está lo que hizo con el mensaje.',
  'The answer from Hermes was cut off: {reason}': 'Se cortó la respuesta de Hermes: {reason}',
  'That does not look like a Bot ID': 'Ese no parece un ID de Bot',
  'The Grok Bot link takes up to 1,000 characters': 'El enlace de Grok Bot admite hasta 1,000 caracteres',
  'Grok Bot is not installed on this machine': 'Grok Bot no está instalado en esta máquina',
  'Could not open Grok Bot': 'No se pudo abrir Grok Bot',

  // glasses.mjs
  'Something is waiting for your approval in Puente: {what}': 'Hay algo esperando tu aprobación en Puente: {what}',
  'I need your approval in Puente to continue: {what}': 'Necesito tu aprobación en Puente para seguir: {what}',
  'I am still working on that. Ask me again in a moment.': 'Sigo trabajando en eso. Pregúntame de nuevo en un momento.',
  'I could not answer: {error}': 'No pude contestar: {error}',
  'I finished, but I have nothing to say.': 'Terminé, pero no tengo nada que decir.',
  'Puente could not handle this: {error}': 'Puente no pudo atender esto: {error}',

  // push.mjs
  'Invalid subscription': 'Suscripción inválida',

  // machine.mjs
  'Disk': 'Disco',
  'Restart requested from Puente': 'Reinicio pedido desde Puente',
  'This machine does not support that action': 'Esta máquina no admite esa acción',
  'The action was not confirmed': 'Falta confirmar la acción',

  // update.mjs
  'This is the desktop app. It is updated by installing a new version of the app.': 'Esta es la app de escritorio. Se actualiza instalando una versión nueva de la app.',
  'This Puente does not run from a git repository.': 'Este Puente no corre desde un repositorio de git.',
  '{step}: did not finish in {minutes} minutes': '{step}: no terminó en {minutes} minutos',
  '{step} failed (code {code})': '{step} falló (código {code})',
  'Restarting Puente': 'Reiniciando Puente',
  'An update is already in progress': 'Ya hay una actualización en marcha',
  'Pull the changes': 'Bajar los cambios',
  'Install dependencies': 'Instalar dependencias',
  'Build the interface': 'Compilar la interfaz',
  'Dry run: Puente would restart here.': 'En seco: aquí se reiniciaría Puente.',

  // files.mjs
  'That no longer exists on this machine': 'Eso ya no existe en esta máquina',
  'No permission to do that there': 'Sin permiso para hacer eso ahí',
  'No space left on the disk': 'No queda espacio en el disco',
  'Something with that name already exists there': 'Ya existe algo con ese nombre ahí',
  'Could not open that folder': 'No se pudo abrir esa carpeta',
  'That file name will not work': 'Ese nombre de archivo no sirve',
  'The destination folder does not exist': 'La carpeta de destino no existe',
  'The file is over the maximum upload size': 'El archivo pasa del tamaño máximo para subir',
  'Too many files with that name already exist': 'Ya existen demasiados archivos con ese nombre',
  'The upload was cut off before it finished': 'La subida se cortó antes de terminar',
  'That name will not work for a folder': 'Ese nombre no sirve para una carpeta',
  'Could not create the folder': 'No se pudo crear la carpeta',

  // terminal.mjs
  'The terminal is not available on this machine: {error}': 'La terminal no está disponible en esta máquina: {error}',
  '{n} terminals are already open. Close one': 'Ya hay {n} terminales abiertas. Cierra alguna',
  'Could not open {name}: {error}': 'No se pudo abrir {name}: {error}',

  // subscriptions.mjs
  'Unknown provider.': 'Proveedor desconocido.',
  'A sign-in is already in progress.': 'Ya hay un inicio de sesión en curso.',
  'Sign in with the command shown, in a terminal on this machine.': 'Inicia sesión con el comando indicado en una terminal de esta máquina.',
  'Could not open {name}. Use the command shown, in a terminal.': 'No se pudo abrir {name}. Usa el comando indicado en una terminal.',
  'The sign-in closed without confirmation. You can try again or use the terminal.': 'El inicio de sesión se cerró sin confirmación. Puedes reintentarlo o usar la terminal.',

  // github.mjs
  'The GitHub program (gh) is missing on this machine. Install it from cli.github.com and sign in with "gh auth login".': 'Falta el programa de GitHub (gh) en esta máquina. Instálalo desde cli.github.com y entra con «gh auth login».',
  'GitHub has no session on this machine. Open one with "gh auth login" in a terminal.': 'GitHub no tiene una sesión en esta máquina. Ábrela con «gh auth login» en una terminal.',
  'That repository does not exist or this account cannot see it': 'Ese repositorio no existe o esta cuenta no lo puede ver',
  'This machine cannot reach GitHub': 'No hay conexión con GitHub desde esta máquina',
  'Could not read the list from GitHub': 'No se pudo leer la lista de GitHub',
  'GitHub answered something that could not be read': 'GitHub contestó algo que no se pudo leer',
  'That is not a GitHub repository. Write it as owner/name.': 'Eso no es un repositorio de GitHub. Escríbelo como dueño/nombre.',
  'Choose where to clone it first': 'Falta elegir dónde se clona',
  'The folder it would be cloned into does not exist': 'La carpeta donde se clonaría no existe',
  'That repository is already being cloned there': 'Ese repositorio ya se está clonando ahí',
  'A folder "{name}" already exists there': 'Ya existe una carpeta «{name}» ahí',
  'Cloning took more than fifteen minutes and was cancelled': 'Clonar tardó más de quince minutos y se canceló',
  'Could not clone': 'No se pudo clonar',
};
