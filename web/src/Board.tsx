// The project's board: its agents side by side with what each one holds, arcs
// for who is talking to whom, and below, everything they write on the channel.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowUp, Lock, LockOpen, Menu as MenuIcon, ShieldAlert, TriangleAlert, User } from 'lucide-react';
import { BotAvatar } from './BotAvatar';
import { Dialog, Orb, askConfirm, orbFor } from './ui';
import { STATUS_LABEL, fmtAgo } from './format';
import { cmd, selectAgent, set, useStore, type Agent, type ChannelClaim, type ChannelPost, type Project } from './store';

const ICON = { size: 16, strokeWidth: 1.5 } as const;
const SMALL = { size: 14, strokeWidth: 1.5 } as const;

// The seats have known widths so the arcs above them can be drawn without measuring the page.
// On a phone they shrink, and yours most of all, so that you and two agents fit side by side.
const WIDE = { you: 136, seat: 184, gap: 16, arc: 84 };
const NARROW = { you: 72, seat: 132, gap: 8, arc: 64 };

function useNarrow() {
  const query = '(max-width: 520px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}
const YOU = 'you';
const MINUTE = 60_000;

type Edge = { key: string; from: number; to: number; color: string; stop: boolean; fresh: boolean };

/** Agents a note names, by their title. Titles of one or two letters would match by accident. */
function named(text: string, agents: Agent[], author: string | null) {
  const body = text.toLowerCase();
  return agents.filter((a) => a.id !== author && a.title.trim().length >= 3 && body.includes(a.title.trim().toLowerCase()));
}

/** What an agent is doing, in a few plain words that fit on its seat. The agent's own view shows the raw tool call. */
function doing(activity: string) {
  const [tool = '', ...rest] = activity.split(' ');
  const file = rest.join(' ').split(/[\\/]/).pop() || '';
  if (tool === 'mcp__puente__claim') return 'Tomando trabajo';
  if (tool === 'mcp__puente__release') return 'Liberando';
  if (tool === 'mcp__puente__channel_post') return 'Escribiendo en el canal';
  if (tool === 'mcp__puente__channel_read') return 'Leyendo el canal';
  if (tool === 'mcp__puente__codex') return 'Pasándole trabajo a Codex';
  if (tool === 'mcp__puente__spawn_agent') return 'Lanzando otro agente';
  if (tool === 'mcp__puente__agents_wait') return 'Esperando a sus agentes';
  if (tool === 'mcp__puente__agent_message') return 'Escribiéndole a su agente';
  if (tool === 'mcp__puente__set_title') return 'Nombrando la conversación';
  if (tool === 'mcp__puente__claude' || tool === 'claude') return 'Consultando a Claude';
  if (tool === 'ToolSearch') return 'Buscando herramientas';
  if (['Edit', 'MultiEdit', 'Write', 'NotebookEdit'].includes(tool)) return file ? `Editando ${file}` : 'Editando';
  if (tool === 'Read') return file ? `Leyendo ${file}` : 'Leyendo';
  if (tool === 'Grep' || tool === 'Glob') return 'Buscando en el proyecto';
  if (tool === 'Bash') return 'Ejecutando un comando';
  if (tool === 'WebSearch' || tool === 'WebFetch') return 'Consultando la web';
  if (tool === 'Agent' || tool === 'Task') return 'Con un subagente';
  if (tool.startsWith('mcp__')) return 'Usando una herramienta';
  return activity;
}

export function Board({ project }: { project: Project }) {
  const all = useStore((s) => s.agents).filter((a) => a.projectId === project.id);
  const channel = useStore((s) => s.channels[project.id]);
  const claims = channel?.claims ?? [];
  const posts = channel?.posts ?? [];
  const [showAll, setShowAll] = useState(false);
  const [text, setText] = useState('');
  const [now, setNow] = useState(Date.now());
  const list = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const size = narrow ? NARROW : WIDE;
  const ARC = size.arc;
  // On a phone a seat only names what the agent holds; touching it opens the rest.
  const [detail, setDetail] = useState<string | null>(null);
  const counted = useRef(posts.length);

  // Arcs fade with age, so the picture has to be redrawn as time passes.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setNow(Date.now());
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
    // When the seats do not all fit, bring into view the agent that just wrote or was stopped.
    const last = posts.at(-1);
    const actor = last && (last.kind === 'collision' ? last.byId : last.agentId);
    const row = stage.current;
    if (posts.length > counted.current && actor && row && row.scrollWidth > row.clientWidth) {
      const seat = row.querySelector<HTMLElement>(`[data-seat="${actor}"]`);
      if (seat) row.scrollTo({ left: seat.offsetLeft - (row.clientWidth - seat.offsetWidth) / 2, behavior: 'smooth' });
    }
    counted.current = posts.length;
  }, [posts.length]);

  // Who sits at the board: whoever is working, waits for an answer, holds something or took part in the last two hours. A long tail of resting agents stays folded.
  const recent = posts.filter((p) => now - p.ts < 120 * MINUTE).slice(-40);
  const involved = new Set<string>();
  for (const p of recent) for (const id of [p.agentId, p.holderId, p.byId]) if (id) involved.add(id);
  const active = all.filter((a) => a.running || a.status === 'waiting' || a.status === 'blocked' || claims.some((k) => k.agentId === a.id) || involved.has(a.id));
  // Seats keep their place: an agent that changed seat every time it started or stopped would be hard to follow.
  const seated = (showAll || all.length <= 4 ? all : active).slice().sort((a, b) => a.createdAt - b.createdAt);
  const folded = all.length - seated.length;
  const seatOf = new Map<string, number>([[YOU, 0], ...seated.map((a, i) => [a.id, i + 1] as [string, number])]);
  const canFold = (folded > 0 || showAll) && all.length > 4;
  const width = size.you + seated.length * (size.seat + size.gap);
  const center = (i: number) => (i === 0 ? size.you / 2 : size.you + size.gap + (i - 1) * (size.seat + size.gap) + size.seat / 2);
  const tint = (id: string | null | undefined) => all.find((a) => a.id === id)?.avatar.color ?? 'var(--text-2)';

  // Who spoke to whom in the last quarter of an hour. A note that names nobody goes to everyone, and only the newest one is drawn that way.
  const edges: Edge[] = [];
  const talk = posts.filter((p) => now - p.ts < 10 * MINUTE && p.kind !== 'claim' && !(p.kind === 'release' && !p.by)).slice(-5);
  talk.forEach((p, n) => {
    const newest = n === talk.length - 1;
    const fresh = newest && now - p.ts < 2 * MINUTE;
    const from = p.kind === 'collision' ? p.byId : p.kind === 'release' ? YOU : (p.agentId ?? YOU);
    let to: string[] = [];
    if (p.kind === 'blocked' || p.kind === 'collision') to = p.holderId ? [p.holderId] : [];
    else if (p.kind === 'release') to = p.agentId ? [p.agentId] : [];
    else {
      to = named(p.text, seated, p.agentId).map((a) => a.id);
      if (!to.length && fresh) to = [YOU, ...seated.map((a) => a.id)].filter((id) => id !== from);
    }
    const a = from ? seatOf.get(from) : undefined;
    if (a === undefined) return;
    for (const id of to) {
      const b = seatOf.get(id);
      if (b === undefined || b === a) continue;
      const stop = p.kind === 'blocked' || p.kind === 'collision';
      edges.push({ key: `${p.id}:${id}`, from: a, to: b, color: stop ? 'var(--warn)' : tint(from), stop, fresh });
    }
  });
  const arc = (e: Edge) => {
    const x1 = center(e.from);
    const x2 = center(e.to);
    const rise = Math.min(ARC - 10, 20 + Math.abs(e.to - e.from) * 16);
    return `M ${x1} ${ARC} Q ${(x1 + x2) / 2} ${ARC - rise * 2} ${x2} ${ARC}`;
  };

  const lastBy = (id: string) => [...recent].reverse().find((p) => (p.kind === 'collision' ? p.byId : p.agentId) === id);
  const title = (id: string | null | undefined, fallback?: string) => all.find((a) => a.id === id)?.title || fallback || 'Un agente';
  const send = () => {
    const body = text.trim();
    if (!body) return;
    cmd('channelPost', { projectId: project.id, text: body });
    setText('');
  };
  const free = async (k: ChannelClaim) => {
    const ok = await askConfirm({ title: 'Liberar lo que tiene este agente', body: `«${k.what}» deja de estar apartado y otro agente podrá tomarlo. El agente que lo tenía se entera al empezar su siguiente turno.`, confirm: 'Liberar' });
    if (ok) cmd('channelRelease', { projectId: project.id, agentId: k.agentId });
  };

  const working = all.filter((a) => a.running).length;
  const summary = [`${all.length} ${all.length === 1 ? 'agente' : 'agentes'}`, working ? `${working} trabajando` : null, claims.length ? `${claims.length} ${claims.length === 1 ? 'cosa tomada' : 'cosas tomadas'}` : 'nada tomado'].filter(Boolean).join(' · ');

  return (
    <section className="board">
      <header className="page-head">
        <button className="icon-btn nav-toggle" aria-label="Abrir navegación" onClick={() => set({ navOpen: true })}>
          <MenuIcon {...ICON} />
        </button>
        <div>
          <h1>Tablero de {project.name}</h1>
          <p>{summary}</p>
        </div>
      </header>

      <div className="board-stage" ref={stage}>
        <div className="stage-inner" style={{ width: width + (canFold ? size.gap + size.you : 0) }}>
          <svg className="arcs" width={width} height={ARC} viewBox={`0 0 ${width} ${ARC}`} aria-hidden>
            {edges.map((e) => (
              <g key={e.key} className={`arc ${e.fresh ? 'arc-fresh' : ''} ${e.stop ? 'arc-stop' : ''}`} style={{ color: e.color }}>
                <path d={arc(e)} />
                <circle className="arc-end" cx={center(e.to)} cy={ARC - 2} r={3} />
                {e.fresh && (
                  <circle className="arc-dot" r={3.5}>
                    <animateMotion dur="1.8s" repeatCount="indefinite" path={arc(e)} />
                  </circle>
                )}
              </g>
            ))}
          </svg>
          <div className="seats" style={{ gap: size.gap }}>
            <div className="seat seat-you" style={{ width: size.you }}>
              <span className="you-face">
                <User size={24} strokeWidth={1.5} />
              </span>
              <span className="seat-name">Tú</span>
              <span className="seat-state">Lo que escribas abajo lo ven todos</span>
            </div>
            {seated.map((a) => {
              const claim = claims.find((k) => k.agentId === a.id);
              const last = lastBy(a.id);
              const spoke = last && now - last.ts < 20_000;
              // What it just told the others stays on its seat for a moment, like a speech bubble.
              const said = [...recent].reverse().find((p) => p.kind === 'post' && p.agentId === a.id && now - p.ts < 2 * MINUTE);
              return (
                <div key={a.id} data-seat={a.id} className={`seat ${a.running ? 'seat-on' : ''}`} style={{ '--tint': a.avatar.color, width: size.seat } as CSSProperties}>
                  <button className="seat-face" onClick={() => selectAgent(a.id)} title="Abrir este agente">
                    {spoke && <span key={last.id} className="seat-ring" />}
                    <BotAvatar avatar={a.avatar} status={a.status} size={size === NARROW ? 44 : 56} />
                  </button>
                  <button className="seat-name" onClick={() => selectAgent(a.id)} title={a.title}>
                    {a.title}
                  </button>
                  <span className="seat-state">
                    {a.running && <Orb state={orbFor(a)} color={a.avatar.color} />}
                    <span className="seat-doing" title={a.running ? a.activity : undefined}>
                      {a.running ? (a.activity ? doing(a.activity) : STATUS_LABEL[a.status]) : STATUS_LABEL[a.status]}
                    </span>
                    {a.engine === 'codex' && <span className="seat-tag">Codex</span>}
                    {a.engine === 'antigravity' && <span className="seat-tag">Antigravity</span>}
                  </span>
                  {said && (
                    <span key={said.id} className="seat-said" title={said.text}>
                      <span>{said.text}</span>
                    </span>
                  )}
                  {claim && narrow ? (
                    <button className="seat-pill" onClick={() => setDetail(a.id)} aria-label={`Ver lo que tiene ${a.title}`}>
                      <Lock size={12} strokeWidth={1.5} />
                      <span>{claim.what}</span>
                    </button>
                  ) : claim ? (
                    <div className="seat-claim">
                      <span className="seat-claim-label" title={`Lo tomó ${fmtAgo(claim.ts)}`}>
                        <Lock size={12} strokeWidth={1.5} />
                        Tiene
                      </span>
                      <span className="seat-what">{claim.what}</span>
                      {claim.paths.length > 0 ? (
                        <span className="chips">
                          {claim.paths.map((p) => (
                            <span key={p} className="path-chip mono">
                              {p}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="seat-none">Sin rutas: no bloquea archivos</span>
                      )}
                      <button className="seat-free" onClick={() => free(claim)}>
                        Liberar
                      </button>
                    </div>
                  ) : (
                    <span className="seat-none">{narrow ? 'Libre' : 'Nada tomado'}</span>
                  )}
                </div>
              );
            })}
            {canFold && (
              <button className="seat seat-more" style={{ width: size.you }} onClick={() => setShowAll((v) => !v)} title={showAll ? 'Ver solo los que están en juego' : 'Ver también a los agentes quietos'}>
                <span className="you-face mono">{showAll ? '−' : `+${folded}`}</span>
                <span className="seat-name">{showAll ? 'Menos' : folded === 1 ? 'quieto' : 'quietos'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="board-feed">
        <div className="feed-list" ref={list}>
          {posts.length === 0 && (
            <div className="feed-empty">
              <p>
                Aquí aparece lo que los agentes de este proyecto se avisan: qué toma cada uno, qué libera, cuándo Puente detiene a uno para que no pise a otro, y las notas que se dejan. {all.length < 2 ? 'Con un solo agente no hay con quién coordinarse.' : 'Todavía no han escrito nada.'}
              </p>
              {all.length < 2 && (
                <button className="btn" onClick={() => cmd('createAgent', { projectId: project.id })}>
                  Abrir otro agente aquí
                </button>
              )}
            </div>
          )}
          {posts.map((p) => (
            <FeedRow key={p.id} post={p} agents={all} title={title} />
          ))}
        </div>
        <form
          className="board-form"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <input className="filter" value={text} onChange={(e) => setText(e.target.value)} placeholder="Aviso para todos los agentes de este proyecto" aria-label="Aviso para todos los agentes de este proyecto" />
          <button className="btn btn-primary" disabled={!text.trim()} aria-label="Enviar el aviso">
            <ArrowUp className="send-icon" {...ICON} />
            <span className="send-label">Enviar</span>
          </button>
        </form>
        <p className="menu-hint">Cada agente lo ve al empezar su siguiente turno. No despierta a los que están quietos.</p>
      </div>
      {detail && <ClaimSheet claim={claims.find((k) => k.agentId === detail)} agent={all.find((a) => a.id === detail)} onClose={() => setDetail(null)} onFree={free} />}
    </section>
  );
}

/** Everything about what one agent holds, with room for a thumb: what, since when, which paths, and the way to let it go. */
function ClaimSheet({ claim, agent, onClose, onFree }: { claim?: ChannelClaim; agent?: Agent; onClose: () => void; onFree: (k: ChannelClaim) => void }) {
  useEffect(() => {
    if (!claim) onClose();
  }, [claim, onClose]);
  if (!claim) return null;
  return (
    <Dialog title={`Lo que tiene ${agent?.title ?? claim.name ?? 'el agente'}`} onClose={onClose} width={420}>
      <div className="claim-sheet">
        <p className="claim-sheet-what">{claim.what}</p>
        <p className="menu-hint">Lo tomó {fmtAgo(claim.ts)}. Mientras lo tenga, ningún otro agente puede editar estas rutas.</p>
        {claim.paths.length > 0 ? <Chips paths={claim.paths} /> : <p className="menu-hint">No dio rutas, así que Puente no bloquea archivos por esta toma.</p>}
        <div className="claim-sheet-actions">
          {agent && (
            <button
              className="btn"
              onClick={() => {
                onClose();
                selectAgent(agent.id);
              }}
            >
              Abrir agente
            </button>
          )}
          <button
            className="btn btn-primary"
            onClick={() => {
              onClose();
              onFree(claim);
            }}
          >
            Liberar
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function Chips({ paths }: { paths?: string[] }) {
  if (!paths?.length) return null;
  return (
    <span className="chips">
      {paths.map((p) => (
        <span key={p} className="path-chip mono">
          {p}
        </span>
      ))}
    </span>
  );
}

/** One line of the channel: a note as a speech bubble, anything else as a short event. */
function FeedRow({ post: p, agents, title }: { post: ChannelPost; agents: Agent[]; title: (id: string | null | undefined, fallback?: string) => string }) {
  const author = agents.find((a) => a.id === p.agentId);
  if (p.kind === 'post') {
    const mine = !p.agentId;
    return (
      <div className={`say ${mine ? 'say-you' : ''}`} style={{ '--tint': author?.avatar.color ?? 'var(--line-2)' } as CSSProperties}>
        {!mine && <span className="say-face">{author ? <BotAvatar avatar={author.avatar} status="idle" size={28} live={false} /> : null}</span>}
        <div className="say-body">
          <span className="say-head">
            <span className="say-who">{mine ? 'Tú' : title(p.agentId, p.name)}</span>
            <span className="mono">{fmtAgo(p.ts)}</span>
          </span>
          <span className="bubble">{p.text}</span>
        </div>
      </div>
    );
  }
  const who = <b>{title(p.agentId, p.name)}</b>;
  const holder = <b>{title(p.holderId, p.holder)}</b>;
  let icon: ReactNode = <Lock {...SMALL} />;
  let body: ReactNode;
  let warn = false;
  if (p.kind === 'claim') body = <>{who} tomó «{p.text}»</>;
  else if (p.kind === 'release') {
    icon = <LockOpen {...SMALL} />;
    body = p.by ? <>Liberaste lo que tenía {who}: «{p.text}»</> : <>{who} liberó «{p.text}»</>;
  } else if (p.kind === 'blocked') {
    icon = <ShieldAlert {...SMALL} />;
    warn = true;
    body =
      p.why === 'refused' ? (
        <>Puente no dejó que {who} tomara «{p.text}»: parte la tiene {holder}</>
      ) : p.why === 'busy' ? (
        <>Puente detuvo a {who}: quiso cambiar {p.text}, que {holder} está cambiando ahora</>
      ) : (
        <>Puente detuvo a {who}: quiso cambiar {p.text}, que tiene {holder}</>
      );
  } else {
    icon = <TriangleAlert {...SMALL} />;
    warn = true;
    body = (
      <>
        <b>{title(p.byId, p.name)}</b> cambió {p.text}, que tiene {holder} para «{p.what}». No se pudo detener antes: conviene revisar ese archivo
      </>
    );
  }
  return (
    <div className={`event ${warn ? 'event-warn' : ''}`}>
      <span className="event-icon">{icon}</span>
      <span className="event-text">
        {body}
        <Chips paths={p.paths} />
      </span>
      <span className="event-time mono">{fmtAgo(p.ts)}</span>
    </div>
  );
}
