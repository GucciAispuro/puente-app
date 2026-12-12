// The machine Puente runs on: how loaded it is, what is using it, and the two
// power actions. Windows goes through PowerShell, macOS and Linux through the
// usual command-line tools; nothing here needs a native module.
import os from 'node:os';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { t } from './i18n.mjs';

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';

const run = (cmd, args, timeout = 8000) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 4 << 20, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, stdout: stdout || '', stderr: stderr || '' }));
  });

const powershell = (script, timeout) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], timeout);

// ---- load ----------------------------------------------------------------------

const cpuTimes = () => {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle;
  }
  return { idle, total };
};

let lastCpu = cpuTimes();
let cpuPercent = 0;

/** Share of all cores in use since the previous reading. */
function readCpu() {
  const now = cpuTimes();
  const total = now.total - lastCpu.total;
  // Two readings too close together say nothing: keep the previous figure.
  if (total > 200) {
    cpuPercent = Math.max(0, Math.min(100, 100 * (1 - (now.idle - lastCpu.idle) / total)));
    lastCpu = now;
  }
  return cpuPercent;
}

async function readMemory() {
  const total = os.totalmem();
  let available = os.freemem();
  if (MAC) {
    // On macOS "free" leaves out memory the system gives back on demand.
    const r = await run('vm_stat', []);
    const page = Number(r.stdout.match(/page size of (\d+)/)?.[1] || 0);
    const pages = (name) => Number(r.stdout.match(new RegExp(`${name}:\\s+(\\d+)`))?.[1] || 0);
    if (r.ok && page) available = page * (pages('Pages free') + pages('Pages inactive') + pages('Pages speculative') + pages('Pages purgeable'));
  } else if (process.platform === 'linux') {
    const text = await fsp.readFile('/proc/meminfo', 'utf8').catch(() => '');
    const kb = Number(text.match(/MemAvailable:\s+(\d+)/)?.[1] || 0);
    if (kb) available = kb * 1024;
  }
  return { total, used: Math.max(0, total - Math.min(total, available)) };
}

async function readDisks() {
  const roots = WIN ? 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`) : [os.homedir()];
  const out = [];
  for (const root of roots) {
    const s = await fsp.statfs(root).catch(() => null);
    if (!s || !s.blocks) continue;
    const total = s.blocks * s.bsize;
    out.push({ name: WIN ? root.slice(0, 2) : t('Disk'), total, used: total - s.bavail * s.bsize });
  }
  return out;
}

export async function machineStatus() {
  const [memory, disks] = await Promise.all([readMemory(), readDisks()]);
  return {
    name: os.hostname(),
    platform: process.platform,
    system: WIN ? 'Windows' : MAC ? 'macOS' : 'Linux',
    release: os.release(),
    uptime: os.uptime(),
    cores: os.cpus().length,
    cpu: readCpu(),
    memory,
    disks,
  };
}

/** The processes using the most CPU, as a share of the whole machine. */
export async function topProcesses(limit = 8) {
  const cores = os.cpus().length || 1;
  if (WIN) {
    const r = await powershell(
      `Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.Name -ne '_Total' -and $_.Name -ne 'Idle' } | Sort-Object PercentProcessorTime -Descending | Select-Object -First ${limit} IDProcess, Name, PercentProcessorTime, WorkingSetPrivate | ConvertTo-Json -Compress`,
      15_000,
    );
    if (!r.ok) return [];
    try {
      const rows = [].concat(JSON.parse(r.stdout));
      return rows.map((p) => ({ pid: p.IDProcess, name: String(p.Name).replace(/#\d+$/, ''), cpu: Number(p.PercentProcessorTime) / cores, memory: Number(p.WorkingSetPrivate) }));
    } catch {
      return [];
    }
  }
  const r = await run('ps', MAC ? ['-Ao', 'pid=,pcpu=,rss=,comm=', '-r'] : ['-Ao', 'pid=,pcpu=,rss=,comm=', '--sort=-pcpu']);
  if (!r.ok) return [];
  return r.stdout
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+([\d.,]+)\s+(\d+)\s+(.+)$/))
    .filter(Boolean)
    .slice(0, limit)
    .map((m) => ({ pid: Number(m[1]), name: path.basename(m[4]), cpu: Number(m[2].replace(',', '.')) / cores, memory: Number(m[3]) * 1024 }));
}

// ---- power ---------------------------------------------------------------------

// Read when the action is asked for: the note Windows shows is in the language of that moment.
const powerCommands = () => ({
  win32: {
    restart: ['shutdown.exe', ['/r', '/t', '5', '/c', t('Restart requested from Puente')]],
    sleep: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"]],
  },
  darwin: {
    restart: ['osascript', ['-e', 'tell application "System Events" to restart']],
    sleep: ['pmset', ['sleepnow']],
  },
  linux: {
    restart: ['systemctl', ['reboot']],
    sleep: ['systemctl', ['suspend']],
  },
});

/**
 * Restart or suspend this machine. `confirm` has to be the machine's own name:
 * a request that does not carry it was not confirmed by a person looking at it.
 * Returns an error message, or '' once the action is on its way.
 */
export async function power(action, confirm) {
  const command = powerCommands()[process.platform]?.[action];
  if (!command) return t('This machine does not support that action');
  if (confirm !== os.hostname()) return t('The action was not confirmed');
  // PUENTE_DRY_RUN=1 goes through everything except the command itself.
  if (process.env.PUENTE_DRY_RUN) {
    console.log('[power] dry run:', command[0], command[1].join(' '));
    return '';
  }
  // Let the answer reach the browser before the machine goes away.
  setTimeout(() => run(command[0], command[1], 20_000), 1200);
  return '';
}
