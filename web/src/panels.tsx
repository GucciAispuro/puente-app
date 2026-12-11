// Remote access, git changes and the command palette.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import qrcode from 'qrcode-generator';
import { Building2, ChartColumn, ChevronRight, Copy, FolderPlus, Laptop, LayoutGrid, Moon, Plus, RadioTower, RefreshCw, Search, Sun } from 'lucide-react';
import { BotAvatar } from './BotAvatar';
import { Dialog } from './ui';
import { Tabs } from './fx';
import { askConfirm } from './ui';
import { STATUS_LABEL, fmtAgo } from './format';
import { api, cmd, get, openModal, openOffice, openUsage, selectAgent, selectWorkspace, set, toast, useStore, visitHost } from './store';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

// ---- MCP: other agents handing work to these ones ---------------------------------

type Mcp = { enabled: boolean; token: string; url: string; activity: { ts: number; tool: string; ok: boolean; detail: string }[] };

const TOOL_LABEL: Record<string, string> = {
  list_projects: 'Listó los proyectos',
  list_agents: 'Listó los agentes',
  start_agent: 'Lanzó un agente',
  send_message: 'Le escribió a un agente',
  get_agent: 'Leyó un agente',
};

/** A block of text to copy. What is copied can differ from what is shown, so a secret can stay masked on screen. */
function CopyBlock({ text, shown, label }: { text: string; shown: string; label: string }) {
  return (
    <div className="copy-block">
      <pre className="code">{shown}</pre>
      <button
        className="btn btn-sm"
        onClick={() =>
          navigator.clipboard?.writeText(text).then(
            () => toast(`${label} copiado`),
            () => toast('No se pudo copiar; selecciónalo a mano'),
          )
        }
      >
        <Copy {...ICON} />
        <span>Copiar</span>
      </button>
    </div>
  );
}

