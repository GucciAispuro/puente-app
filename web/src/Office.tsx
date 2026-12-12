// The fleet as an office: one room per project, every agent at its desk, and
// what each is doing told by how it carries itself. A click on one opens what
// it last said in a bubble; a second click opens its conversation. Nothing is
// answered from here: approving stays in the conversation, with all of it in view.
import { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Menu as MenuIcon, X } from 'lucide-react';
import { BotAvatar } from './BotAvatar';
import { STATUS_LABEL, fmtAgo } from './format';
import { t, tc } from './i18n';
import { selectAgent, set, useStore, type Agent, type Item, type PermissionRequest, type Project } from './store';
import { World, type Look, type RoomSpec } from './office/world';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

// The stylesheet's colours for each theme. Written out here: this is built before the page has switched theme.
const LOOKS: Record<'dark' | 'light', Look> = {
  dark: { dark: true, text: '#ededed', accent: '#d97757', inks: { warn: '#e0a23a', pos: '#4cc38a', neg: '#e5484d', soft: '#a1a1a6', paper: '#19191b', line: '#3a3a3e' } },
  light: { dark: false, text: '#171717', accent: '#c2603f', inks: { warn: '#a8690a', pos: '#16803d', neg: '#d1343a', soft: '#525252', paper: '#ffffff', line: '#d4d4d8' } },
};

/** A finger rather than a mouse: what the hint under the floor says to do. */
const TOUCH = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const baseName = (path: string) => path.split(/[\\/]/).pop() || path;

/** Text as it was written, without the marks that only mean something once drawn. */
const plain = (md: string) =>
  md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** What an agent is waiting to be allowed, in a line. */
function asks(req: PermissionRequest) {
  const input = req.input || {};
  if (req.toolName === 'AskUserQuestion') return String(input.questions?.[0]?.question || t('Asked you a question'));
  if (req.toolName === 'ExitPlanMode') return t('Has a plan ready for you to approve');
  if (req.toolName === 'Bash' && input.command) return t('Wants to run: {command}', { command: String(input.command) });
  if ((req.toolName === 'Edit' || req.toolName === 'Write') && input.file_path) return req.toolName === 'Edit' ? t('Wants to edit {file}', { file: baseName(String(input.file_path)) }) : t('Wants to write {file}', { file: baseName(String(input.file_path)) });
  return req.title || req.description || t('Wants to use {tool}', { tool: req.toolName });
}

/** What the bubble says: the newest thing worth reading about this agent. */
function saying(agent: Agent, items: Item[] | undefined) {
  const spoken = [...(items ?? [])].reverse().find((i) => i.kind === 'assistant' && i.text?.trim())?.text;
  const last = spoken ? plain(spoken) : '';
  if (agent.status === 'waiting') return agent.pending[0] ? asks(agent.pending[0]) : last || t('Asked you a question');
  if (agent.running) return agent.activity || last || t('Working');
  if (agent.status === 'blocked') return agent.error || t('Stopped');
  return agent.summary || last || (agent.sessionId ? t('Last active {when}', { when: fmtAgo(agent.updatedAt) }) : t('No instructions yet'));
}

type Rect = { l: number; r: number; t: number; b: number };
const rect = (): Rect => ({ l: 0, r: 0, t: 0, b: 0 });
const overlaps = (a: Rect, b: Rect) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
const hitsCircle = (a: Rect, x: number, y: number, r: number) =>
  (x - clamp(x, a.l, a.r)) ** 2 + (y - clamp(y, a.t, a.b)) ** 2 < r * r;

function box(out: Rect, x: number, y: number, w: number, h: number, pad = 0) {
  out.l = x - w / 2 - pad; out.r = x + w / 2 + pad;
  out.t = y - h - pad; out.b = y + pad;
}

function label(id: string) {
  return { id, el: null as HTMLElement | null, ink: '', bounds: rect(), shown: false, x: NaN, y: NaN, scale: NaN };
}
type Label = ReturnType<typeof label>;

