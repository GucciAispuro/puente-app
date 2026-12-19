// Navigation: workspace switcher, projects and their agents.
import { useEffect } from 'react';
import { Bell, BellOff, ChevronRight, Pin, PinOff, ChevronsUpDown, Code, FileDiff, FolderOpen, FolderPlus, GitBranch, Building2, ChartColumn, History, Laptop, LayoutGrid, MessagesSquare, MonitorCog, Moon, Plug, MoreHorizontal, Pencil, Plus, RadioTower, RefreshCw, Search, SquareTerminal, Sun, Trash2, ArrowRightLeft, GitFork, UserRound, Volume2, Brain } from 'lucide-react';
import './brand.css';
import { BotAvatar } from './BotAvatar';
import { useMicroItems } from './micro';
import { Menu, askConfirm, askText, type MenuItem } from './ui';
import { LANGS, lang, setLang, t, tc } from './i18n';
import { fmtCost, fmtCostBrief, fmtTokensBrief, ownUsd, planUse } from './format';
import { api, cmd, framed, get, hostHint, isLocal, loadHosts, loadOthers, openExternal, openMachine, openMemory, openOffice, openUsage, openModal, selectAgent, selectWorkspace, set, toast, toggleNotify, useStore, visitHost, type Agent, type Project, openBoard, isDesktopApp, MAC_SOUNDS, playSound } from './store';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

