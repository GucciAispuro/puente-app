import { lazy, Suspense, useEffect } from 'react';
import { Sidebar } from './Sidebar';
import { AgentView } from './AgentView';
import { Overview } from './Overview';
import { Machine } from './Machine';
import { Usage } from './Usage';
import { Memory } from './Memory';
import { GrokView, HermesView } from './External';
import { FolderPicker, SessionsDialog } from './dialogs';
import { ChangesDialog, HistoryDialog, McpDialog, Palette, RemoteDialog } from './panels';
import { Board } from './Board';
import { Subscriptions } from './Subscriptions';
import { TabBar, useDrawerSwipe } from './mobile';
import { AskHost, Toasts, Waiting } from './ui';
import { get, openModal, set, useStore } from './store';
import { t } from './i18n';

// The office draws in 3D: its code is loaded when it is first opened.
const Office = lazy(() => import('./Office'));
// Another machine's Puente, with the wave that opens it: loaded when one is first used.
const HostFrame = lazy(() => import('./HostFrame').then((m) => ({ default: m.HostFrame })));

export function App() {
  const ready = useStore((s) => s.ready);
  const connected = useStore((s) => s.connected);
  const agent = useStore((s) => s.agents.find((a) => a.id === s.agentId));
  const project = useStore((s) => s.projects.find((p) => p.id === agent?.projectId));
  const board = useStore((s) => s.projects.find((p) => p.id === s.boardId));
  const hasProjects = useStore((s) => s.projects.some((p) => p.workspaceId === s.workspaceId));
  const navOpen = useStore((s) => s.navOpen);
  const modal = useStore((s) => s.modal);
  const section = useStore((s) => s.section);
  const theme = useStore((s) => s.theme);
  const visiting = useStore((s) => s.visiting);
  const attention = useStore((s) => s.agents.filter((a) => a.status === 'waiting' || a.status === 'done' || a.status === 'blocked').length);
  const working = useStore((s) => s.agents.filter((a) => a.running).length);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f0f10' : '#f4f4f5');
  }, [theme]);

  useEffect(() => {
    document.title = attention ? `(${attention}) Puente` : 'Puente';
    (window as any).puenteDesktop?.setStatus({ attention, working });
  }, [attention, working]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openModal(get().modal?.kind === 'palette' ? null : { kind: 'palette' });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useDrawerSwipe();

  if (!ready) {
    return (
      <div className="boot">
        <Waiting text={connected ? t('Loading') : t('Connecting to the server')} state="connecting" />
      </div>
    );
  }

  const close = () => set({ modal: null });
  return (
    <div className={`app ${navOpen ? 'nav-open' : ''} ${agent && project ? '' : 'has-tabs'}`}>
      <Sidebar />
      <div className="nav-scrim" onClick={() => set({ navOpen: false })} />
      <main className="main">
        {agent && project ? <AgentView key={agent.id} agent={agent} project={project} /> : board && section === 'agents' ? <Board key={board.id} project={board} /> : section === 'office' ? <Suspense fallback={<div className="boot"><Waiting text={t('Opening the office')} state="connecting" /></div>}><Office /></Suspense> : section === 'usage' ? <Usage /> : section === 'memory' ? <Memory /> : section === 'machine' ? <Machine /> : section === 'hermes' ? <HermesView /> : section === 'grok' ? <GrokView /> : <Overview />}
        {!connected && <div className="offline">{t('No connection to the server, retrying')}</div>}
      </main>
      {!(agent && project) && <TabBar />}
      {modal?.kind === 'add' && <FolderPicker onClose={close} />}
      {modal?.kind === 'sessions' && <SessionsDialog projectId={modal.projectId} onClose={close} />}
      {modal?.kind === 'remote' && <RemoteDialog onClose={close} />}
      {modal?.kind === 'subscriptions' && <Subscriptions onClose={close} signIn={modal.signIn} onAddProject={hasProjects ? undefined : () => openModal({ kind: 'add' })} />}
      {modal?.kind === 'mcp' && <McpDialog onClose={close} />}
      {modal?.kind === 'changes' && <ChangesDialog agentId={modal.agentId} projectId={modal.projectId} onClose={close} />}
      {modal?.kind === 'history' && <HistoryDialog projectId={modal.projectId} onClose={close} />}
      {modal?.kind === 'palette' && <Palette onClose={close} />}
      {visiting && (
        <Suspense fallback={null}>
          <HostFrame key={`${visiting.name}-${visiting.agent ?? ''}`} host={visiting} />
        </Suspense>
      )}
      <AskHost />
      <Toasts />
    </div>
  );
}
