// The workspace at a glance. What needs you comes first, as an inbox you can
// answer without opening each agent; the rest of the fleet follows.
import { lazy, Suspense, useEffect } from 'react';
import { BellRing, ChevronRight, FolderPlus, Laptop, Menu as MenuIcon, MoreHorizontal, Plus, Square, UserRound, X, TriangleAlert } from 'lucide-react';
import { BotAvatar } from './BotAvatar';
import { Permission, removalItems } from './AgentView';
import { ContextMeter, Elapsed, Menu, Orb, orbFor } from './ui';
import { STATUS_LABEL, fmtAgo, fmtCost, ownUsd, planUse } from './format';
import { t, tc } from './i18n';
import { cmd, enableNotifications, loadOthers, openExternal, openModal, pushSupport, selectAgent, set, useStore, visitHost, type Agent, type Project, type RemoteAgent, type RemoteHost, type Status } from './store';

const Demo = lazy(() => import('./Demo'));

const ICON = { size: 16, strokeWidth: 1.5 } as const;

const GROUPS: { title: string; statuses: Status[] }[] = [
  { title: t('Working'), statuses: ['thinking', 'working'] },
  { title: t('Ready for review'), statuses: ['done'] },
  { title: tc('group', 'Idle'), statuses: ['idle'] },
];

