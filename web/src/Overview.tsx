// The workspace at a glance. What needs you comes first, as an inbox you can
// answer without opening each agent; the rest of the fleet follows.
import { lazy, Suspense, useEffect } from 'react';
import { BellRing, ChevronRight, FolderPlus, Laptop, Menu as MenuIcon, MoreHorizontal, Plus, Square, UserRound, X } from 'lucide-react';
import { BotAvatar } from './BotAvatar';
import { Permission, removalItems } from './AgentView';
import { ContextMeter, Elapsed, Menu, Orb, orbFor } from './ui';
import { STATUS_LABEL, fmtAgo, fmtCost, ownUsd, planUse } from './format';
import { cmd, enableNotifications, loadOthers, openExternal, openModal, pushSupport, selectAgent, set, useStore, visitHost, type Agent, type Project, type RemoteAgent, type RemoteHost, type Status } from './store';

const Demo = lazy(() => import('./Demo'));

const ICON = { size: 16, strokeWidth: 1.5 } as const;

const GROUPS: { title: string; statuses: Status[] }[] = [
  { title: 'Trabajando', statuses: ['thinking', 'working'] },
  { title: 'Listos para revisar', statuses: ['done'] },
  { title: 'Quietos', statuses: ['idle'] },
];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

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
    ? [working ? plural(working, 'trabajando', 'trabajando') : null, needs.length ? plural(needs.length, 'te necesita', 'te necesitan') : null, !working && !needs.length ? 'Nadie trabajando' : null, `${fmtCost(cost)} en total`, ...(others ?? []).filter((h) => h.agents.length).map((h) => `${h.agents.length} en ${h.name}`)]
        .filter(Boolean)
        .join(' · ')
    : plural(mine.length, 'proyecto', 'proyectos');

  return (
    <section className="overview">
      <header className="page-head">
        <button className="icon-btn nav-toggle" aria-label="Abrir navegación" onClick={() => set({ navOpen: true })}>
          <MenuIcon {...ICON} />
        </button>
        <div>
          <h1>{workspace?.name ?? 'Resumen'}</h1>
          <p>{summary}</p>
        </div>
        <button className="btn" onClick={onAddProject} title="Agregar proyecto" aria-label="Agregar proyecto">
          <FolderPlus {...ICON} />
          <span>Agregar proyecto</span>
        </button>
      </header>

      <div className="page">
        <PushHint />
        {mine.length === 0 ? (
          <Welcome onAddProject={onAddProject} />
        ) : fleet.length === 0 && !mixed ? (
          <div className="empty">
            <p>Todavía no hay agentes en este workspace</p>
            <div className="empty-actions">
              {mine.slice(0, 4).map((p) => (
                <button key={p.id} className="btn" onClick={() => cmd('createAgent', { projectId: p.id })}>
                  <Plus {...ICON} />
                  <span>Agente en {p.name}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {needs.length + awayNeeds.length > 0 && (
              <section className="fleet-group inbox">
                <h2>
                  Te necesitan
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
      <h2>Otros agentes</h2>
      <div className="fleet">
        {hermes.installed && (
          <article className="card">
            <button className="card-open" onClick={() => openExternal('hermes')} aria-label="Abrir Hermes" />
            <div className="card-top">
              <span className="ext-badge">H</span>
              <div className="card-id">
                <h3>Hermes</h3>
                <p>Nous Research</p>
              </div>
            </div>
            <p className="card-line">
              <i className={`ext-dot ext-${noModel ? 'unknown' : hermes.gateway}`} />
              {hermes.busy ? 'Contestando un mensaje' : noModel ? 'Sin modelo configurado' : hermes.gateway === 'up' ? 'Gateway activo' : hermes.gateway === 'down' ? 'Gateway detenido' : 'No se sabe si el gateway corre'}
            </p>
            <div className="card-foot">
              <span>{hermes.apiUp ? 'Chat con memoria' : hermes.apiEnabled ? 'Su servidor API no responde' : 'Servidor API sin activar'}</span>
            </div>
          </article>
        )}
        {grok.installed && (
          <article className="card">
            <button className="card-open" onClick={() => openExternal('grok')} aria-label="Abrir Grok Bot" />
            <div className="card-top">
              <span className="ext-badge">G</span>
              <div className="card-id">
                <h3>Grok Bot</h3>
                <p>xAI</p>
              </div>
            </div>
            <p className="card-line">
              <i className={`ext-dot ext-${grok.running ? 'up' : 'down'}`} />
              {grok.running ? 'La app está abierta' : 'La app está cerrada'}
            </p>
            <div className="card-foot">
              <span>Solo se le puede dejar un mensaje escrito</span>
            </div>
          </article>
        )}
      </div>
    </section>
  );
}

/** On a phone or tablet, the offer to be told when an agent needs you, where it cannot be missed. */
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
        <h2>Avisos en este dispositivo</h2>
        {support === 'install' ? (
          <p>Para que Puente te avise con la app cerrada, agrégalo a la pantalla de inicio: toca Compartir y luego «Agregar a inicio». Después ábrelo desde ese icono y activa los avisos.</p>
        ) : (
          <p>Recibe un aviso cuando un agente te necesite o termine, aunque Puente esté cerrado.</p>
        )}
        {support === 'ready' && (
          <button className="btn btn-primary" onClick={enableNotifications}>
            Activar avisos
          </button>
        )}
      </div>
      <button className="icon-btn" aria-label="Ahora no" title="Ahora no" onClick={() => set({ pushHintOff: true })}>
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
          Abrir
          <ChevronRight size={14} strokeWidth={1.5} />
        </span>
      </button>
      {agent.status === 'blocked' ? (
        <div className="ask ask-error">
          <div className="ask-head">
            <h3>Se detuvo con un error</h3>
            <p>{agent.error || 'Abre la conversación para ver qué pasó'}</p>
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
    <span className={`where ${here ? 'where-here' : ''}`} title={here ? 'Corre en esta máquina' : `Corre en ${name}`}>
      <Laptop size={11} strokeWidth={1.5} />
      {name}
    </span>
  );
}

/** An agent of another machine. Opening it shows that machine's Puente, on that agent. */
function AwayCard({ host, agent }: { host: RemoteHost; agent: RemoteAgent }) {
  const running = agent.status === 'thinking' || agent.status === 'working';
  const line = running ? agent.activity || STATUS_LABEL[agent.status] : agent.summary || `Última actividad ${fmtAgo(agent.updatedAt)}`;
  return (
    <article className={`card card-${agent.status} card-away`}>
      <button className="card-open" onClick={() => visitHost(host, agent.id)} aria-label={`Abrir ${agent.title} en ${host.name}`} />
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
          Abrir en {host.name}
          <ChevronRight size={14} strokeWidth={1.5} />
        </span>
      </button>
      <div className={`ask ${agent.status === 'blocked' ? 'ask-error' : ''}`}>
        <div className="ask-head">
          <h3>{agent.status === 'blocked' ? 'Se detuvo con un error' : agent.waitingOn || 'Espera tu respuesta'}</h3>
          <p>{agent.status === 'blocked' ? agent.error || `Abre la conversación en ${host.name} para ver qué pasó` : `Se contesta en ${host.name}: las aprobaciones no viajan de una máquina a otra.`}</p>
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
      {quiet.map((h) => (h.note === 'old' ? `${h.name} tiene un Puente anterior a esta lista: actualízalo allá para ver aquí sus agentes.` : `${h.name} está encendida, pero su Puente no contestó la lista de agentes.`)).join(' ')}
    </p>
  );
}

function AgentCard({ agent, project, where = '' }: { agent: Agent; project: Project; where?: string }) {
  const line = agent.running ? agent.activity || STATUS_LABEL[agent.status] : agent.summary || (agent.sessionId ? `Última actividad ${fmtAgo(agent.updatedAt)}` : 'Sin instrucciones todavía');
  return (
    <article className={`card card-${agent.status}`}>
      <button className="card-open" onClick={() => selectAgent(agent.id)} aria-label={`Abrir ${agent.title}`} />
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
          <button className="icon-btn card-stop" title="Interrumpir" aria-label="Interrumpir" onClick={() => cmd('interrupt', { agentId: agent.id })}>
            <Square size={12} strokeWidth={0} fill="currentColor" />
          </button>
        )}
        <Menu
          items={removalItems(agent)}
          align="end"
          width={280}
          trigger={(p) => (
            // The card itself is one big button underneath: this one sits above it.
            <button {...p} className="icon-btn" style={{ position: 'relative', pointerEvents: 'auto' }} title="Archivar o eliminar" aria-label={`Archivar o eliminar ${agent.title}`}>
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
        <h2>Tus agentes en un solo lugar</h2>
        <p>Conecta una cuenta de agente y agrega una carpeta de esta máquina para empezar.</p>
        <div className="welcome-actions">
          <button className="btn btn-primary btn-lg" onClick={() => openModal({ kind: 'subscriptions' })}>
            <UserRound {...ICON} />
            <span>Conectar una cuenta</span>
          </button>
          <button className="btn btn-lg" onClick={onAddProject}>
            <FolderPlus {...ICON} />
            <span>Agregar proyecto</span>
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
