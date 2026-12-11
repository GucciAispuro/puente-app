// Started by an update: waits for the old Puente to let go of its port and
// then becomes the new one.
import net from 'node:net';

const port = Number(process.argv[2]) || 4517;

const taken = () =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

for (let i = 0; i < 120 && (await taken()); i++) await new Promise((r) => setTimeout(r, 250));
await import('./index.mjs');