function move(row: Label, x: number, y: number, scale: number) {
  x = Math.round(x * 4) / 4; y = Math.round(y * 4) / 4;
  scale = Math.round(scale * 256) / 256;
  if (x === row.x && y === row.y && scale === row.scale && row.el!.style.transform) return;
  row.x = x; row.y = y; row.scale = scale;
  row.el!.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%) scale(${scale})`;
}

function agentLabel(id: string) {
  return { ...label(id), width: 120, face: null as ReturnType<World['faceOf']>, tag: null as ReturnType<World['tagOf']>, kept: false };
}
type AgentLabel = ReturnType<typeof agentLabel>;

function useLabels<T extends Label>(items: { id: string }[], create: (id: string) => T) {
  const cache = useRef(new Map<string, T>());
  return useMemo(() => {
    const next = new Map<string, T>();
    const rows = items.map(item => {
      const row = cache.current.get(item.id) ?? create(item.id);
      next.set(item.id, row);
      return row;
    });
    cache.current = next;
    return rows;
  }, [items, create]);
}

function onHead(bounds: Rect, rows: AgentLabel[], own?: AgentLabel) {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], f = row.face;
    if (!f?.shown) continue;
    if (row !== own && f.badgeRadius && hitsCircle(bounds, f.badgeX, f.badgeY, f.badgeRadius)) return true;
    if (row !== own && bounds.l < f.right && bounds.r > f.left && bounds.t < f.bottom && bounds.b > f.top &&
        hitsCircle(bounds, f.x, f.y, f.radius)) return true;
  }
  return false;
}

export default function Office() {
  const workspaces = useStore((s) => s.workspaces);
  const workspaceId = useStore((s) => s.workspaceId);
  const projects = useStore((s) => s.projects);
  const agents = useStore((s) => s.agents);
  const theme = useStore((s) => s.theme);

  const mine = useMemo(() => projects.filter((p) => p.workspaceId === workspaceId), [projects, workspaceId]);
  const crew = useMemo(() => {
    const ids = new Set(mine.map((p) => p.id));
    return agents.filter((a) => ids.has(a.projectId) && !a.archived);
  }, [agents, mine]);
  const rooms = useMemo<RoomSpec[]>(
    () => mine.map((p) => ({ id: p.id, name: p.name, agents: crew.filter((a) => a.projectId === p.id).map((a) => ({ id: a.id, avatar: a.avatar, status: a.status })) })).filter((r) => r.agents.length),
    [mine, crew],
  );

  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  const labels = useLabels(crew, agentLabel);
  const roomLabels = useLabels(rooms, label);
  const order = useMemo(() => labels.slice(), [labels]);
  const scratch = useRef(rect());
  const bubbleBounds = useRef(rect());
  const bubbleTail = useRef(NaN);
  const bubble = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const live = useRef({ rooms, selected, labels, roomLabels, order });
  live.current = { rooms, selected, labels, roomLabels, order };

  const tap = (id: string | null) => {
    if (id && id === live.current.selected) selectAgent(id);
    else setSelected(id);
  };
  const tapRef = useRef(tap);
  tapRef.current = tap;

  /** Keep what is drawn over the scene where the scene has it. */
  const place = () => {
    const w = world.current;
    const host = stage.current;
    if (!w || !host) return;
    const { labels: rows, roomLabels: titles, order: nearest, selected: chosen } = live.current;
    const sw = host.clientWidth, sh = host.clientHeight;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      row.face = w.faceOf(row.id);
      row.tag = w.tagOf(row.id);
      row.kept = false;
      if (row.el && !row.el.classList.contains('far')) row.width = row.el.offsetWidth;
    }

    const b = bubble.current, a = chosen ? w.headOf(chosen) : null;
    const face = chosen ? w.faceOf(chosen) : null;
    const hasBubble = b && a && face?.shown;
    if (b) b.style.visibility = hasBubble ? '' : 'hidden';
    if (b && a && face && hasBubble) {
      const bw = b.offsetWidth, bh = b.offsetHeight;
      const x = Math.round(clamp(a.x - bw / 2, 8, Math.max(8, sw - bw - 8)) * 4) / 4;
      // The rotated tail extends eight pixels past the border.
      const tip = 8 + Math.max(1, a.unit * 0.035);
      const above = a.y - tip - bh;
      const below = above < 6 && (face.bottom + tip + bh <= sh - 6 || sh - face.bottom > a.y);
      const y = Math.round(clamp(below ? face.bottom + tip : above, 6, Math.max(6, sh - bh - 6)) * 4) / 4;
      const bb = bubbleBounds.current;
      if (bb.l !== x || bb.t !== y || !b.style.transform) b.style.transform = `translate(${x}px,${y}px)`;
      bb.l = x; bb.r = x + bw; bb.t = y; bb.b = y + bh;
      const tail = Math.round(clamp(a.x - x, 13, bw - 13));
      if (bubbleTail.current !== tail || !b.style.getPropertyValue('--tail')) {
        b.style.setProperty('--tail', tail + 'px');
        bubbleTail.current = tail;
      }
      b.classList.toggle('below', below);
    }

    // The room lettering has first choice of the clear space over its back wall, then along its front aisle.
    for (let i = 0; i < titles.length; i++) {
      const row = titles[i], el = row.el;
      if (!el) continue;
      const width = el.offsetWidth, height = el.offsetHeight;
      let best = Infinity, px = 0, py = 0, size = 1;
      for (let spot = 0; spot < 10; spot++) {
        const anchor = w.roomLabelOf(row.id, spot);
        if (!anchor?.shown) continue;
        const scale = clamp(anchor.unit / 82, 0.96, 1.16);
        const half = width * scale / 2;
        const x = clamp(anchor.x, half + 4, Math.max(half + 4, sw - half - 4));
        const y = clamp(anchor.y + height * scale / 2, height * scale + 4, sh - 4);
        const bounds = scratch.current;
        box(bounds, x, y, half * 2, height * scale, 2);
        let score = spot + (onHead(bounds, rows) ? 40 : 0);
        if (hasBubble && overlaps(bounds, bubbleBounds.current)) score += 100;
        for (let j = 0; j < i; j++) if (titles[j].shown && overlaps(bounds, titles[j].bounds)) score += 120;
        if (score < best) { best = score; px = x; py = y; size = scale; }
        if (score === spot) break;
      }
      row.shown = best < Infinity;
      el.style.visibility = row.shown ? 'visible' : 'hidden';
      if (!row.shown) continue;
      const ink = w.roomInk(row.id) ?? '';
      if (row.ink !== ink || !el.style.color) { el.style.color = ink; row.ink = ink; }
      box(row.bounds, px, py, width * size, height * size, 2);
      move(row, px, py, size);
    }

    // Depth order usually stays the same between frames.
    for (let i = 1; i < nearest.length; i++) {
      const row = nearest[i], depth = row.tag?.unit ?? 0;
      let j = i;
      while (j > 0 && (nearest[j - 1].tag?.unit ?? 0) < depth) { nearest[j] = nearest[j - 1]; j--; }
      nearest[j] = row;
    }
    for (let i = 0; i < nearest.length; i++) {
      const row = nearest[i], el = row.el, at = row.tag;
      if (!el) continue;
      if (!at?.shown || row.id === chosen) { el.style.visibility = 'hidden'; continue; }
      const scale = clamp(at.unit / 80, 0.7, 1.08);
      const bounds = scratch.current;
      box(bounds, at.x, at.y, row.width * scale, 22 * scale, el.classList.contains('far') ? 10 : 2);
      let far = at.unit < 40 || onHead(bounds, rows, row);
      for (let j = 0; !far && j < titles.length; j++) far = titles[j].shown && overlaps(bounds, titles[j].bounds);
      for (let j = 0; !far && j < i; j++) far = nearest[j].kept && overlaps(bounds, nearest[j].bounds);
      let hide = false;
      if (far) {
        box(bounds, at.x, at.y, 12 * scale, 12 * scale);
        hide = onHead(bounds, rows, row);
        for (let j = 0; !hide && j < titles.length; j++) hide = titles[j].shown && overlaps(bounds, titles[j].bounds);
      } else {
        row.kept = true;
        box(row.bounds, at.x, at.y, row.width * scale, 22 * scale);
      }
      el.style.visibility = hide ? 'hidden' : '';
      el.classList.toggle('far', far);
      move(row, at.x, at.y, scale);
    }
  };

  useEffect(() => {
    if (!stage.current) return;
    let w: World;
    try {
      w = new World(stage.current, LOOKS[theme], {
        still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        onTap: (id) => tapRef.current(id),
        onHover: () => {},
        onFrame: place,
      });
    } catch {
      // No WebGL on this device, or the browser has it switched off.
      setFailed(true);
      return;
    }
    world.current = w;
    w.sync(live.current.rooms);
    w.setSelected(live.current.selected);
    return () => {
      world.current = null;
      w.dispose();
    };
  }, [theme]);

  useEffect(() => world.current?.sync(rooms), [rooms]);
  useEffect(() => world.current?.setSelected(selected), [selected]);
  useEffect(() => {
    if (selected && !crew.some((a) => a.id === selected)) setSelected(null);
  }, [crew, selected]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelected(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const workspace = workspaces.find((w) => w.id === workspaceId);
  const working = crew.filter((a) => a.running).length;
  const needs = crew.filter((a) => a.status === 'waiting' || a.status === 'blocked').length;
  const ready = crew.filter((a) => a.status === 'done').length;
  const summary = crew.length
    ? [
        working ? t('{n} working', { n: working }) : null,
        needs ? (needs === 1 ? t('{n} needs you', { n: needs }) : t('{n} need you', { n: needs })) : null,
        ready ? (ready === 1 ? tc('one', '{n} ready for review', { n: ready }) : tc('many', '{n} ready for review', { n: ready })) : null,
        !working && !needs && !ready ? t('No one working') : null,
      ].filter(Boolean).join(' · ')
    : t('No one here');
  const chosen = crew.find((a) => a.id === selected);
  const chosenProject = chosen && mine.find((p) => p.id === chosen.projectId);

  return (
    <section className="office">
      <header className="page-head">
        <button className="icon-btn nav-toggle" aria-label={t('Open navigation')} onClick={() => set({ navOpen: true })}>
          <MenuIcon {...ICON} />
        </button>
        <div>
          <h1>{t('Office')}{workspace ? ` · ${workspace.name}` : ''}</h1>
          <p>{summary}</p>
        </div>
        {!failed && crew.length > 0 && (
          <button className="btn" onClick={() => world.current?.fit()} title={t('See the whole office')} aria-label={t('See the whole office')}>
            <LocateFixed {...ICON} />
            <span>{t('Center')}</span>
          </button>
        )}
      </header>

      <div className="office-stage" ref={stage}>
        {failed ? (
          <div className="office-note">
            <p>{t('This device cannot draw the office in 3D')}</p>
            <span>{t('The Overview shows the same in a list.')}</span>
          </div>
        ) : crew.length === 0 ? (
          <div className="office-note">
            <p>{t('The office is empty')}</p>
            <span>{t('Every agent you create in a project gets its desk here.')}</span>
          </div>
        ) : (
          <>
            <div className="office-tags" aria-hidden>
              {rooms.map((r, i) => (
                <div className="office-room-title" key={r.id} ref={el => { roomLabels[i].el = el; }}>
                  <strong>{r.name}</strong><span>{r.agents.length}</span>
                </div>
              ))}
              {crew.map((a, i) => (
                <button
                  key={a.id}
                  tabIndex={-1}
                  className={`office-tag office-tag-${a.status} ${a.id === selected ? 'on' : ''}`}
                  ref={el => { labels[i].el = el; }}
                  onClick={() => tap(a.id)}
                >
                  <i />
                  <span>{a.title}</span>
                </button>
              ))}
            </div>
            {chosen && chosenProject && <Bubble ref={bubble} agent={chosen} project={chosenProject} temper={world.current?.temperOf(chosen.id) ?? ''} onClose={() => setSelected(null)} />}
            <p className="office-hint">{TOUCH ? t('Drag to move · pinch to zoom · rotate with two fingers') : t('Drag to move · scroll to zoom · right-click to rotate')}</p>
            {/* The same people for a keyboard or a screen reader: focus tells what one says, Enter opens it. */}
            <ul className="office-list">
              {crew.map((a) => (
                <li key={a.id}>
                  <button onFocus={() => setSelected(a.id)} onClick={() => selectAgent(a.id)}>
                    {t('{name}, {status}, {project}. Open its conversation', { name: a.title, status: STATUS_LABEL[a.status], project: mine.find((p) => p.id === a.projectId)?.name ?? '' })}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

const Bubble = forwardRef<HTMLDivElement, { agent: Agent; project: Project; temper: string; onClose: () => void }>(function Bubble({ agent, project, temper, onClose }, ref) {
  const items = useStore((s) => s.items[agent.id]);
  const engine = agent.engine === 'codex' ? 'Codex' : agent.engine === 'antigravity' ? 'Antigravity' : '';
  return (
    <div className={`office-bubble office-bubble-${agent.status}`} ref={ref} role="status">
      <div className="office-bubble-head">
        <BotAvatar avatar={agent.avatar} status={agent.status} size={32} live={false} />
        <div>
          <h3>{agent.title}</h3>
          <p>
            <b>{STATUS_LABEL[agent.status]}</b> · {project.name}
            {engine && ` · ${engine}`}
            {temper && ` · ${temper}`}
          </p>
        </div>
        <button className="icon-btn icon-btn-sm" aria-label={t('Close')} onClick={onClose}>
          <X size={14} strokeWidth={1.5} />
        </button>
      </div>
      <p className="office-bubble-text">{saying(agent, items)}</p>
      <div className="office-bubble-foot">
        <button className="btn btn-primary btn-sm" onClick={() => selectAgent(agent.id)}>
          {agent.status === 'waiting' ? t('Open to answer') : t('Open chat')}
        </button>
        <span>{t('or tap it again')}</span>
      </div>
    </div>
  );
});
