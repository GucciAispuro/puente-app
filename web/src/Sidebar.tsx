// Navigation: workspace switcher, projects and their agents.
import { useEffect } from 'react';
import { Bell, BellOff, ChevronRight, Pin, PinOff, ChevronsUpDown, Code, FileDiff, FolderOpen, FolderPlus, GitBranch, Building2, ChartColumn, History, Laptop, LayoutGrid, MessagesSquare, MonitorCog, Moon, Plug, MoreHorizontal, Pencil, Plus, RadioTower, RefreshCw, Search, SquareTerminal, Sun, Trash2, ArrowRightLeft, GitFork, UserRound } from 'lucide-react';
import { BotAvatar } from './BotAvatar';
import { Menu, askConfirm, askText, type MenuItem } from './ui';
import { fmtCost, fmtCostBrief, fmtTokensBrief, ownUsd, planUse } from './format';
import { api, cmd, framed, get, hostHint, isLocal, loadHosts, loadOthers, openExternal, openMachine, openOffice, openUsage, openModal, selectAgent, selectWorkspace, set, toast, toggleNotify, useStore, visitHost, type Agent, type Project, openBoard } from './store';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

const SHORT: Record<string, string> = { thinking: 'trabajando', working: 'trabajando', waiting: 'te necesita', blocked: 'se detuvo', done: 'listo' };

const openOnHost = (projectId: string, target: 'editor' | 'folder' | 'terminal') => api('/api/open', { projectId, target }).catch((e) => toast(e.message));