const SHORT: Record<string, string> = { thinking: t('working'), working: t('working'), waiting: t('needs you'), blocked: tc('agent', 'stopped'), done: t('done') };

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
  const doneSound = useStore((s) => s.doneSound);
  const soundItems: MenuItem[] = [
    { heading: t('Sound when an agent finishes') },
    { label: t('The macOS sound'), hint: t('The one notifications use'), selected: doneSound === 'mac', keepOpen: true, onSelect: () => set({ doneSound: 'mac' }) },
    { label: t('No sound'), selected: doneSound === 'none', keepOpen: true, onSelect: () => set({ doneSound: 'none' }) },
    'divider',
    ...MAC_SOUNDS.map((name): MenuItem => ({
      label: name,
      selected: doneSound === name,
      keepOpen: true,
      onSelect: () => {
        set({ doneSound: name });
        playSound(name);
      },
    })),
  ];
  // Each language under its own name: someone who cannot read the current one still finds theirs.
  const langItems: MenuItem[] = [{ heading: t('Language') }, ...LANGS.map((l): MenuItem => ({ label: l.name, selected: l.id === lang, onSelect: () => setLang(l.id) }))];
  const showAll = useStore((s) => s.showAll);
  const section = useStore((s) => s.section);
  const external = useStore((s) => s.external);
  // Its gateway is up and it still cannot answer: saying "running" there would mislead.
  const hermesAils = external?.hermes.gateway !== 'down' && external?.hermes.trouble === 'no-model';

  // The other machines are looked for when the app opens, so the list is there by the time it is asked for.
  useEffect(() => loadHosts(), []);
  const others = (hosts || []).filter((h) => !h.self);
  const hostItems: MenuItem[] = [
    { heading: t('Your machines') },
    { label: host?.name?.split('.')[0] ?? t('This machine'), hint: t('This machine'), icon: <MonitorCog {...ICON} />, selected: true, onSelect: openMachine },
    ...others.map((h): MenuItem => ({ label: h.name, hint: hostHint(h), icon: <Laptop {...ICON} />, disabled: !h.url, onSelect: () => visitHost(h) })),
    'divider',
    { label: t('Search again'), hint: hosts && !others.length ? t('No other computer of yours is visible on the tailnet') : undefined, icon: <RefreshCw {...ICON} />, onSelect: () => loadHosts(true) },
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
      return { label: w.name, hint: n ? (n === 1 ? t('{n} agent needs attention', { n }) : t('{n} agents need attention', { n })) : undefined, selected: w.id === workspaceId, onSelect: () => selectWorkspace(w.id) };
    }),
    'divider',
    {
      label: t('New workspace'),
      icon: <Plus {...ICON} />,
      onSelect: async () => {
        const name = await askText({ title: t('New workspace'), label: t('Name'), confirm: t('Create') });
        if (name) cmd('createWorkspace', { name });
      },
    },
    {
      label: t('Rename this workspace'),
      icon: <Pencil {...ICON} />,
      onSelect: async () => {
        const name = await askText({ title: t('Rename workspace'), label: t('Name'), initial: workspace?.name, confirm: t('Save') });
        if (name) cmd('renameWorkspace', { id: workspaceId, name });
      },
    },
    {
      label: t('Delete this workspace'),
      icon: <Trash2 {...ICON} />,
      danger: true,
      disabled: workspaces.length <= 1 || mine.length > 0,
      hint: mine.length > 0 ? t('Move or remove its projects first') : undefined,
      onSelect: () => cmd('deleteWorkspace', { id: workspaceId }),
    },
  ];

  return (
    <nav className="side" aria-label={t('Navigation')}>
      <div className="brand">
        {/* The app icon itself: scripts/icons.mjs draws this same bridge on this same sunset. */}
        <svg className="brand-icon" viewBox="0 0 24 24" aria-hidden>
          <defs>
            <linearGradient id="brand-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f4b06a" />
              <stop offset="1" stopColor="#d9634f" />
            </linearGradient>
          </defs>
          <rect width="24" height="24" rx="5.5" fill="url(#brand-sky)" />
          <g transform="translate(2.4 2.2) scale(0.8)">
            <g fill="none" stroke="#141414" strokeLinecap="round" strokeLinejoin="round">
              <path strokeWidth="1.5" d="M1.6 16.4H22.4M2 16.4L6 9.6L10 6.8H14L18 9.6L22 16.4" />
              <path strokeWidth="0.85" d="M6 9.6V16.4M10 6.8V16.4M14 6.8V16.4M18 9.6V16.4M6 9.6L10 16.4M18 9.6L14 16.4M10 6.8L14 16.4M14 6.8L10 16.4" />
            </g>
            <path fill="#141414" d="M2.3 17.3H5.1L4.7 20.8H2.7ZM18.9 17.3H21.7L21.3 20.8H19.3Z" />
          </g>
        </svg>
        <span className="brand-name">Puente</span>
        {framed ? (
          <span className={`link ${connected ? 'link-on' : ''}`} title={connected ? (host?.name != null ? t('Connected to {name}', { name: host.name }) : t('Connected to the server')) : t('Reconnecting')}>
            <i />
            <span className="mono">{connected ? host?.name?.split('.')[0] : t('offline')}</span>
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
                title={connected ? (host?.name != null ? t('Connected to {name}. Switch machine', { name: host.name }) : t('Connected to the server. Switch machine')) : t('Reconnecting')}
              >
                <i />
                <span className="mono">{connected ? host?.name?.split('.')[0] : t('offline')}</span>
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
        <span className="row-label">{t('Search')}</span>
        <kbd>{navigator.platform.startsWith('Mac') ? '⌘K' : 'Ctrl K'}</kbd>
      </button>

      <button className={`row ${agentId === null && section !== 'machine' && section !== 'office' && section !== 'usage' && section !== 'memory' ? 'active' : ''}`} onClick={() => selectAgent(null)}>
        <span className="row-icon">
          <LayoutGrid {...ICON} />
        </span>
        <span className="row-label">{t('Overview')}</span>
        {active > 0 && <span className="row-meta mono">{active}</span>}
      </button>

      <button className={`row ${agentId === null && section === 'office' ? 'active' : ''}`} onClick={openOffice}>
        <span className="row-icon">
          <Building2 {...ICON} />
        </span>
        <span className="row-label">{t('Office')}</span>
      </button>

      <button className={`row ${agentId === null && section === 'usage' ? 'active' : ''}`} onClick={openUsage}>
        <span className="row-icon">
          <ChartColumn {...ICON} />
        </span>
        <span className="row-label">{t('Usage')}</span>
      </button>

      <button className={`row ${agentId === null && section === 'memory' ? 'active' : ''}`} onClick={openMemory}>
        <span className="row-icon">
          <Brain {...ICON} />
        </span>
        <span className="row-label">{t('Memory')}</span>
      </button>

      <button className={`row ${agentId === null && section === 'machine' ? 'active' : ''}`} onClick={openMachine}>
        <span className="row-icon">
          <MonitorCog {...ICON} />
        </span>
        <span className="row-label">{t('Machine')}</span>
      </button>

      {external?.hermes.installed && (
        <button className={`row ${agentId === null && section === 'hermes' ? 'active' : ''}`} onClick={() => openExternal('hermes')}>
          <span className="row-icon">
            <i className={`ext-dot ext-${hermesAils ? 'unknown' : external.hermes.gateway}`} />
          </span>
          <span className="row-label">Hermes</span>
          <span className="row-meta">{hermesAils ? t('no model') : external.hermes.gateway === 'up' ? t('running') : external.hermes.gateway === 'down' ? t('stopped') : ''}</span>
        </button>
      )}
      {external?.grok.installed && (
        <button className={`row ${agentId === null && section === 'grok' ? 'active' : ''}`} onClick={() => openExternal('grok')}>
          <span className="row-icon">
            <i className={`ext-dot ext-${external.grok.running ? 'up' : 'down'}`} />
          </span>
          <span className="row-label">Grok Bot</span>
          <span className="row-meta">{external.grok.running ? t('open') : t('closed')}</span>
        </button>
      )}

      {/* This machine's projects and the other machines' agents scroll as one list: on a short screen neither squeezes the other out. */}
      <div className="side-scroll">
        <div className="section">
          <span>{t('Projects')}</span>
          <button className="icon-btn icon-btn-sm" onClick={onAddProject} aria-label={t('Add project')} title={t('Add project')}>
            <FolderPlus {...ICON} />
          </button>
        </div>

        <div className="tree">
          {mine.length === 0 && (
            <button className="row row-ghost" onClick={onAddProject}>
              <span className="row-icon">
                <Plus {...ICON} />
              </span>
              <span className="row-label">{t('Add a folder')}</span>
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
              <span className="row-label">{t('All projects')}</span>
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
          <div title={t('Cost reported by Claude Code, including consultations from Codex. Older agents may have incomplete token records.')}>
            <dt>Claude Agent</dt>
            <dd className="mono">{fmtCostBrief(use.claude.usd)}</dd>
            <dd className="mono side-tokens">{use.claude.tokens ? `${fmtTokensBrief(use.claude.tokens)} tokens` : '—'}</dd>
          </div>
          {codex?.available && (
            <div title={t("Codex usage, including the tasks it gets from Claude Code. The amount is estimated at OpenAI's API prices. Billing depends on how you connected Codex.")}>
              <dt>Codex</dt>
              {codex.loggedIn && use.chatgpt.tokens ? (
                <>
                  <dd className="mono">{fmtCostBrief(use.chatgpt.usd)}</dd>
                  <dd className="mono side-tokens">{fmtTokensBrief(use.chatgpt.tokens)} tokens</dd>
                </>
              ) : (
                <dd className="mono side-wide">{codex.loggedIn ? t('no usage') : t('not signed in')}</dd>
              )}
            </div>
          )}
          {agy?.available && (
            <div title={t("Antigravity usage. The amount is estimated at Google's API prices. The configured account or project determines how the usage is charged.")}>
              <dt>Antigravity</dt>
              {agy.loggedIn !== false && use.google.tokens ? (
                <>
                  <dd className="mono">{fmtCostBrief(use.google.usd)}</dd>
                  <dd className="mono side-tokens">{fmtTokensBrief(use.google.tokens)} tokens</dd>
                </>
              ) : (
                <dd className="mono side-wide">{agy.loggedIn === false ? t('not signed in') : t('no usage')}</dd>
              )}
            </div>
          )}
          {week && (
            <div title={t('Usage quota reported by Claude Code')}>
              <dt>{week.key === 'five_hour' ? t('5 h limit') : t('Weekly limit')}</dt>
              <dd className="mono side-wide">{Math.round(week.utilization * 100)}%</dd>
            </div>
          )}
        </dl>
        <div className="side-tools">
          <button className="icon-btn" onClick={() => openModal({ kind: 'subscriptions' })} title={t('Agent accounts')} aria-label={t('Agent accounts')}>
            <UserRound {...ICON} />
          </button>
          <button className="icon-btn" onClick={() => openModal({ kind: 'remote' })} title={t('Access from your tailnet')} aria-label={t('Access from your tailnet')}>
            <RadioTower {...ICON} />
          </button>
          <button className="icon-btn" onClick={() => openModal({ kind: 'mcp' })} title={t('MCP: let other agents send work to yours')} aria-label={t('MCP for other agents')}>
            <Plug {...ICON} />
          </button>
          <button className="icon-btn" onClick={toggleNotify} aria-pressed={notify} title={notify ? t('Notifications are on for this device') : t('Notify me when an agent needs me or finishes')} aria-label={notify ? t('Turn off notifications') : t('Turn on notifications')}>
            {notify ? <Bell {...ICON} /> : <BellOff {...ICON} />}
          </button>
          {isDesktopApp() && (
            <Menu
              items={soundItems}
              width={260}
              trigger={(p) => (
                <button {...p} className="icon-btn" title={t('Sound when an agent finishes')} aria-label={t('Sound when an agent finishes')}>
                  <Volume2 {...ICON} />
                </button>
              )}
            />
          )}
          <button className="icon-btn" onClick={() => set({ theme: theme === 'dark' ? 'light' : 'dark' })} title={theme === 'dark' ? t('Light theme') : t('Dark theme')}>
            {theme === 'dark' ? <Sun {...ICON} /> : <Moon {...ICON} />}
          </button>
          <Menu
            items={langItems}
            align="end"
            width={176}
            trigger={(p) => (
              <button {...p} className="icon-btn" title={t('Language')} aria-label={t('Language')}>
                <span className="mono">{lang.toUpperCase()}</span>
              </button>
            )}
          />
        </div>
      </footer>
    </nav>
  );
}

function ProjectGroup({ project, agents, open, selected, others, onSessions }: { project: Project; agents: Agent[]; open: boolean; selected: string | null; others: { id: string; name: string }[]; onSessions: (id: string) => void }) {
  const toggle = () => set({ collapsed: { ...get().collapsed, [project.id]: open } });
  const microItems: MenuItem[] = [...useMicroItems(project.id), 'divider'];
  const codex = useStore((s) => s.engines?.codex);
  const agy = useStore((s) => s.engines?.antigravity);
  const claims = useStore((s) => s.channels[project.id]?.claims.length ?? 0);
  const onBoard = useStore((s) => s.boardId === project.id && !s.agentId && s.section === 'agents');
  const items: MenuItem[] = [
    { label: t('New agent'), hint: 'Claude Agent', icon: <Plus {...ICON} />, onSelect: () => cmd('createAgent', { projectId: project.id }) },
    {
      label: t('New Codex agent'),
      hint: !codex?.available ? t('Codex is not installed on this machine') : !codex.loggedIn ? t('Not signed in yet. Open Agent accounts') : t('Uses the Codex account that is set up'),
      icon: <Plus {...ICON} />,
      disabled: !codex?.available,
      onSelect: () => cmd('createAgent', { projectId: project.id, engine: 'codex' }),
    },
    // Only where its CLI is installed: on a machine without it the line would be one more thing that cannot be used.
    ...(agy?.available
      ? [
          {
            label: t('New Antigravity agent'),
            hint: agy.loggedIn === false ? t('Not signed in yet. Open Agent accounts') : t('Uses your Google account'),
            icon: <Plus {...ICON} />,
            onSelect: () => cmd('createAgent', { projectId: project.id, engine: 'antigravity' }),
          },
        ]
      : []),
    {
      label: t('New agent in a worktree'),
      hint: project.git ? t('Its own branch and folder, without stepping on other agents') : t('Only in git repositories'),
      icon: <GitFork {...ICON} />,
      disabled: !project.git,
      onSelect: () => cmd('createAgent', { projectId: project.id, worktree: true }),
    },
    { label: t('Resume a terminal session'), icon: <SquareTerminal {...ICON} />, onSelect: () => onSessions(project.id) },
    'divider',
    { label: t('History'), hint: t('What the agents did here'), icon: <History {...ICON} />, onSelect: () => openModal({ kind: 'history', projectId: project.id }) },
    { label: t('Board'), hint: t('What each agent has claimed and the notices they send each other'), icon: <MessagesSquare {...ICON} />, onSelect: () => openBoard(project.id) },
    { label: project.pinned ? t('Unpin') : t('Pin to top'), icon: project.pinned ? <PinOff {...ICON} /> : <Pin {...ICON} />, onSelect: () => cmd('pinProject', { id: project.id, pinned: !project.pinned }) },
    { label: t('View changes'), hint: project.git ? (project.git.dirty ? (project.git.dirty === 1 ? t('{n} uncommitted file', { n: project.git.dirty }) : t('{n} uncommitted files', { n: project.git.dirty })) : t('No pending changes')) : t('Only in git repositories'), icon: <FileDiff {...ICON} />, disabled: !project.git, onSelect: () => openModal({ kind: 'changes', projectId: project.id }) },
    ...(isLocal()
      ? [
          { label: t('Open in the editor'), icon: <Code {...ICON} />, onSelect: () => openOnHost(project.id, 'editor') } as MenuItem,
          { label: t('Open in the terminal'), icon: <SquareTerminal {...ICON} />, onSelect: () => openOnHost(project.id, 'terminal') } as MenuItem,
          { label: t('Show the folder'), icon: <FolderOpen {...ICON} />, onSelect: () => openOnHost(project.id, 'folder') } as MenuItem,
        ]
      : []),
    'divider',
    ...microItems,
    ...(others.length
      ? [{ heading: t('Move to') } as MenuItem, ...others.map((w): MenuItem => ({ label: w.name, icon: <ArrowRightLeft {...ICON} />, onSelect: () => cmd('moveProject', { id: project.id, workspaceId: w.id }) })), 'divider' as MenuItem]
      : []),
    {
      label: t('Rename'),
      icon: <Pencil {...ICON} />,
      onSelect: async () => {
        const name = await askText({ title: t('Rename project'), label: t('Name'), initial: project.name, confirm: t('Save') });
        if (name) cmd('renameProject', { id: project.id, name });
      },
    },
    {
      label: t('Remove from Puente'),
      icon: <Trash2 {...ICON} />,
      danger: true,
      onSelect: async () => {
        const ok = await askConfirm({
          title: t('Remove project'),
          body:
            agents.length === 1
              ? t('"{name}" and its {n} agent are removed from Puente. The folder and the Claude Code sessions are left untouched.', { name: project.name, n: agents.length })
              : t('"{name}" and its {n} agents are removed from Puente. The folder and the Claude Code sessions are left untouched.', { name: project.name, n: agents.length }),
          confirm: t('Remove'),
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
            <span className="row-meta mono branch" title={project.git.dirty ? (project.git.dirty === 1 ? t('{n} changed file', { n: project.git.dirty }) : t('{n} changed files', { n: project.git.dirty })) : t('No changes')}>
              <GitBranch size={12} strokeWidth={1.5} />
              <span className="branch-name">{project.git.branch}</span>
              {project.git.dirty > 0 && <span className="dirty">{project.git.dirty}</span>}
            </span>
          )}
        </button>
        <span className="row-actions">
          <button className="icon-btn icon-btn-sm" aria-label={t('New agent in {name}', { name: project.name })} title={t('New agent')} onClick={() => cmd('createAgent', { projectId: project.id })}>
            <Plus {...ICON} />
          </button>
          <Menu
            items={items}
            width={300}
            trigger={(p) => (
              <button {...p} className="icon-btn icon-btn-sm" aria-label={t('Project options')}>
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
          <span className="row-label">{t('Board')}</span>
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
              <span>{t('On {name}', { name: h.name })}</span>
              <button className="icon-btn icon-btn-sm" onClick={() => visitHost(h)} aria-label={t('Use {name} from here', { name: h.name })} title={t('Use {name} from here', { name: h.name })}>
                <Laptop {...ICON} />
              </button>
            </div>
            <div className="tree">
              {shown.map((a) => (
                <button key={a.id} className="row row-agent row-away" onClick={() => visitHost(h, a.id)} title={t('{project} · on {name}', { project: a.project, name: h.name })}>
                  <span className="row-icon">
                    <BotAvatar avatar={a.avatar} status={a.status} size={20} live={a.status !== 'idle'} />
                  </span>
                  <span className="row-label">{a.title}</span>
                  <span className={`row-meta ${a.status === 'idle' ? 'mono' : `state state-${a.status}`}`}>{a.status === 'idle' ? a.project : SHORT[a.status]}</span>
                </button>
              ))}
              {h.agents.length > shown.length && (
                <button className="row row-ghost" onClick={() => visitHost(h)}>
                  <span className="row-label">{t('See all {n} on {name}', { n: h.agents.length, name: h.name })}</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}
