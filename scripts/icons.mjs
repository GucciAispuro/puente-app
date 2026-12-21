// Draws the app, tray and web icons from the mark. Run with: npm run icons
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';

// The mark is the Puente Negro of Culiacán: a black Parker truss on two piers.
const SKY = '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4b06a"/><stop offset="1" stop-color="#d9634f"/></linearGradient></defs>';
const INK = '#141414';
const BRIDGE = `<g fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round">
  <path stroke-width="1.5" d="M1.6 16.4H22.4M2 16.4L6 9.6L10 6.8H14L18 9.6L22 16.4"/>
  <path stroke-width="0.85" d="M6 9.6V16.4M10 6.8V16.4M14 6.8V16.4M18 9.6V16.4M6 9.6L10 16.4M18 9.6L14 16.4M10 6.8L14 16.4M14 6.8L10 16.4"/>
</g><path fill="${INK}" d="M2.3 17.3H5.1L4.7 20.8H2.7ZM18.9 17.3H21.7L21.3 20.8H19.3Z"/>`;

// Match the sidebar's viewBox, rounded corners and optical alignment.
const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  ${SKY}
  <rect width="24" height="24" rx="5.5" fill="url(#sky)"/>
  <g transform="translate(2.4 2.2) scale(0.8)">${BRIDGE}</g>
</svg>\n`;

// Only the small tray icons use a simplified span.
const SMALL = 'M2 18H22M2 18L7 7.5H17L22 18M7 7.5V18M17 7.5V18M7 7.5L12 18L17 7.5';

// App icon: the bridge against a sunset. `inset` leaves the margin macOS expects.
const tile = (size, inset, radius) => {
  const box = size - inset * 2;
  const scale = (box * 0.8) / 24;
  const offset = inset + (box - 24 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${SKY}
    <rect x="${inset}" y="${inset}" width="${box}" height="${box}" rx="${radius}" fill="url(#sky)"/>
    <g transform="translate(${offset} ${offset}) scale(${scale})">${BRIDGE}</g>
  </svg>`;
};

const tray = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${SMALL}"/></svg>`;

async function render(svg, size, out) {
  const win = new BrowserWindow({ width: size, height: size, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`));
  await new Promise((r) => setTimeout(r, 150));
  const image = await win.webContents.capturePage();
  fs.writeFileSync(out, image.resize({ width: size, height: size, quality: 'best' }).toPNG());
  win.destroy();
  console.log(out);
}

app.disableHardwareAcceleration();
app.on('window-all-closed', () => {}); // keep running between renders
app.whenReady().then(async () => {
  fs.writeFileSync('web/public/mark.svg', mark);
  await render(tile(1024, 100, 185), 1024, 'build/icon.png');
  await render(tile(512, 0, 112), 512, 'web/public/icon-512.png');
  await render(tile(192, 0, 42), 192, 'web/public/icon-192.png');
  await render(tile(180, 0, 0), 180, 'web/public/apple-touch-icon.png');
  await render(tray(16), 16, 'build/trayTemplate.png');
  await render(tray(32), 32, 'build/trayTemplate@2x.png');
  app.quit();
});