export function Sidebar() {
  const onAddProject = () => openModal({ kind: 'add' });
  const onSessions = (projectId: string) => openModal({ kind: 'sessions', projectId });
  const workspaces = useStore((s) => s.workspaces);
  const workspaceId = useStore((s) => s.workspaceId);
  const projects = useStore((s) => s.projects);
  const agents = useStore((s) => s.agents);
  const agentId = useStore((s) => s.agentId);
  const collapsed = useStore((s) => s.collapsed);
  const connected = useStore((s) => s.connected);
  const host = useStore((s) => s.host);
  const hosts = useStore((s) => s.hosts);
  const limits = useStore((s) => s.limits);
  const theme = useStore((s) => s.theme);
  const notify = useStore((s) => s.notify);
  const showAll = useStore((s) => s.showAll);
  const section = useStore((s) => s.section);
  const external = useStore((s) => s.external);
  // Its gateway is up and it still cannot answer: saying «activo» there would mislead.
  const hermesAils = external?.hermes.gateway !== 'down' && external?.hermes.trouble === 'no-model';

  // The other machines are looked for when the app opens, so the list is there by the time it is asked for.
  useEffect(() => loadHosts(), []);
  const others = (hosts || []).filter((h) => !h.self);
  const hostItems: MenuItem[] = [
    { heading: 'Tus máquinas' },
    { label: host?.name?.split('.')[0] ?? 'Esta máquina', hint: 'Esta máquina', icon: <MonitorCog {...ICON} />, selected: true, onSelect: openMachine },
    ...others.map((h): MenuItem => ({ label: h.name, hint: hostHint(h), icon: <Laptop {...ICON} />, disabled: !h.url, onSelect: () => visitHost(h) })),
    'divider',
    { label: 'Buscar de nuevo', hint: hosts && !others.length ? 'No se ve otra computadora tuya en el tailnet' : undefined, icon: <RefreshCw {...ICON} />, onSelect: () => loadHosts(true) },
  ];

  const workspace = workspaces.find((w) => w.id === workspaceId);
  const mine = projects.filter((p) => p.workspaceId === workspaceId);
  const mineIds = new Set(mine.map((p) => p.id));
  // Projects in use come first; the rest stay out of the way until asked for.
  const lastUse = (id: string) => Math.max(0, ...agents.filter((a) => a.projectId === id).map((a) => a.updatedAt));
  const inUse = mine.filter((p) => p.pinned || agents.some((a) => a.projectId === p.id)).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || lastUse(b.id) - lastUse(a.id));
  const rest = mine.filter((p) => !inUse.includes(p)).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const restOpen = showAll || inUse.length === 0;
  const active = agents.filter((a) => mineIds.has(a.projectId) && a.status !== 'idle').length;
  const here = agents.filter((a) => mineIds.has(a.projectId));
  // What each subscription has been used for: Claude reports a price, ChatGPT only tokens.
  const use = planUse(here);
  const codex = useStore((s) => s.engines?.codex);
  const agy = useStore((s) => s.engines?.antigravity);
  const week = limits?.find((l) => l.key === 'seven_day') ?? limits?.[0];

  const attention = (wid: string) => {
    const ids = new Set(projects.filter((p) => p.workspaceId === wid).map((p) => p.id));
    return agents.filter((a) => ids.has(a.projectId) && (a.status === 'waiting' || a.status === 'done' || a.status === 'blocked')).length;
  };

  const workspaceItems: MenuItem[] = [
    ...workspaces.map((w) => {
      const n = attention(w.id);
      return { label: w.name, hint: n ? `${n} ${n === 1 ? 'agente pide' : 'agentes piden'} atención` : undefined, selected: w.id === workspaceId, onSelect: () => selectWorkspace(w.id) };
    }),
    'divider',
    {
      label: 'Nuevo workspace',
      icon: <Plus {...ICON} />,
      onSelect: async () => {
        const name = await askText({ title: 'Nuevo workspace', label: 'Nombre', confirm: 'Crear' });
        if (name) cmd('createWorkspace', { name });
      },
    },
    {
      label: 'Renombrar este workspace',
      icon: <Pencil {...ICON} />,
      onSelect: async () => {
        const name = await askText({ title: 'Renombrar workspace', label: 'Nombre', initial: workspace?.name, confirm: 'Guardar' });
        if (name) cmd('renameWorkspace', { id: workspaceId, name });
      },
    },
    {
      label: 'Borrar este workspace',
      icon: <Trash2 {...ICON} />,
      danger: true,
      disabled: workspaces.length <= 1 || mine.length > 0,
      hint: mine.length > 0 ? 'Primero mueve o quita sus proyectos' : undefined,
      onSelect: () => cmd('deleteWorkspace', { id: workspaceId }),
    },
  ];

  return (
    <nav className="side" aria-label="Navegación">
      <div className="brand">
        <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden>
          <path d="M2 18H22M2 18L7 7.5H17L22 18M7 7.5V18M17 7.5V18M7 7.5L12 18L17 7.5" />
        </svg>
        <span className="brand-name">Puente</span>
        {framed ? (
          <span className={`link ${connected ? 'link-on' : ''}`} title={connected ? `Conectado a ${host?.name ?? 'el servidor'}` : 'Reconectando'}>
            <i />
            <span className="mono">{connected ? host?.name?.split('.')[0] : 'sin conexión'}</span>
          </span>
        ) : (
          <Menu
            align="end"
            width={280}
            items={hostItems}
            trigger={(p) => (
              <button
                {...p}
                onClick={(e) => {
                  loadHosts();
                  p.onClick(e);
                }}
                className={`link ${connected ? 'link-on' : ''}`}
                title={connected ? `Conectado a ${host?.name ?? 'el servidor'}. Cambiar de máquina` : 'Reconectando'}
              >
                <i />
                <span className="mono">{connected ? host?.name?.split('.')[0] : 'sin conexión'}</span>
                <ChevronsUpDown size={12} strokeWidth={1.5} />
              </button>
            )}
          />
        )}
      </div>

      <Menu
        items={workspaceItems}
        width={248}
        trigger={(p) => (
          <button {...p} className="workspace">
            <span className="workspace-name">{workspace?.name ?? 'Workspace'}</span>
            <ChevronsUpDown size={14} strokeWidth={1.5} />
          </button>
        )}
      />

      <button className="row row-search" onClick={() => openModal({ kind: 'palette' })}>
        <span className="row-icon">
          <Search {...ICON} />
        </span>
        <span className="row-label">Buscar</span>
        <kbd>{navigator.platform.startsWith('Mac') ? '⌘K' : 'Ctrl K'}</kbd>
      </button>

      <button className={`row ${agentId === null && section !== 'machine' && section !== 'office' && section !== 'usage' ? 'active' : ''}`} onClick={() => selectAgent(null)}>
        <span className="row-icon">
          <LayoutGrid {...ICON} />
        </span>
        <span className="row-label">Resumen</span>
        {active > 0 && <span className="row-meta mono">{active}</span>}
      </button>

      <button className={`row ${agentId === null && section === 'office' ? 'active' : ''}`} onClick={openOffice}>
        <span className="row-icon">
          <Building2 {...ICON} />
        </span>
        <span className="row-label">Oficina</span>
      </button>

      <button className={`row ${agentId === null && section === 'usage' ? 'active' : ''}`} onClick={openUsage}>
        <span className="row-icon">
          <ChartColumn {...ICON} />
        </span>
        <span className="row-label">Uso</span>
      </button>

      <button className={`row ${agentId === null && section === 'machine' ? 'active' : ''}`} onClick={openMachine}>
        <span className="row-icon">
          <MonitorCog {...ICON} />
        </span>
        <span className="row-label">Máquina</span>
      </button>

      {external?.hermes.installed && (
        <button className={`row ${agentId === null && section === 'hermes' ? 'active' : ''}`} onClick={() => openExternal('hermes')}>
          <span className="row-icon">
            <i className={`ext-dot ext-${hermesAils ? 'unknown' : external.hermes.gateway}`} />
          </span>
          <span className="row-label">Hermes</span>
          <span className="row-meta">{hermesAils ? 'sin modelo' : external.hermes.gateway === 'up' ? 'activo' : external.hermes.gateway === 'down' ? 'detenido' : ''}</span>
        </button>
      )}
      {external?.grok.installed && (
        <button className={`row ${agentId === null && section === 'grok' ? 'active' : ''}`} onClick={() => openExternal('grok')}>
          <span className="row-icon">
            <i className={`ext-dot ext-${external.grok.running ? 'up' : 'down'}`} />
          </span>
          <span className="row-label">Grok Bot</span>
          <span className="row-meta">{external.grok.running ? 'abierto' : 'cerrado'}</span>
        </button>
      )}

      {/* This machine's projects and the other machines' agents scroll as one list: on a short screen neither squeezes the other out. */}
      <div className="side-scroll">
        <div className="section">
          <span>Proyectos</span>
          <button className="icon-btn icon-btn-sm" onClick={onAddProject} aria-label="Agregar proyecto" title="Agregar proyecto">
            <FolderPlus {...ICON} />
          </button>
        </div>

        <div className="tree">
          {mine.length === 0 && (
            <button className="row row-ghost" onClick={onAddProject}>
              <span className="row-icon">
                <Plus {...ICON} />
              </span>
              <span className="row-label">Agregar una carpeta</span>
            </button>
          )}
          {inUse.map((project) => (
            <ProjectGroup
              key={project.id}
              project={project}
              agents={agents.filter((a) => a.projectId === project.id)}
              open={!collapsed[project.id]}
              selected={agentId}
              others={workspaces.filter((w) => w.id !== workspaceId)}
              onSessions={onSessions}
            />
          ))}
          {rest.length > 0 && inUse.length > 0 && (
            <button className="row row-more" onClick={() => set({ showAll: !showAll })} aria-expanded={restOpen}>
              <span className="row-icon">
                <ChevronRight {...ICON} className={`chevron ${restOpen ? 'open' : ''}`} />
              </span>
              <span className="row-label">Todos los proyectos</span>
              <span className="row-meta mono">{rest.length}</span>
            </button>
          )}
          {restOpen &&
            rest.map((project) => (
              <ProjectGroup key={project.id} project={project} agents={[]} open={false} selected={agentId} others={workspaces.filter((w) => w.id !== workspaceId)} onSessions={onSessions} />
            ))}
        </div>

        <AwayTree />
      </div>

      <footer className="side-foot">
        <dl>
          <div title="Costo que reporta Claude Code, incluidas las consultas desde Codex. Los agentes más antiguos pueden tener registros incompletos de tokens.">
            <dt>Claude Agent</dt>
            <dd className="mono">{fmtCostBrief(use.claude.usd)}</dd>
            <dd className="mono side-tokens">{use.claude.tokens ? `${fmtTokensBrief(use.claude.tokens)} tokens` : '—'}</dd>
          </div>
          {codex?.available && (
            <div title="Uso de Codex, incluidas las tareas que recibe de Claude Code. El importe se estima con los precios de API de OpenAI. La facturación depende de cómo hayas conectado Codex.">
              <dt>Codex</dt>
              {codex.loggedIn && use.chatgpt.tokens ? (
                <>
                  <dd className="mono">{fmtCostBrief(use.chatgpt.usd)}</dd>
                  <dd className="mono side-tokens">{fmtTokensBrief(use.chatgpt.tokens)} tokens</dd>
                </>
              ) : (
                <dd className="mono side-wide">{codex.loggedIn ? 'sin uso' : 'sin sesión'}</dd>
              )}
            </div>
          )}
          {agy?.available && (
            <div title="Uso de Antigravity. El importe se estima con los precios de API de Google. La cuenta o el proyecto configurado determina cómo se aplica el consumo.">
              <dt>Antigravity</dt>
              {agy.loggedIn !== false && use.google.tokens ? (
                <>
                  <dd className="mono">{fmtCostBrief(use.google.usd)}</dd>
                  <dd className="mono side-tokens">{fmtTokensBrief(use.google.tokens)} tokens</dd>
                </>
              ) : (
                <dd className="mono side-wide">{agy.loggedIn === false ? 'sin sesión' : 'sin uso'}</dd>
              )}
            </div>
          )}
          {week && (
            <div title="Cuota de uso que reporta Claude Code">
              <dt>{week.key === 'five_hour' ? 'Límite de 5 h' : 'Límite semanal'}</dt>
              <dd className="mono side-wide">{Math.round(week.utilization * 100)}%</dd>
            </div>
          )}
        </dl>
        <div className="side-tools">
          <button className="icon-btn" onClick={() => openModal({ kind: 'subscriptions' })} title="Cuentas de agentes" aria-label="Cuentas de agentes">
            <UserRound {...ICON} />
          </button>
          <button className="icon-btn" onClick={() => openModal({ kind: 'remote' })} title="Acceso desde tu tailnet" aria-label="Acceso desde tu tailnet">
            <RadioTower {...ICON} />
          </button>
          <button className="icon-btn" onClick={() => openModal({ kind: 'mcp' })} title="MCP: que otros agentes le manden trabajo a los tuyos" aria-label="MCP para otros agentes">
            <Plug {...ICON} />
          </button>
          <button className="icon-btn" onClick={toggleNotify} aria-pressed={notify} title={notify ? 'Avisos activos en este dispositivo' : 'Avisarme cuando un agente me necesite o termine'} aria-label={notify ? 'Desactivar avisos' : 'Activar avisos'}>
            {notify ? <Bell {...ICON} /> : <BellOff {...ICON} />}
          </button>
          <button className="icon-btn" onClick={() => set({ theme: theme === 'dark' ? 'light' : 'dark' })} title={theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}>
            {theme === 'dark' ? <Sun {...ICON} /> : <Moon {...ICON} />}
          </button>
        </div>
      </footer>
    </nav>
  );
}

