import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { codexBin, setCodexLogin } from './codex.mjs';
import { agyBin, setAgyLogin } from './antigravity.mjs';
import { claudeInstalled } from './claude.mjs';

const cli = { codex: codexBin, antigravity: agyBin };
const native = (bin) => bin && (process.platform !== 'win32' || !/\.(cmd|bat)$/i.test(bin));
const cwd = os.homedir();

function check(provider) {
  const bin = cli[provider]();
  const available = !!bin;
  const canLaunch = !!native(bin);
  if (!canLaunch) return Promise.resolve({ available, canLaunch, auth: 'unknown' });
  const args = provider === 'codex' ? ['login', 'status'] : ['login', '--status'];
  return new Promise((resolve) => {
    execFile(bin, args, { cwd, timeout: 4_000, maxBuffer: 32_768, windowsHide: true }, (error, stdout, stderr) => {
      const output = `${stdout}\n${stderr}`;
      let auth = 'unknown';
      if (!error) auth = provider === 'codex' && /logged in using.*(?:api[ -]?key|access token)/i.test(output) ? 'other' : 'signedIn';
      else if (error.code === 1 && /not (logged|signed) in/i.test(output)) auth = 'signedOut';
      resolve({ available, canLaunch, auth });
    });
  });
}

let probing;
let recent;

/** Share a check across open dialogs. Return only capability flags, never CLI output. */
export function subscriptionStatus() {
  if (recent && Date.now() - recent.at < 1500) return Promise.resolve({ ...recent.value, changed: false });
  probing ??= Promise.all([check('codex'), check('antigravity')]).then(([codex, antigravity]) => {
    const codexChanged = codex.auth === 'unknown' ? false : setCodexLogin(codex.auth !== 'signedOut');
    const agyChanged = antigravity.auth === 'unknown' ? false : setAgyLogin(antigravity.auth === 'signedIn');
    const value = { codex, antigravity, claudeInstalled: claudeInstalled(), claudeApiConfigured: !!process.env.ANTHROPIC_API_KEY };
    recent = { at: Date.now(), value };
    return { ...value, changed: codexChanged || agyChanged };
  }).finally(() => { probing = undefined; });
  return probing;
}

let signingIn;

/** The desktop shell owns the process. Only the provider's own CLI handles authentication. */
export async function startSubscriptionLogin(provider) {
  if (!Object.hasOwn(cli, provider)) throw new Error('Proveedor desconocido.');
  if (signingIn) throw new Error('Ya hay un inicio de sesión en curso.');
  const bin = cli[provider]();
  if (!native(bin)) throw new Error('Inicia sesión con el comando indicado en una terminal de esta máquina.');
  signingIn = new Promise((resolve, reject) => {
    const child = spawn(bin, ['login'], { cwd, stdio: 'ignore', windowsHide: true });
    const timeout = setTimeout(() => child.kill(), 180_000);
    child.once('error', () => reject(new Error(`No se pudo abrir ${path.basename(bin)}. Usa el comando indicado en una terminal.`)));
    child.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error('El inicio de sesión se cerró sin confirmación. Puedes reintentarlo o usar la terminal.'));
    });
    child.once('close', () => clearTimeout(timeout));
  });
  try {
    await signingIn;
  } finally {
    if (probing) await probing.catch(() => {});
    recent = undefined;
    signingIn = undefined;
  }
}