export function Overview() {
  const onAddProject = () => openModal({ kind: 'add' });
  const workspaces = useStore((s) => s.workspaces);
  const workspaceId = useStore((s) => s.workspaceId);
  const projects = useStore((s) => s.projects);
  const agents = useStore((s) => s.agents);

  const workspace = workspaces.find((w) => w.id === workspaceId);
  const mine = projects.filter((p) => p.workspaceId === workspaceId);
  const byId = new Map(mine.map((p) => [p.id, p]));
  const fleet = agents.filter((a) => byId.has(a.projectId));
  const count = (s: Status[]) => fleet.filter((a) => s.includes(a.status)).length;
  const used = planUse(fleet);
  const cost = used.claude.usd + used.chatgpt.usd;
  const needs = fleet.filter((a) => a.status === 'waiting' || a.status === 'blocked').sort((a, b) => a.updatedAt - b.updatedAt);

  // The other machines' agents sit in the same groups as this one's, each marked with where it runs.
  const others = useStore((s) => s.others);
  const hereName = useStore((s) => s.host?.name?.split('.')[0]) ?? '';
  useEffect(() => {
    loadOthers();
    const timer = setInterval(() => !document.hidden && loadOthers(), 8000);
    return () => clearInterval(timer);
  }, []);
  const away = (others ?? []).flatMap((h) => h.agents.map((agent) => ({ host: h, agent })));
  const awayNeeds = away.filter((x) => x.agent.status === 'waiting' || x.agent.status === 'blocked');
  const mixed = away.length > 0;

  const working = count(['thinking', 'working']);
  const summary = fleet.length
    ? [
        working ? t('{n} working', { n: working }) : null,
        needs.length ? (needs.length === 1 ? t('{n} needs you', { n: needs.length }) : t('{n} need you', { n: needs.length })) : null,
        !working && !needs.length ? t('No one working') : null,
        t('{cost} total', { cost: fmtCost(cost) }),
        ...(others ?? []).filter((h) => h.agents.length).map((h) => t('{n} on {host}', { n: h.agents.length, host: h.name })),
      ]
        .filter(Boolean)
        .join(' · ')
    : mine.length === 1
      ? t('{n} project', { n: mine.length })
      : t('{n} projects', { n: mine.length });

  return (
    <section className="overview">
      <header className="page-head">
        <button className="icon-btn nav-toggle" aria-label={t('Open navigation')} onClick={() => set({ navOpen: true })}>
          <MenuIcon {...ICON} />
        </button>
        <div>
          <h1>{workspace?.name ?? t('Overview')}</h1>
          <p>{summary}</p>
        </div>
        <button className="btn" onClick={onAddProject} title={t('Add project')} aria-label={t('Add project')}>
          <FolderPlus {...ICON} />
          <span>{t('Add project')}</span>
        </button>
      </header>

      <div className="page">
        <StoreNotices />
        <PushHint />
        {mine.length === 0 ? (
          <Welcome onAddProject={onAddProject} />
        ) : fleet.length === 0 && !mixed ? (
          <div className="empty">
            <p>{t('No agents in this workspace yet')}</p>
            <div className="empty-actions">
              {mine.slice(0, 4).map((p) => (
                <button key={p.id} className="btn" onClick={() => cmd('createAgent', { projectId: p.id })}>
                  <Plus {...ICON} />
                  <span>{t('Agent in {name}', { name: p.name })}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {needs.length + awayNeeds.length > 0 && (
              <section className="fleet-group inbox">
                <h2>
                  {tc('group', 'Needs you')}
                  <span className="mono">{needs.length + awayNeeds.length}</span>
                </h2>
                {needs.map((a) => (
                  <Need key={a.id} agent={a} project={byId.get(a.projectId)!} />
                ))}
                {awayNeeds.map(({ host, agent }) => (
                  <AwayNeed key={`${host.name}-${agent.id}`} host={host} agent={agent} />
                ))}
              </section>
            )}
            {GROUPS.map((g) => {
              const list = fleet.filter((a) => g.statuses.includes(a.status)).sort((a, b) => b.updatedAt - a.updatedAt);
              const awayList = away.filter((x) => g.statuses.includes(x.agent.status)).sort((a, b) => b.agent.updatedAt - a.agent.updatedAt);
              if (!list.length && !awayList.length) return null;
              return (
                <section key={g.title} className="fleet-group">
                  <h2>
                    {g.title}
                    <span className="mono">{list.length + awayList.length}</span>
                  </h2>
                  <div className="fleet">
                    {list.map((a) => (
                      <AgentCard key={a.id} agent={a} project={byId.get(a.projectId)!} where={mixed ? hereName : ''} />
                    ))}
                    {awayList.map(({ host, agent }) => (
                      <AwayCard key={`${host.name}-${agent.id}`} host={host} agent={agent} />
                    ))}
                  </div>
                </section>
              );
            })}
          </>
        )}
        <AwayNotes hosts={others} />
        <OtherAgents />
      </div>
    </section>
  );
}

/** Hermes and Grok Bot, when this machine has them: not Claude Code, but part of the same fleet. */
function OtherAgents() {
  const external = useStore((s) => s.external);
  if (!external || (!external.hermes.installed && !external.grok.installed)) return null;
  const { hermes, grok } = external;
  // Up, and still unable to answer: that is what the card has to say.
  const noModel = hermes.gateway !== 'down' && hermes.trouble === 'no-model';
  return (
    <section className="fleet-group other-agents">
      <h2>{t('Other agents')}</h2>
      <div className="fleet">
        {hermes.installed && (
          <article className="card">
            <button className="card-open" onClick={() => openExternal('hermes')} aria-label={t('Open {name}', { name: 'Hermes' })} />
            <div className="card-top">
              <span className="ext-badge">H</span>
              <div className="card-id">
                <h3>Hermes</h3>
                <p>Nous Research</p>
              </div>
            </div>
            <p className="card-line">
              <i className={`ext-dot ext-${noModel ? 'unknown' : hermes.gateway}`} />
              {hermes.busy ? t('Answering a message') : noModel ? t('No model configured') : hermes.gateway === 'up' ? t('Gateway running') : hermes.gateway === 'down' ? t('Gateway stopped') : t('Unknown whether the gateway is running')}
            </p>
            <div className="card-foot">
              <span>{hermes.apiUp ? t('Chat with memory') : hermes.apiEnabled ? t('Its API server is not responding') : t('API server not enabled')}</span>
            </div>
          </article>
        )}
        {grok.installed && (
          <article className="card">
            <button className="card-open" onClick={() => openExternal('grok')} aria-label={t('Open {name}', { name: 'Grok Bot' })} />
            <div className="card-top">
              <span className="ext-badge">G</span>
              <div className="card-id">
                <h3>Grok Bot</h3>
                <p>xAI</p>
              </div>
            </div>
            <p className="card-line">
              <i className={`ext-dot ext-${grok.running ? 'up' : 'down'}`} />
              {grok.running ? t('The app is open') : t('The app is closed')}
            </p>
            <div className="card-foot">
              <span>{t('You can only leave it a written message')}</span>
            </div>
          </article>
        )}
      </div>
    </section>
  );
}

/** On a phone or tablet, the offer to be told when an agent needs you, where it cannot be missed. */
/** A file of the saved state was damaged: said until the person closes it, since it explains what is missing. */
function StoreNotices() {
  const notices = useStore((s) => s.notices);
  const seen = useStore((s) => s.noticesSeen);
  const fresh = notices.slice(seen);
  if (!fresh.length) return null;
  return (
    <aside className="push-hint store-notice" role="alert">
      <TriangleAlert {...ICON} />
      <div>
        <h2>{t('Something happened to your saved data')}</h2>
        {fresh.map((text, i) => (
          <p key={i}>{text}</p>
        ))}
      </div>
      <button className="icon-btn" aria-label={t('Close')} title={t('Close')} onClick={() => set({ noticesSeen: notices.length })}>
        <X {...ICON} />
      </button>
    </aside>
  );
}

function PushHint() {
  const pushOn = useStore((s) => s.pushOn);
  const off = useStore((s) => s.pushHintOff);
  const support = pushSupport();
  const handheld = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (pushOn || off || support === 'none' || !handheld) return null;
  return (
    <aside className="push-hint">
      <BellRing {...ICON} />
      <div>
        <h2>{t('Notifications on this device')}</h2>
        {support === 'install' ? (
          <p>{t('For Puente to notify you with the app closed, add it to your home screen: tap Share, then "Add to Home Screen". After that, open it from that icon and turn on notifications.')}</p>
        ) : (
          <p>{t('Get a notification when an agent needs you or finishes, even with Puente closed.')}</p>
        )}
        {support === 'ready' && (
          <button className="btn btn-primary" onClick={enableNotifications}>
            {t('Turn on notifications')}
          </button>
        )}
      </div>
      <button className="icon-btn" aria-label={t('Not now')} title={t('Not now')} onClick={() => set({ pushHintOff: true })}>
        <X {...ICON} />
      </button>
    </aside>
  );
}

/** One agent that is waiting on you, with its request answerable in place. */
function Need({ agent, project }: { agent: Agent; project: Project }) {
  return (
    <article className="need">
      <button className="need-head" onClick={() => selectAgent(agent.id)}>
        <BotAvatar avatar={agent.avatar} status={agent.status} size={28} />
        <span className="need-title">{agent.title}</span>
        <span className="need-project">{project.name}</span>
        <span className="need-open">
          {tc('verb', 'Open')}
          <ChevronRight size={14} strokeWidth={1.5} />
        </span>
      </button>
      {agent.status === 'blocked' ? (
        <div className="ask ask-error">
          <div className="ask-head">
            <h3>{t('Stopped with an error')}</h3>
            <p>{agent.error || t('Open the conversation to see what happened')}</p>
          </div>
        </div>
      ) : (
        agent.pending.map((req) => <Permission key={req.id} agent={agent} project={project} req={req} />)
      )}
    </article>
  );
}

/** Where an agent runs, for lists that mix machines. */
function Where({ name, here }: { name: string; here?: boolean }) {
  return (
    <span className={`where ${here ? 'where-here' : ''}`} title={here ? t('Runs on this machine') : t('Runs on {name}', { name })}>
      <Laptop size={11} strokeWidth={1.5} />
      {name}
    </span>
  );
}

/** An agent of another machine. Opening it shows that machine's Puente, on that agent. */
function AwayCard({ host, agent }: { host: RemoteHost; agent: RemoteAgent }) {
  const running = agent.status === 'thinking' || agent.status === 'working';
  const line = running ? agent.activity || STATUS_LABEL[agent.status] : agent.summary || t('Last active {when}', { when: fmtAgo(agent.updatedAt) });
  return (
    <article className={`card card-${agent.status} card-away`}>
      <button className="card-open" onClick={() => visitHost(host, agent.id)} aria-label={t('Open {name} on {host}', { name: agent.title, host: host.name })} />
      <div className="card-top">
        <BotAvatar avatar={agent.avatar} status={agent.status} size={56} />
        <div className="card-id">
          <h3>{agent.title}</h3>
          <p>
            {agent.project}
            {agent.engine === 'codex' && <span className="engine">Codex</span>}
            {agent.engine === 'antigravity' && <span className="engine">Antigravity</span>}
          </p>
        </div>
      </div>
      <p className="card-line">{line}</p>
      <div className="card-foot">
        <Where name={host.name} />
        <span className="card-spacer" />
        <span className="mono">{fmtCost(agent.usd)}</span>
      </div>
    </article>
  );
}

/** An agent of another machine that waits for the person. It is answered there: approvals do not travel between machines. */
function AwayNeed({ host, agent }: { host: RemoteHost; agent: RemoteAgent }) {
  return (
    <article className="need">
      <button className="need-head" onClick={() => visitHost(host, agent.id)}>
        <BotAvatar avatar={agent.avatar} status={agent.status} size={28} />
        <span className="need-title">{agent.title}</span>
        <span className="need-project">
          {agent.project} <Where name={host.name} />
        </span>
        <span className="need-open">
          {t('Open on {host}', { host: host.name })}
          <ChevronRight size={14} strokeWidth={1.5} />
        </span>
      </button>
      <div className={`ask ${agent.status === 'blocked' ? 'ask-error' : ''}`}>
        <div className="ask-head">
          <h3>{agent.status === 'blocked' ? t('Stopped with an error') : agent.waitingOn || t('Waiting for your answer')}</h3>
          <p>{agent.status === 'blocked' ? agent.error || t('Open the conversation on {host} to see what happened', { host: host.name }) : t('Answer it on {host}: approvals do not travel between machines.', { host: host.name })}</p>
        </div>
      </div>
    </article>
  );
}

/** Machines that are on but whose agents could not be listed, so their absence is not read as "nothing there". */
function AwayNotes({ hosts }: { hosts: RemoteHost[] | null }) {
  const quiet = (hosts ?? []).filter((h) => h.note);
  if (!quiet.length) return null;
  return (
    <p className="machine-note away-note">
      {quiet.map((h) => (h.note === 'old' ? t('{host} runs a Puente from before this list existed: update it there to see its agents here.', { host: h.name }) : t('{host} is on, but its Puente did not return its list of agents.', { host: h.name }))).join(' ')}
    </p>
  );
}

function AgentCard({ agent, project, where = '' }: { agent: Agent; project: Project; where?: string }) {
  const line = agent.running ? agent.activity || STATUS_LABEL[agent.status] : agent.summary || (agent.sessionId ? t('Last active {when}', { when: fmtAgo(agent.updatedAt) }) : t('No instructions yet'));
  return (
    <article className={`card card-${agent.status}`}>
      <button className="card-open" onClick={() => selectAgent(agent.id)} aria-label={t('Open {name}', { name: agent.title })} />
      <div className="card-top">
        <BotAvatar avatar={agent.avatar} status={agent.status} size={56} />
        <div className="card-id">
          <h3>{agent.title}</h3>
          <p>
            {project.name}
            {agent.engine === 'codex' && <span className="engine">Codex</span>}
            {agent.engine === 'antigravity' && <span className="engine">Antigravity</span>}
            {agent.worktree && <span className="mono"> · {agent.worktree.branch}</span>}
          </p>
        </div>
        {agent.running && (
          <button className="icon-btn card-stop" title={t('Interrupt')} aria-label={t('Interrupt')} onClick={() => cmd('interrupt', { agentId: agent.id })}>
            <Square size={12} strokeWidth={0} fill="currentColor" />
          </button>
        )}
        <Menu
          items={removalItems(agent)}
          align="end"
          width={280}
          trigger={(p) => (
            // The card itself is one big button underneath: this one sits above it.
            <button {...p} className="icon-btn" style={{ position: 'relative', pointerEvents: 'auto' }} title={t('Archive or delete')} aria-label={t('Archive or delete {name}', { name: agent.title })}>
              <MoreHorizontal size={16} strokeWidth={1.5} />
            </button>
          )}
        />
      </div>
      <p className="card-line">
        {agent.running && <Orb state={orbFor(agent)} label={STATUS_LABEL[agent.status]} color={agent.avatar.color} />}
        {line}
      </p>
      <div className="card-foot">
        <ContextMeter context={agent.context} ticks={16} />
        <span className="mono">{agent.context ? `${Math.round((agent.context.used / agent.context.max) * 100)}%` : '—'}</span>
        {where && <Where name={where} here />}
        <span className="card-spacer" />
        {agent.running && agent.turnStartedAt > 0 && <Elapsed since={agent.turnStartedAt} />}
        <span className="mono">{fmtCost(ownUsd(agent))}</span>
      </div>
    </article>
  );
}

function Welcome({ onAddProject }: { onAddProject: () => void }) {
  return (
    <div className="welcome">
      <div className="welcome-copy">
        <h2>{t('Your agents in one place')}</h2>
        <p>{t('Connect an agent account and add a folder from this machine to get started.')}</p>
        <div className="welcome-actions">
          <button className="btn btn-primary btn-lg" onClick={() => openModal({ kind: 'subscriptions' })}>
            <UserRound {...ICON} />
            <span>{t('Connect an account')}</span>
          </button>
          <button className="btn btn-lg" onClick={onAddProject}>
            <FolderPlus {...ICON} />
            <span>{t('Add project')}</span>
          </button>
        </div>
      </div>
      <div className="welcome-stage" aria-hidden>
        <Suspense fallback={null}>
          <Demo />
        </Suspense>
      </div>
    </div>
  );
}