function ProjectGroup({ project, agents, open, selected, others, onSessions }: { project: Project; agents: Agent[]; open: boolean; selected: string | null; others: { id: string; name: string }[]; onSessions: (id: string) => void }) {
  const toggle = () => set({ collapsed: { ...get().collapsed, [project.id]: open } });
  const codex = useStore((s) => s.engines?.codex);
  const agy = useStore((s) => s.engines?.antigravity);
  const claims = useStore((s) => s.channels[project.id]?.claims.length ?? 0);
  const onBoard = useStore((s) => s.boardId === project.id && !s.agentId && s.section === 'agents');
  const items: MenuItem[] = [
    { label: 'Nuevo agente', hint: 'Claude Agent', icon: <Plus {...ICON} />, onSelect: () => cmd('createAgent', { projectId: project.id }) },
    {
      label: 'Nuevo agente de Codex',
      hint: !codex?.available ? 'Codex no está instalado en esta máquina' : !codex.loggedIn ? 'Falta iniciar sesión. Abre Cuentas de agentes' : 'Usa la cuenta de Codex configurada',
      icon: <Plus {...ICON} />,
      disabled: !codex?.available,
      onSelect: () => cmd('createAgent', { projectId: project.id, engine: 'codex' }),
    },
    // Only where its CLI is installed: on a machine without it the line would be one more thing that cannot be used.
    ...(agy?.available
      ? [
          {
            label: 'Nuevo agente de Antigravity',
            hint: agy.loggedIn === false ? 'Falta iniciar sesión. Abre Cuentas de agentes' : 'Usa tu cuenta de Google',
            icon: <Plus {...ICON} />,
            onSelect: () => cmd('createAgent', { projectId: project.id, engine: 'antigravity' }),
          },
        ]
      : []),
    {
      label: 'Nuevo agente en un worktree',
      hint: project.git ? 'Rama y carpeta propias, sin pisar a otros agentes' : 'Solo en repositorios git',
      icon: <GitFork {...ICON} />,
      disabled: !project.git,
      onSelect: () => cmd('createAgent', { projectId: project.id, worktree: true }),
    },
    { label: 'Reanudar una sesión de la terminal', icon: <SquareTerminal {...ICON} />, onSelect: () => onSessions(project.id) },
    'divider',
    { label: 'Historial', hint: 'Lo que hicieron los agentes aquí', icon: <History {...ICON} />, onSelect: () => openModal({ kind: 'history', projectId: project.id }) },
    { label: 'Tablero', hint: 'Qué tiene tomado cada agente y lo que se avisan', icon: <MessagesSquare {...ICON} />, onSelect: () => openBoard(project.id) },
    { label: project.pinned ? 'Dejar de fijar' : 'Fijar arriba', icon: project.pinned ? <PinOff {...ICON} /> : <Pin {...ICON} />, onSelect: () => cmd('pinProject', { id: project.id, pinned: !project.pinned }) },
    { label: 'Ver cambios', hint: project.git ? (project.git.dirty ? `${project.git.dirty} archivos sin commit` : 'Sin cambios pendientes') : 'Solo en repositorios git', icon: <FileDiff {...ICON} />, disabled: !project.git, onSelect: () => openModal({ kind: 'changes', projectId: project.id }) },
    ...(isLocal()
      ? [
          { label: 'Abrir en el editor', icon: <Code {...ICON} />, onSelect: () => openOnHost(project.id, 'editor') } as MenuItem,
          { label: 'Abrir en la terminal', icon: <SquareTerminal {...ICON} />, onSelect: () => openOnHost(project.id, 'terminal') } as MenuItem,
          { label: 'Mostrar la carpeta', icon: <FolderOpen {...ICON} />, onSelect: () => openOnHost(project.id, 'folder') } as MenuItem,
        ]
      : []),
    'divider',
    ...(others.length
      ? [{ heading: 'Mover a' } as MenuItem, ...others.map((w): MenuItem => ({ label: w.name, icon: <ArrowRightLeft {...ICON} />, onSelect: () => cmd('moveProject', { id: project.id, workspaceId: w.id }) })), 'divider' as MenuItem]
      : []),
    {
      label: 'Renombrar',
      icon: <Pencil {...ICON} />,
      onSelect: async () => {
        const name = await askText({ title: 'Renombrar proyecto', label: 'Nombre', initial: project.name, confirm: 'Guardar' });
        if (name) cmd('renameProject', { id: project.id, name });
      },
    },
    {
      label: 'Quitar de Puente',
      icon: <Trash2 {...ICON} />,
      danger: true,
      onSelect: async () => {
        const ok = await askConfirm({
          title: 'Quitar proyecto',
          body: `«${project.name}» y sus ${agents.length} agentes salen de Puente. La carpeta y las sesiones de Claude Code no se tocan.`,
          confirm: 'Quitar',
          danger: true,
        });
        if (ok) cmd('removeProject', { id: project.id });
      },
    },
  ];
  return (
    <div className="group">
      <div className="row row-project">
        <button className="row-main" onClick={toggle} aria-expanded={open} title={project.path}>
          <span className="row-icon">
            <ChevronRight {...ICON} className={`chevron ${open ? 'open' : ''}`} />
          </span>
          <span className="row-label">{project.name}</span>
          {project.git && (
            <span className="row-meta mono branch" title={project.git.dirty ? `${project.git.dirty} archivos con cambios` : 'Sin cambios'}>
              <GitBranch size={12} strokeWidth={1.5} />
              <span className="branch-name">{project.git.branch}</span>
              {project.git.dirty > 0 && <span className="dirty">{project.git.dirty}</span>}
            </span>
          )}
        </button>
        <span className="row-actions">
          <button className="icon-btn icon-btn-sm" aria-label={`Nuevo agente en ${project.name}`} title="Nuevo agente" onClick={() => cmd('createAgent', { projectId: project.id })}>
            <Plus {...ICON} />
          </button>
          <Menu
            items={items}
            width={300}
            trigger={(p) => (
              <button {...p} className="icon-btn icon-btn-sm" aria-label="Opciones del proyecto">
                <MoreHorizontal {...ICON} />
              </button>
            )}
          />
        </span>
      </div>
      {open && (agents.length > 0 || claims > 0) && (
        <button className={`row row-agent row-board ${onBoard ? 'active' : ''}`} onClick={() => openBoard(project.id)}>
          <span className="row-icon">
            <MessagesSquare {...ICON} />
          </span>
          <span className="row-label">Tablero</span>
          {claims > 0 && <span className="row-meta mono">{claims}</span>}
        </button>
      )}
      {open &&
        agents.map((a) => (
          <button key={a.id} className={`row row-agent ${selected === a.id ? 'active' : ''}`} onClick={() => selectAgent(a.id)}>
            <span className="row-icon">
              <BotAvatar avatar={a.avatar} status={a.status} size={20} live={a.status !== 'idle'} />
            </span>
            <span className="row-label">{a.title}</span>
            <span className={`row-meta ${a.status === 'idle' ? 'mono' : `state state-${a.status}`}`}>{a.status === 'idle' ? (ownUsd(a) ? fmtCost(ownUsd(a)) : '') : SHORT[a.status]}</span>
          </button>
        ))}
    </div>
  );
}


