// Which folders the person has said they trust.
//
// A folder can bring configuration of its own for the engines: hooks, MCP
// servers, permission rules. Those run programs on this machine as soon as an
// agent starts, before any permission card. In a terminal, Claude Code asks
// whether you trust a folder the first time; driven from here it does not, so
// Puente asks.
//
// Until the person says yes, in the interface:
// - Claude Code starts with the person's own configuration and none of the folder's.
// - Antigravity, which has no way to leave the folder's out, does not start.
// - Codex skips what an untrusted folder brings by itself.
import { db } from './store.mjs';

export const isTrusted = (agent) => db.projects.find((p) => p.id === agent?.projectId)?.trusted === true;

/** What Claude Code reads its configuration from, for this agent. */
export const settingSourcesFor = (agent) => (isTrusted(agent) ? ['user', 'project', 'local'] : ['user']);

/** Projects saved before Puente asked were already in use with everything on: they stay so. Says whether anything changed. */
export function keepTrusted(projects) {
  let changed = false;
  for (const p of projects) {
    if (typeof p.trusted === 'boolean') continue;
    p.trusted = true;
    changed = true;
  }
  return changed;
}
