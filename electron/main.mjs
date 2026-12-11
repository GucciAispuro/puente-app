// Desktop shell. Runs the Puente server inside the app, shows it in a window
// and keeps it alive in the menu bar so agents keep working, and the tailnet
// address keeps answering, after the window is closed.
import { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, shell } from 'electron';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PUENTE_PORT || 4517);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const mac = process.platform === 'darwin';
const supportsLoginItem = mac || process.platform === 'win32';

let win = null;
let tray = null;
let server = null;
let quitting = false;
let status = { attention: 0, working: 0 };

app.setName('Puente');

/** Apps opened from Finder get a bare PATH; agents need the one from the login shell. */
function adoptShellPath() {
  if (process.platform === 'win32') return;
  try {
    const out = execFileSync(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "__PUENTE__%s__PUENTE__" "$PATH"'], { encoding: 'utf8', timeout: 6000, stdio: ['ignore', 'pipe', 'ignore'] });
    const found = out.match(/__PUENTE__(.*)__PUENTE__/s);
    if (found?.[1]) process.env.PATH = found[1];
  } catch {
    // keep the PATH we have
  }
}

async function startServer() {
  process.env.PUENTE_EMBEDDED = '1';
  process.env.PUENTE_PORT = String(PORT);
  try {
    server = await import('../server/index.mjs');
    await server.ready;
    return true;
  } catch (err) {
    server = null;
    if (err?.code === 'EADDRINUSE') {
      // A Puente started from the terminal may already own the port: show that one.
      const ours = await fetch(`${ORIGIN}/api/health`)
        .then((r) => r.json())
        .then((d) => d.app === 'puente')
        .catch(() => false);
      if (ours) return true;
      dialog.showErrorBox('Puente', `El puerto ${PORT} está ocupado por otra aplicación. Ciérrala o define PUENTE_PORT con otro puerto.`);
    } else {
      dialog.showErrorBox('Puente', String(err?.stack || err));
    }
    return false;
  }
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 380,
    minHeight: 560,
    title: 'Puente',
    backgroundColor: '#141415',
    show: false,
    titleBarStyle: mac ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 15 },
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  win.loadURL(`${ORIGIN}/`);
  win.once('ready-to-show', () => win.show());
  // Closing the window keeps the app, its agents and the tailnet address running.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
  });
  win.on('closed', () => (win = null));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== ORIGIN) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });
}

function trayIcon() {
  if (mac) {
    const icon = nativeImage.createFromPath(path.join(here, '..', 'build', 'trayTemplate.png'));
    icon.setTemplateImage(true);
    return icon;
  }
  return nativeImage.createFromPath(path.join(here, '..', 'build', 'icon.png')).resize({ width: 24, height: 24 });
}

function refreshTray() {
  if (!tray) return;
  const parts = [];
  if (status.working) parts.push(`${status.working} ${status.working === 1 ? 'agente trabajando' : 'agentes trabajando'}`);
  if (status.attention) parts.push(`${status.attention} ${status.attention === 1 ? 'pide' : 'piden'} tu atención`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: parts.join(' · ') || 'Sin agentes activos', enabled: false },
      { type: 'separator' },
      { label: 'Abrir Puente', click: showWindow },
      ...(supportsLoginItem ? [{ label: 'Abrir al iniciar sesión', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }) }] : []),
      { type: 'separator' },
      { label: 'Salir de Puente', click: () => app.quit() },
    ]),
  );
  tray.setToolTip(parts.join(' · ') || 'Puente');
  if (mac) {
    tray.setTitle(status.attention ? ` ${status.attention}` : '');
    app.dock?.setBadge(status.attention ? String(status.attention) : '');
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  ipcMain.on('status', (_e, next) => {
    status = { attention: Number(next?.attention) || 0, working: Number(next?.working) || 0 };
    refreshTray();
  });
  ipcMain.handle('login:get', () => supportsLoginItem ? app.getLoginItemSettings().openAtLogin : null);
  ipcMain.handle('login:set', (_e, on) => {
    if (!supportsLoginItem) return false;
    app.setLoginItemSettings({ openAtLogin: !!on });
    refreshTray();
    return app.getLoginItemSettings().openAtLogin;
  });
  ipcMain.handle('subscription:login', async (event, provider) => {
    const frame = event.senderFrame;
    if (event.sender !== win?.webContents || !frame?.url || frame.parent || new URL(frame.url).origin !== ORIGIN) {
      return { error: 'Abre Puente en esta máquina para iniciar sesión.' };
    }
    try {
      const { startSubscriptionLogin } = await import('../server/subscriptions.mjs');
      await startSubscriptionLogin(provider);
      return {};
    } catch (error) {
      return { error: error.message };
    }
  });

  app.whenReady().then(async () => {
    adoptShellPath();
    if (!(await startServer())) return app.quit();
    tray = new Tray(trayIcon());
    tray.on('click', () => !mac && showWindow());
    refreshTray();
    createWindow();
  });

  app.on('activate', showWindow);
  app.on('window-all-closed', () => {});

  app.on('before-quit', (e) => {
    if (quitting) return;
    if (status.working > 0) {
      const choice = dialog.showMessageBoxSync({
        type: 'question',
        message: 'Hay agentes trabajando',
        detail: 'Si sales, se detienen. Sus conversaciones se conservan y puedes continuarlas después.',
        buttons: ['Salir', 'Cancelar'],
        defaultId: 1,
        cancelId: 1,
      });
      if (choice === 1) return e.preventDefault();
    }
    quitting = true;
    server?.shutdown();
  });
}
