// ~/.puente/micro.json: whether the micro is on and which project goes on each key.
//
// {
//   "enabled": true,
//   "slots": ["Website", "Shop", null, "/Users/you/projects/puente"],
//   "longPressMs": 600,
//   "efectos": "names",
//   "teclas": { "ACT06": "interrupt", "ACT10": "dictate", "ENC": "send" }
// }
//
// Each key takes the project's id, its name or its folder. Without "slots", the
// pinned projects go first and then the rest, up to six.
//
// "efectos" (how light effects are sent) and "teclas" (what each action key does)
// keep their Spanish names: files written by existing installs use them.
import fs from 'node:fs';
import { z } from 'zod';
import { DEFAULT_KEYS, KEY_ACTIONS } from './controls.mjs';
import { t, tc } from '../i18n.mjs';

const schema = z
  .object({
    enabled: z.boolean(),
    slots: z.array(z.string().max(500).nullable()).max(6).optional(),
    longPressMs: z.number().int().min(200).max(3000).optional(),
    efectos: z.enum(['names', 'numbers']).optional(),
    teclas: z.partialRecord(z.enum(Object.keys(DEFAULT_KEYS)), z.enum(KEY_ACTIONS)).optional(),
  })
  .strict();

const OFF = (error) => ({ enabled: false, ...(error ? { error } : {}) });

function findProject(projects, ref) {
  const want = ref.trim().toLowerCase();
  return projects.find((p) => p.id === ref) || projects.find((p) => (p.path || '').toLowerCase() === want) || projects.find((p) => (p.name || '').toLowerCase() === want) || null;
}

function defaultSlots(projects) {
  const ordered = [...projects.filter((p) => p.pinned), ...projects.filter((p) => !p.pinned)];
  return ordered.slice(0, 6).map((p) => p.id);
}

/** Validates what was read from the file and resolves the keys against Puente's projects. */
export function parseConfig(raw, projects) {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || tc('config', 'root')}: ${i.message}`).join('; ');
    return OFF(t('micro.json is not valid: {issues}', { issues }));
  }
  const cfg = parsed.data;
  if (!cfg.enabled) return OFF();
  const warnings = [];
  const ids = cfg.slots
    ? cfg.slots.map((ref) => {
        if (ref === null) return null;
        const p = findProject(projects, ref);
        if (!p) warnings.push(t('The key set to "{ref}" stays empty: no project has that id, name or folder.', { ref }));
        return p?.id ?? null;
      })
    : defaultSlots(projects);
  const slots = Array.from({ length: 6 }, (_, i) => ids[i] ?? null);
  return { enabled: true, slots, longPressMs: cfg.longPressMs ?? 600, effectStyle: cfg.efectos ?? 'names', keys: { ...DEFAULT_KEYS, ...cfg.teclas }, warnings };
}

/** Reads micro.json. Without the file, the micro stays off. */
export function loadConfig(file, projects) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return OFF();
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return OFF(t('micro.json is not valid JSON: {error}', { error: err.message }));
  }
  return parseConfig(raw, projects);
}