export function McpDialog({ onClose }: { onClose: () => void }) {
  const [mcp, setMcp] = useState<Mcp | null>(null);
  const [shown, setShown] = useState(false);
  const load = () => api<Mcp>('/api/mcp').then(setMcp, (e) => toast(e.message));
  useEffect(() => {
    load();
  }, []);

  const toggle = async () => {
    if (!mcp) return;
    if (mcp.enabled && !(await askConfirm({ title: '¿Apagar el MCP de Puente?', body: 'Hermes y cualquier otro agente conectado dejan de poder mandarle trabajo a tus agentes. El token se conserva.', confirm: 'Apagar', danger: true }))) return;
    await api('/api/mcp', { enabled: !mcp.enabled }).catch((e) => toast(e.message));
    load();
  };
  const rotate = async () => {
    if (!(await askConfirm({ title: '¿Cambiar el token?', body: 'El token actual deja de servir. Hay que pegar el nuevo en la configuración de cada agente conectado.', confirm: 'Cambiar token', danger: true }))) return;
    await api('/api/mcp/rotate', {}).catch((e) => toast(e.message));
    load();
  };

  const token = mcp?.token ?? '';
  const seen = shown ? token : '•'.repeat(Math.min(32, token.length));
  const yaml = `mcp_servers:\n  puente:\n    url: "${mcp?.url ?? ''}"\n    headers:\n      Authorization: "Bearer ${token}"`;
  const powershell = `$h = @{ Authorization = "Bearer ${token}"; Accept = "application/json, text/event-stream" }\n$b = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_agents","arguments":{}}}'\nInvoke-RestMethod -Method Post -Uri "${mcp?.url ?? ''}" -Headers $h -ContentType "application/json" -Body $b`;

  return (
    <Dialog title="MCP: que otros agentes le manden trabajo a los tuyos" onClose={onClose} width={640}>
      <div className="dialog-body mcp">
        {!mcp ? (
          <p className="dialog-text">Consultando</p>
        ) : (
          <>
            <p className="dialog-text">
              Con esto, Hermes u otro agente de esta máquina puede ver tus proyectos y agentes de Claude Code, lanzar un agente, escribirle y leer lo que contestó. No puede aprobar permisos, responder las preguntas de un agente ni cambiar su modo: eso se queda aquí, contigo. Los agentes que lanza siempre piden permiso.
            </p>
            {mcp.enabled ? (
              <>
                <div className="mcp-row">
                  <span className="mcp-label">Dirección</span>
                  <code className="mono">{mcp.url}</code>
                </div>
                <div className="mcp-row">
                  <span className="mcp-label">Token</span>
                  <code className="mono mcp-token">{seen}</code>
                  <button className="btn btn-sm" onClick={() => setShown((v) => !v)}>
                    {shown ? 'Ocultar' : 'Mostrar'}
                  </button>
                  <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(token).then(() => toast('Token copiado'), () => {})}>
                    <Copy {...ICON} />
                    <span>Copiar</span>
                  </button>
                </div>

                <h3>Hermes</h3>
                <p className="dialog-text">
                  Pega esto en el <span className="mono">config.yaml</span> de Hermes (se abre con <span className="mono">hermes config edit</span>) y reinicia su gateway. Solo funciona desde esta misma máquina.
                </p>
                <CopyBlock shown={shown ? yaml : yaml.replace(token, seen)} text={yaml} label="Fragmento" />
                {!shown && <p className="remote-note">El fragmento se copia con el token real aunque aquí se vea oculto.</p>}

                <h3>Grok Bot</h3>
                <p className="dialog-text">
                  Sus Bots corren en la nube de xAI y, según su documentación, no alcanzan esta máquina ni tu tailnet, así que no se pueden conectar como a Hermes. Hay un camino sin probar: con «Execution on this computer» en «Always allow», pedirle al Bot que ejecute en la PC un comando como este.
                </p>
                <CopyBlock shown={shown ? powershell : powershell.replace(token, seen)} text={powershell} label="Comando" />

                <h3>Actividad reciente</h3>
                {mcp.activity.length === 0 ? (
                  <p className="remote-note">Todavía nadie ha usado el MCP.</p>
                ) : (
                  <ul className="mcp-log">
                    {mcp.activity.slice(0, 12).map((a, i) => (
                      <li key={i} className={a.ok ? '' : 'neg'}>
                        <span>{TOOL_LABEL[a.tool] ?? a.tool}</span>
                        <span className="mono">{a.ok ? a.detail : `rechazado: ${a.detail}`}</span>
                        <span className="mono">{fmtAgo(a.ts)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="dialog-text">Está apagado. Al encenderlo se crea un token propio; sin ese token nadie entra, y tampoco se puede usar desde una página web.</p>
            )}
            <footer className="dialog-foot">
              {mcp.enabled && (
                <button className="btn" onClick={rotate}>
                  Cambiar token
                </button>
              )}
              <span className="card-spacer" />
              <button className="btn" onClick={onClose}>
                Cerrar
              </button>
              <button className={`btn ${mcp.enabled ? '' : 'btn-primary'}`} onClick={toggle}>
                {mcp.enabled ? 'Apagar MCP' : 'Encender MCP'}
              </button>
            </footer>
          </>
        )}
      </div>
    </Dialog>
  );
}

// ---- remote access -------------------------------------------------------------

type Remote = { installed: boolean; running: boolean; on: boolean; url: string | null; name: string | null; https?: boolean; error: string | null; port: number };

function Qr({ text }: { text: string }) {
  const path = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return (
    <svg className="qr" viewBox={`-2 -2 ${path.n + 4} ${path.n + 4}`} role="img" aria-label="Código QR de la dirección">
      <rect x={-2} y={-2} width={path.n + 4} height={path.n + 4} rx={1.5} fill="#fff" />
      <path d={path.d} fill="#141415" />
    </svg>
  );
}

type Desktop = { getLogin: () => Promise<boolean>; setLogin: (on: boolean) => Promise<boolean> };

export function RemoteDialog({ onClose }: { onClose: () => void }) {
  const [remote, setRemote] = useState<Remote | null>(null);
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState<boolean | null>(null);
  const desktop = (window as any).puenteDesktop as Desktop | undefined;

  useEffect(() => {
    api<Remote>('/api/remote').then(setRemote, (e) => toast(e.message));
    desktop?.getLogin().then(setLogin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async () => {
    if (!remote) return;
    setBusy(true);
    try {
      setRemote(await api<Remote>('/api/remote', { on: !remote.on }));
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  };

  let state: ReactNode;
  if (!remote) state = <p className="dialog-text">Consultando Tailscale</p>;
  else if (!remote.installed) state = <p className="dialog-text">Tailscale no está instalado en esta máquina. Instálalo y entra a tu tailnet para abrir Puente desde otros dispositivos.</p>;
  else if (!remote.running) state = <p className="dialog-text">Tailscale está apagado en esta máquina. Enciéndelo y vuelve a abrir este panel.</p>;
  else if (remote.on && remote.url)
    state = (
      <div className="remote-on">
        <Qr text={remote.url} />
        <div className="remote-info">
          <p className="dialog-text">Abre esta dirección desde cualquier dispositivo conectado a tu tailnet, o escanea el código con tu teléfono.</p>
          <button
            className="remote-url mono"
            onClick={() =>
              navigator.clipboard?.writeText(remote.url!).then(
                () => toast('Dirección copiada'),
                () => {},
              )
            }
            title="Copiar"
          >
            <span>{remote.url}</span>
            <Copy {...ICON} />
          </button>
          <p className="remote-note">Solo responde dentro de tu tailnet, con HTTPS. Los agentes siguen trabajando mientras esta máquina esté encendida y Puente abierto.</p>
        </div>
      </div>
    );
  else state = <p className="dialog-text">Con Tailscale Serve, Puente queda en una dirección HTTPS que solo existe dentro de tu tailnet{remote.name ? `, en ${remote.name}` : ''}. Nada se publica a internet.</p>;

  return (
    <Dialog title="Acceso desde tu tailnet" onClose={onClose} width={560}>
      <div className="dialog-body">
        {state}
        {remote?.error && <p className="dialog-text neg">{remote.error}</p>}
        {desktop && login !== null && (
          <label className="switch-row">
            <span>
              <span>Abrir Puente al iniciar sesión</span>
              <span className="menu-hint">Para que esté disponible aunque no lo abras a mano</span>
            </span>
            <input type="checkbox" role="switch" checked={login} onChange={async (e) => setLogin(await desktop.setLogin(e.target.checked))} />
          </label>
        )}
        <footer className="dialog-foot">
          <button className="btn" onClick={onClose}>
            Cerrar
          </button>
          {remote?.installed && remote.running && (
            <button className={`btn ${remote.on ? '' : 'btn-primary'}`} disabled={busy} onClick={toggle}>
              <RadioTower {...ICON} />
              <span>{busy ? 'Aplicando' : remote.on ? 'Desactivar acceso' : 'Activar acceso'}</span>
            </button>
          )}
        </footer>
      </div>
    </Dialog>
  );
}

// ---- git changes -----------------------------------------------------------------

type Changes = { git: boolean; files: { code: string; path: string }[]; diff: string; truncated?: boolean };
type FileDiff = { path: string; lines: string[]; added: number; removed: number; isNew: boolean };

function splitDiff(diff: string): FileDiff[] {
  const out: FileDiff[] = [];
  let cur: FileDiff | null = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = line.match(/ b\/(.+)$/);
      cur = { path: m ? m[1] : line, lines: [], added: 0, removed: 0, isNew: false };
      out.push(cur);
      continue;
    }
    if (!cur) continue;
    if (line.startsWith('new file')) cur.isNew = true;
    if (/^(index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode)/.test(line)) continue;
    if (line.startsWith('+')) cur.added++;
    else if (line.startsWith('-')) cur.removed++;
    cur.lines.push(line);
  }
  return out;
}

const CODE_LABEL: Record<string, string> = { '??': 'nuevo', A: 'nuevo', M: 'editado', D: 'borrado', R: 'renombrado' };

export function ChangesDialog({ agentId, projectId, onClose }: { agentId?: string; projectId?: string; onClose: () => void }) {
  const [data, setData] = useState<Changes | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId));
  const project = useStore((s) => s.projects.find((p) => p.id === (agent?.projectId ?? projectId)));

  const load = () => {
    setData(null);
    const q = agentId ? `agentId=${agentId}` : `projectId=${projectId}`;
    api<Changes>(`/api/changes?${q}`).then(setData, (e) => {
      toast(e.message);
      onClose();
    });
  };
  useEffect(load, [agentId, projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const files = useMemo(() => (data ? splitDiff(data.diff) : []), [data]);
  const codes = useMemo(() => new Map((data?.files ?? []).map((f) => [f.path, f.code.trim()])), [data]);
  const total = files.reduce((acc, f) => ({ a: acc.a + f.added, r: acc.r + f.removed }), { a: 0, r: 0 });
  const where = agent?.worktree?.branch || project?.git?.branch;

  return (
    <Dialog title={`Cambios en ${project?.name ?? 'el proyecto'}${where ? ` · ${where}` : ''}`} onClose={onClose} width={920}>
      <div className="changes">
        <div className="changes-bar">
          <span className="mono">
            {data ? `${data.files.length} ${data.files.length === 1 ? 'archivo' : 'archivos'}` : 'Leyendo cambios'}
            {data && files.length > 0 && (
              <>
                {' · '}
                <span className="pos">+{total.a}</span> <span className="neg">−{total.r}</span>
              </>
            )}
          </span>
          <span className="card-spacer" />
          <button className="icon-btn" onClick={load} title="Actualizar" aria-label="Actualizar">
            <RefreshCw {...ICON} />
          </button>
          {agent && data && data.files.length > 0 && (
            <button
              className="btn btn-sm"
              disabled={agent.running}
              onClick={() => {
                cmd('send', { agentId: agent.id, text: 'Revisa los cambios pendientes y haz commit con un mensaje claro. No hagas push.' });
                onClose();
              }}
            >
              Pedir commit al agente
            </button>
          )}
        </div>
        <div className="changes-list">
          {data && !data.git && <p className="dir-empty">Esta carpeta no es un repositorio git</p>}
          {data?.git && data.files.length === 0 && <p className="dir-empty">Sin cambios desde el último commit</p>}
          {files.map((f) => {
            const isOpen = open[f.path] ?? files.length <= 6;
            const code = codes.get(f.path) ?? (f.isNew ? '??' : 'M');
            return (
              <section key={f.path} className={`change ${isOpen ? 'open' : ''}`}>
                <button className="change-head" onClick={() => setOpen((o) => ({ ...o, [f.path]: !isOpen }))} aria-expanded={isOpen}>
                  <ChevronRight {...ICON} className="chevron" />
                  <span className="change-path mono">{f.path}</span>
                  <span className="change-kind">{CODE_LABEL[code] ?? CODE_LABEL[code[0]] ?? 'editado'}</span>
                  <span className="mono pos">+{f.added}</span>
                  <span className="mono neg">−{f.removed}</span>
                </button>
                {isOpen && (
                  <pre className="diff change-diff">
                    {f.lines.slice(0, 600).map((l, i) => (
                      <div key={i} className={l.startsWith('@@') ? 'diff-hunk' : l.startsWith('+') ? 'diff-add' : l.startsWith('-') ? 'diff-del' : 'diff-ctx'}>
                        <span>{l.startsWith('@@') ? '' : l[0] === '+' ? '+' : l[0] === '-' ? '−' : ' '}</span>
                        {l.startsWith('@@') ? l : l.slice(1)}
                      </div>
                    ))}
                    {f.lines.length > 600 && (
                      <div className="diff-hunk">
                        <span />… {f.lines.length - 600} líneas más
                      </div>
                    )}
                  </pre>
                )}
              </section>
            );
          })}
          {data?.truncated && <p className="dir-empty">El diff es muy largo y se muestra recortado</p>}
        </div>
      </div>
    </Dialog>
  );
}

// ---- command palette ---------------------------------------------------------------

type Entry = { key: string; label: string; hint?: string; icon: ReactNode; run: () => void };

export function Palette({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const s = useStore((x) => x);

  const entries = useMemo(() => {
    const projectOf = new Map(s.projects.map((p) => [p.id, p]));
    const workspaceOf = new Map(s.workspaces.map((w) => [w.id, w]));
    const all: Entry[] = [];
    for (const a of [...s.agents].sort((x, y) => y.updatedAt - x.updatedAt)) {
      const p = projectOf.get(a.projectId);
      all.push({
        key: `a${a.id}`,
        label: a.title,
        hint: `${p?.name ?? ''} · ${STATUS_LABEL[a.status].toLowerCase()}`,
        icon: <BotAvatar avatar={a.avatar} status={a.status} size={20} live={false} />,
        run: () => selectAgent(a.id),
      });
    }
    for (const p of s.projects) {
      all.push({
        key: `p${p.id}`,
        label: `Nuevo agente en ${p.name}`,
        hint: workspaceOf.get(p.workspaceId)?.name,
        icon: <Plus {...ICON} />,
        run: () => {
          if (p.workspaceId !== get().workspaceId) set({ workspaceId: p.workspaceId });
          cmd('createAgent', { projectId: p.id });
        },
      });
    }
    for (const w of s.workspaces) {
      if (w.id !== s.workspaceId) all.push({ key: `w${w.id}`, label: `Ir al workspace ${w.name}`, icon: <LayoutGrid {...ICON} />, run: () => selectWorkspace(w.id) });
    }
    all.push({ key: 'overview', label: 'Resumen del workspace', icon: <LayoutGrid {...ICON} />, run: () => selectAgent(null) });
    all.push({ key: 'office', label: 'Oficina: los agentes en sus escritorios', icon: <Building2 {...ICON} />, run: openOffice });
    all.push({ key: 'usage', label: 'Uso: tokens y costo por modelo y proyecto', icon: <ChartColumn {...ICON} />, run: openUsage });
    all.push({ key: 'add', label: 'Agregar proyecto', icon: <FolderPlus {...ICON} />, run: () => openModal({ kind: 'add' }) });
    all.push({ key: 'remote', label: 'Acceso desde tu tailnet', icon: <RadioTower {...ICON} />, run: () => openModal({ kind: 'remote' }) });
    for (const h of s.hosts || []) if (!h.self && h.url) all.push({ key: `h${h.name}`, label: `Usar ${h.name} desde aquí`, icon: <Laptop {...ICON} />, run: () => visitHost(h) });
    all.push({
      key: 'theme',
      label: s.theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro',
      icon: s.theme === 'dark' ? <Sun {...ICON} /> : <Moon {...ICON} />,
      run: () => set({ theme: s.theme === 'dark' ? 'light' : 'dark' }),
    });
    return all;
  }, [s.agents, s.projects, s.workspaces, s.workspaceId, s.theme]);

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter((e) => words.every((w) => `${e.label} ${e.hint ?? ''}`.toLowerCase().includes(w))).slice(0, 40);
  }, [entries, query]);

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const run = (e?: Entry) => {
    if (!e) return;
    onClose();
    e.run();
  };

  return (
    <Dialog title="Ir a" onClose={onClose} width={560} bare>
      <div className="palette">
        <div className="palette-input">
          <Search {...ICON} />
          <input
            autoFocus
            value={query}
            placeholder="Buscar agentes, proyectos y acciones"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((i) => Math.min(i + 1, shown.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(shown[index]);
              }
            }}
          />
        </div>
        <div className="palette-list" ref={list}>
          {shown.map((e, i) => (
            <button key={e.key} className={`row ${i === index ? 'active' : ''}`} onMouseMove={() => setIndex(i)} onClick={() => run(e)}>
              <span className="row-icon">{e.icon}</span>
              <span className="row-label">{e.label}</span>
              {e.hint && <span className="row-meta">{e.hint}</span>}
            </button>
          ))}
          {shown.length === 0 && <p className="dir-empty">Nada coincide</p>}
        </div>
      </div>
    </Dialog>
  );
}

// ---- project history ---------------------------------------------------------------

type LogEntry = {
  ts: number;
  agentId: string;
  agentTitle: string;
  sessionId: string | null;
  branch: string;
  prompt: string;
  summary: string;
  outcome: 'ok' | 'error' | 'interrupted';
  files: string[];
  commands: number;
  commits: string[];
  durationMs: number;
  costUsd: number;
};
type PastSession = { sessionId: string; title: string; lastModified: number; branch: string; agentId: string | null; archived: boolean };
type History = { entries: LogEntry[]; sessions: PastSession[]; logToRepo: boolean; repoFile: string };

const when = (ts: number) => new Date(ts).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const span = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`;
};

export function HistoryDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const project = useStore((s) => s.projects.find((p) => p.id === projectId));
  const agents = useStore((s) => s.agents);
  const tick = useStore((s) => s.historyTick);
  const [data, setData] = useState<History | null>(null);
  const [tab, setTab] = useState<'log' | 'sessions'>('log');
  const [query, setQuery] = useState('');

  useEffect(() => {
    api<History>(`/api/history?projectId=${projectId}`).then(setData, (e) => toast(e.message));
  }, [projectId, tick, agents.length]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const entries = data?.entries.filter((e) => hit(`${e.prompt} ${e.summary} ${e.agentTitle} ${e.files.join(' ')}`)) ?? [];
  const sessions = data?.sessions.filter((s) => hit(`${s.title} ${s.branch}`)) ?? [];
  const total = data?.entries.reduce((sum, e) => sum + e.costUsd, 0) ?? 0;

  /** Open the conversation behind an entry or a session, wherever it lives now. */
  const open = (sessionId: string | null, agentId: string | null) => {
    const live = agents.find((a) => a.id === agentId || (sessionId && a.sessionId === sessionId));
    if (live) {
      onClose();
      return selectAgent(live.id);
    }
    const past = data?.sessions.find((s) => s.sessionId === sessionId);
    if (past?.agentId && past.archived) {
      onClose();
      return cmd('archiveAgent', { agentId: past.agentId, archived: false });
    }
    if (sessionId) {
      onClose();
      return cmd('createAgent', { projectId, resumeSessionId: sessionId });
    }
    toast('Esa conversación ya no existe');
  };

  return (
    <Dialog title={`Historial de ${project?.name ?? 'el proyecto'}`} onClose={onClose} width={760}>
      <div className="history">
        <div className="history-bar">
          <Tabs
            tabs={[
              { id: 'log', label: 'Bitácora' },
              { id: 'sessions', label: 'Conversaciones' },
            ]}
            value={tab}
            onChange={setTab}
          />
          <input className="filter" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar" />
        </div>

        <div className="history-list">
          {!data && <p className="dir-empty">Leyendo el historial</p>}
          {data && tab === 'log' && entries.length === 0 && <p className="dir-empty">{query ? 'Nada coincide' : 'Aquí queda cada turno que termine un agente en este proyecto'}</p>}
          {data &&
            tab === 'log' &&
            entries.map((e) => (
              <button key={`${e.ts}${e.agentId}`} className="log" onClick={() => open(e.sessionId, e.agentId)}>
                <span className="log-head">
                  <span className="mono">{when(e.ts)}</span>
                  <span className="log-agent">{e.agentTitle}</span>
                  <span className="mono">
                    {span(e.durationMs)} · ${e.costUsd.toFixed(2)}
                  </span>
                </span>
                <span className="log-prompt">{e.prompt}</span>
                {e.summary && <span className="log-summary">{e.summary}</span>}
                {(e.files.length > 0 || e.commits.length > 0 || e.outcome !== 'ok') && (
                  <span className="log-meta mono">
                    {e.outcome === 'interrupted' && <span>interrumpido</span>}
                    {e.outcome === 'error' && <span className="neg">terminó con error</span>}
                    {e.files.length > 0 && <span title={e.files.join('\n')}>{e.files.length === 1 ? e.files[0] : `${e.files.length} archivos`}</span>}
                    {e.commits.map((c) => (
                      <span key={c}>commit {c}</span>
                    ))}
                  </span>
                )}
              </button>
            ))}
          {data && tab === 'sessions' && sessions.length === 0 && <p className="dir-empty">{query ? 'Nada coincide' : 'No hay conversaciones de Claude Code en esta carpeta'}</p>}
          {data &&
            tab === 'sessions' &&
            sessions.map((s) => (
              <button key={s.sessionId} className="log" onClick={() => open(s.sessionId, s.agentId)}>
                <span className="log-head">
                  <span className="mono">{when(s.lastModified)}</span>
                  <span className="log-agent">{s.branch}</span>
                  <span className="mono">{s.agentId ? (s.archived ? 'archivada · restaurar' : 'abierta en Puente') : 'de la terminal · reanudar'}</span>
                </span>
                <span className="log-prompt">{s.title}</span>
              </button>
            ))}
        </div>

        <footer className="history-foot">
          <label className="switch-row">
            <span>
              <span>Guardar también en el repo</span>
              <span className="menu-hint">
                Cada turno se agrega a <span className="mono">{data?.repoFile ?? 'docs/bitacora.md'}</span>, para que viaje con el código y lo lean otros agentes
              </span>
            </span>
            <input type="checkbox" role="switch" checked={!!project?.logToRepo} onChange={(e) => cmd('setProjectLog', { id: projectId, repo: e.target.checked })} />
          </label>
          {data && data.entries.length > 0 && (
            <p className="history-total mono">
              {data.entries.length} {data.entries.length === 1 ? 'turno' : 'turnos'} · ${total.toFixed(2)}
            </p>
          )}
        </footer>
      </div>
    </Dialog>
  );
}
