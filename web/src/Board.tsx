// The project's board: its agents side by side with what each one holds, arcs
// for who is talking to whom, and below, everything they write on the channel.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowUp, Lock, LockOpen, Menu as MenuIcon, ShieldAlert, TriangleAlert, User } from 'lucide-react';
import { BotAvatar } from './BotAvatar';
import { Dialog, Orb, askConfirm, orbFor } from './ui';
import { STATUS_LABEL, fmtAgo } from './format';
import { cmd, selectAgent, set, useStore, type Agent, type ChannelClaim, type ChannelPost, type Project } from './store';
import { t, tc, tx } from './i18n';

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
  if (tool === 'mcp__puente__claim') return t('Claiming work');
  if (tool === 'mcp__puente__release') return t('Releasing');
  if (tool === 'mcp__puente__channel_post') return t('Writing on the channel');
  if (tool === 'mcp__puente__channel_read') return t('Reading the channel');
  if (tool === 'mcp__puente__codex') return t('Handing work to Codex');
  if (tool === 'mcp__puente__spawn_agent') return t('Launching another agent');
  if (tool === 'mcp__puente__agents_wait') return t('Waiting for its agents');
  if (tool === 'mcp__puente__agent_message') return t('Writing to its agent');
  if (tool === 'mcp__puente__set_title') return t('Naming the conversation');
  if (tool === 'mcp__puente__claude' || tool === 'claude') return t('Consulting Claude');
  if (tool === 'ToolSearch') return t('Looking for tools');
  if (['Edit', 'MultiEdit', 'Write', 'NotebookEdit'].includes(tool)) return file ? t('Editing {file}', { file }) : t('Editing');
  if (tool === 'Read') return file ? t('Reading {file}', { file }) : t('Reading');
  if (tool === 'Grep' || tool === 'Glob') return t('Searching the project');
  if (tool === 'Bash') return t('Running a command');
  if (tool === 'WebSearch' || tool === 'WebFetch') return t('Checking the web');
  if (tool === 'Agent' || tool === 'Task') return t('With a subagent');
  if (tool.startsWith('mcp__')) return t('Using a tool');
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
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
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
  const title = (id: string | null | undefined, fallback?: string) => all.find((a) => a.id === id)?.title || fallback || t('An agent');
  const send = () => {
    const body = text.trim();
    if (!body) return;
    cmd('channelPost', { projectId: project.id, text: body });
    setText('');
  };
  const free = async (k: ChannelClaim) => {
    const ok = await askConfirm({ title: t('Release what this agent holds'), body: t('"{what}" is no longer set aside and another agent will be able to claim it. The agent that held it finds out when its next turn starts.', { what: k.what }), confirm: t('Release') });
    if (ok) cmd('channelRelease', { projectId: project.id, agentId: k.agentId });
  };

  const working = all.filter((a) => a.running).length;
  const summary = [
    all.length === 1 ? t('{n} agent', { n: all.length }) : t('{n} agents', { n: all.length }),
    working ? t('{n} working', { n: working }) : null,
    claims.length === 0 ? t('nothing claimed') : claims.length === 1 ? t('{n} thing claimed', { n: claims.length }) : t('{n} things claimed', { n: claims.length }),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className="board">
      <header className="page-head">
        <button className="icon-btn nav-toggle" aria-label={t('Open navigation')} onClick={() => set({ navOpen: true })}>
          <MenuIcon {...ICON} />
        </button>
        <div>
          <h1>{t('Board for {name}', { name: project.name })}</h1>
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
              <span className="seat-name">{t('You')}</span>
              <span className="seat-state">{t('Everyone sees what you write below')}</span>
            </div>
            {seated.map((a) => {
              const claim = claims.find((k) => k.agentId === a.id);
              const last = lastBy(a.id);
              const spoke = last && now - last.ts < 20_000;
              // What it just told the others stays on its seat for a moment, like a speech bubble.
              const said = [...recent].reverse().find((p) => p.kind === 'post' && p.agentId === a.id && now - p.ts < 2 * MINUTE);
              return (
                <div key={a.id} data-seat={a.id} className={`seat ${a.running ? 'seat-on' : ''}`} style={{ '--tint': a.avatar.color, width: size.seat } as CSSProperties}>
                  <button className="seat-face" onClick={() => selectAgent(a.id)} title={t('Open this agent')}>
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
                    {a.unguarded && (
                      <span className="seat-tag seat-unguarded" title={t('Puente could not get this engine to ask before it changes a file, so it cannot stop it from changing one another agent holds. It still reports such a change afterwards, on the board. Reason: {why}', { why: a.unguarded })}>
                        {t('Not blocked')}
                      </span>
                    )}
                  </span>
                  {said && (
                    <span key={said.id} className="seat-said" title={said.text}>
                      <span>{said.text}</span>
                    </span>
                  )}
                  {claim && narrow ? (
                    <button className="seat-pill" onClick={() => setDetail(a.id)} aria-label={t('See what {name} holds', { name: a.title })}>
                      <Lock size={12} strokeWidth={1.5} />
                      <span>{claim.what}</span>
                    </button>
                  ) : claim ? (
                    <div className="seat-claim">
                      <span className="seat-claim-label" title={t('Claimed {ago}', { ago: fmtAgo(claim.ts) })}>
                        <Lock size={12} strokeWidth={1.5} />
                        {t('Holds')}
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
                        <span className="seat-none">{t('No paths: it does not lock any files')}</span>
                      )}
                      <button className="seat-free" onClick={() => free(claim)}>
                        {t('Release')}
                      </button>
                    </div>
                  ) : (
                    <span className="seat-none">{narrow ? tc('seat', 'Free') : t('Nothing claimed')}</span>
                  )}
                </div>
              );
            })}
            {canFold && (
              <button className="seat seat-more" style={{ width: size.you }} onClick={() => setShowAll((v) => !v)} title={showAll ? t('Show only the ones in play') : t('Show the idle agents too')}>
                <span className="you-face mono">{showAll ? '−' : `+${folded}`}</span>
                <span className="seat-name">{showAll ? t('Fewer') : folded === 1 ? tc('one agent', 'idle') : tc('several agents', 'idle')}</span>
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
                {t('This is where the agents of this project keep each other posted: what each one claims, what it releases, when Puente stops one so it does not step on another, and the notes they leave.')} {all.length < 2 ? t('With a single agent there is nobody to coordinate with.') : t('They have not written anything yet.')}
              </p>
              {all.length < 2 && (
                <button className="btn" onClick={() => cmd('createAgent', { projectId: project.id })}>
                  {t('Open another agent here')}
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
          <input className="filter" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Notice for all the agents of this project')} aria-label={t('Notice for all the agents of this project')} />
          <button className="btn btn-primary" disabled={!text.trim()} aria-label={t('Send the notice')}>
            <ArrowUp className="send-icon" {...ICON} />
            <span className="send-label">{t('Send')}</span>
          </button>
        </form>
        <p className="menu-hint">{t('Each agent sees it when its next turn starts. It does not wake the idle ones.')}</p>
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
    <Dialog title={t('What {name} holds', { name: agent?.title ?? claim.name ?? t('the agent') })} onClose={onClose} width={420}>
      <div className="claim-sheet">
        <p className="claim-sheet-what">{claim.what}</p>
        <p className="menu-hint">{t('Claimed {ago}. While the agent holds it, no other agent can edit these paths.', { ago: fmtAgo(claim.ts) })}</p>
        {claim.paths.length > 0 ? <Chips paths={claim.paths} /> : <p className="menu-hint">{t('It gave no paths, so Puente does not lock any files for this claim.')}</p>}
        <div className="claim-sheet-actions">
          {agent && (
            <button
              className="btn"
              onClick={() => {
                onClose();
                selectAgent(agent.id);
              }}
            >
              {t('Open agent')}
            </button>
          )}
          <button
            className="btn btn-primary"
            onClick={() => {
              onClose();
              onFree(claim);
            }}
          >
            {t('Release')}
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
            <span className="say-who">{mine ? t('You') : title(p.agentId, p.name)}</span>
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
  if (p.kind === 'claim') body = tx('{who} claimed "{what}"', { who, what: p.text });
  else if (p.kind === 'release') {
    icon = <LockOpen {...SMALL} />;
    body = p.by ? tx('You released what {who} held: "{what}"', { who, what: p.text }) : tx('{who} released "{what}"', { who, what: p.text });
  } else if (p.kind === 'blocked') {
    icon = <ShieldAlert {...SMALL} />;
    warn = true;
    body =
      p.why === 'refused'
        ? tx('Puente did not let {who} claim "{what}": {holder} holds part of it', { who, what: p.text, holder })
        : p.why === 'busy'
          ? tx('Puente stopped {who}: it tried to change {path}, which {holder} is changing right now', { who, path: p.text, holder })
          : tx('Puente stopped {who}: it tried to change {path}, which {holder} holds', { who, path: p.text, holder });
  } else {
    icon = <TriangleAlert {...SMALL} />;
    warn = true;
    body = tx('{who} changed {path}, which {holder} holds for "{what}". It could not be stopped in time: that file is worth reviewing', { who: <b>{title(p.byId, p.name)}</b>, path: p.text, holder, what: p.what });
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
