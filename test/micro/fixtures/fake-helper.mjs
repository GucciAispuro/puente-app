// Fake helper: it talks over stdin/stdout like the Swift binary, with no keyboard.
// With FAKE_MODE=crash it dies on start, to test the restart.
import readline from 'node:readline';

const say = (o) => process.stdout.write(JSON.stringify(o) + '\n');

if (process.env.FAKE_MODE === 'crash') {
  say({ t: 'error', message: 'I crashed' });
  process.exit(3);
}

say({ t: 'connected', transport: process.env.FAKE_TRANSPORT || 'usb' });
process.stdout.write('this is not json\n');

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.t === 'out') say({ t: 'in', hex: msg.hex });
  if (msg.t === 'key') say({ t: 'error', message: `key ${msg.key} ${msg.down}` });
  if (msg.t === 'out' && msg.hex === 'ff') say({ t: 'disconnected' });
});
