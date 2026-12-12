// Starts the AI Micro if ~/.puente/micro.json asks for it, and restarts it when that file changes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, parseConfig } from './config.mjs';
import { createMicro } from './index.mjs';
import { startHelper } from './helper.mjs';
import { t } from '../i18n.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const HELPER_PATH = path.join(here, '..', '..', 'build', 'micro-helper');
const REFRESH_MS = 80;

export function startMicroFor({
  surface,
  home,
  platform = process.platform,
  log = (m) => console.log(m),
  makeHelper = () => startHelper({ command: HELPER_PATH, log }),
  watchMs = 2000,
}) {
  const file = path.join(home, 'micro.json');
  let current = null;
  let timer = null;
  let toldPlatform = false;
  let cfg = { enabled: false };
  // The modified time of the micro.json that assign() wrote: that change is already applied and the watcher does not repeat it.
  let ownWrite = 0;

  function boot() {
    cfg = loadConfig(file, surface.projects());
    if (cfg.error) log(`[micro] ${cfg.error}`);
    for (const w of cfg.warnings || []) log(`[micro] ${w}`);
    if (!cfg.enabled) return;
    if (platform !== 'darwin') {
      if (!toldPlatform) log('[micro] for now the AI Micro only works on macOS.');
      toldPlatform = true;
      return;
    }
    current = createMicro({ surface, helper: makeHelper(), config: cfg, log });
  }

  function reload() {
    current?.stop();
    current = null;
    boot();
  }

  /** What micro.json holds now, or an empty object if it does not exist. A broken file is never overwritten. */
  function readRaw() {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      return {};
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(t('micro.json is not valid JSON: fix it before assigning keys.'));
    }
  }

  boot();
  const watcher = fs.watchFile(file, { interval: watchMs }, (curr) => {
    if (curr.mtimeMs === ownWrite) return;
    reload();
  });
  watcher.unref?.();

  return {
    /** The agents changed: the lights are repainted once, even when many changes arrive together. */
    changed() {
      if (!current || timer) return;
      timer = setTimeout(() => {
        timer = null;
        current?.refresh();
      }, REFRESH_MS);
    },
    stop() {
      fs.unwatchFile(file);
      clearTimeout(timer);
      timer = null;
      current?.stop();
      current = null;
    },
    /** Whether the micro is on and which project each key has (for the interface). */
    status() {
      return cfg.enabled ? { enabled: true, slots: cfg.slots } : { enabled: false, slots: [] };
    },
    /** Puts a project on a key (0 to 5), or takes it off with null. Turns the micro on. */
    assign(projectId, slot) {
      if (!(slot === null || (Number.isInteger(slot) && slot >= 0 && slot <= 5))) throw new Error(t('The AI Micro key must be between 1 and 6.'));
      const projects = surface.projects();
      if (!projects.some((p) => p.id === projectId)) throw new Error(t('That project does not exist.'));
      const raw = readRaw();
      const parsed = parseConfig({ ...raw, enabled: true }, projects);
      if (parsed.error) throw new Error(parsed.error);
      const slots = parsed.slots.map((id) => (id === projectId ? null : id));
      if (slot !== null) slots[slot] = projectId;
      fs.writeFileSync(file, JSON.stringify({ ...raw, enabled: true, slots }, null, 2) + '\n');
      ownWrite = fs.statSync(file).mtimeMs;
      reload();
    },
    /** For tests: whether a micro is running. */
    running: () => !!current,
  };
}