/** The other machines' agents that are in play, under each machine's name. Opening one shows that machine's Puente. */
function AwayTree() {
  const others = useStore((s) => s.others);
  useEffect(() => {
    loadOthers();
    const timer = setInterval(() => !document.hidden && loadOthers(), 10_000);
    return () => clearInterval(timer);
  }, []);
  const withAgents = (others ?? []).filter((h) => h.agents.length);
  if (!withAgents.length) return null;
  return (
    <>
      {withAgents.map((h) => {
        // The ones doing or needing something, then the latest: a machine's whole past does not belong in a side bar.
        const live = h.agents.filter((a) => a.status !== 'idle');
        const shown = [...live, ...h.agents.filter((a) => a.status === 'idle')].slice(0, Math.max(live.length, 6));
        return (
          <div key={h.name}>
            <div className="section">
              <span>En {h.name}</span>
              <button className="icon-btn icon-btn-sm" onClick={() => visitHost(h)} aria-label={`Usar ${h.name} desde aquí`} title={`Usar ${h.name} desde aquí`}>
                <Laptop {...ICON} />
              </button>
            </div>
            <div className="tree">
              {shown.map((a) => (
                <button key={a.id} className="row row-agent row-away" onClick={() => visitHost(h, a.id)} title={`${a.project} · en ${h.name}`}>
                  <span className="row-icon">
                    <BotAvatar avatar={a.avatar} status={a.status} size={20} live={a.status !== 'idle'} />
                  </span>
                  <span className="row-label">{a.title}</span>
                  <span className={`row-meta ${a.status === 'idle' ? 'mono' : `state state-${a.status}`}`}>{a.status === 'idle' ? a.project : SHORT[a.status]}</span>
                </button>
              ))}
              {h.agents.length > shown.length && (
                <button className="row row-ghost" onClick={() => visitHost(h)}>
                  <span className="row-label">Ver los {h.agents.length} en {h.name}</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}
