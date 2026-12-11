// Folder picker for new projects and the list of existing Claude Code sessions.
import { useEffect, useState } from 'react';
import { CornerLeftUp, Folder, FolderGit2, GitBranch, Home } from 'lucide-react';
import type { Project } from './store';
import { Dialog } from './ui';
import { Tabs } from './fx';
import { fmtAgo, shortPath, tildePath } from './format';
import { api, cmd, get, selectAgent, set, toast, useStore } from './store';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

type Recent = { path: string; name: string; lastModified: number; sessions: number };
type Listing = { path: string; parent: string | null; isGit: boolean; dirs: { name: string; git: boolean }[]; home: string };
/** A folder found by name. `inside`: the folder of the repository that matched, when it was not the repository's own name. */
type Found = { path: string; name: string; git: boolean; branch: string; remote: string; inside: string; added: boolean };

/** Where most projects already live: the natural place for the next one. */
function usualParent(projects: Project[], sep: string) {
  const count = new Map<string, number>();
  for (const p of projects) {
    const parent = p.path.slice(0, p.path.lastIndexOf(sep));
    if (parent) count.set(parent, (count.get(parent) || 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

export function FolderPicker({ onClose }: { onClose: () => void }) {
  const workspaceId = useStore((s) => s.workspaceId);
  const sep = useStore((s) => s.host?.sep) ?? '/';
  const [listing, setListing] = useState<Listing | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [tab, setTab] = useState<'recent' | 'find' | 'browse' | 'new'>('recent');
  // Looking for a folder by what it is called, for when the name is all one remembers.
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ results: Found[]; partial: boolean } | null>(null);
  const [findError, setFindError] = useState('');
  const [recents, setRecents] = useState<Recent[] | null>(null);
  // A project that does not exist yet: its name, where it goes and whether it starts as a repo.
  const [name, setName] = useState('');
  const [parent, setParent] = useState(() => usualParent(get().projects, sep));
  const [withGit, setWithGit] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newError, setNewError] = useState('');

  const open = async (path: string) => {
    setError('');
    try {
      const res = await fetch(`/api/fs?path=${encodeURIComponent(path)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setListing(data);
      setTyped(data.path);
      setFilter('');
      localStorage.setItem('puente-last-dir', data.path);
    } catch (err) {
      setError((err as Error).message || 'No se pudo abrir esa carpeta');
    }
  };

  useEffect(() => {
    api<{ folders: Recent[] }>('/api/recents').then(
      (r) => {
        setRecents(r.folders);
        if (!r.folders.length) setTab('browse');
      },
      () => {
        setRecents([]);
        setTab('browse');
      },
    );
    open(localStorage.getItem('puente-last-dir') || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const q = query.trim();
    setFindError('');
    if (q.length < 2) return setFound(null);
    const stop = new AbortController();
    // Not on every key: the first search walks the machine.
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/find?q=${encodeURIComponent(q)}`, { signal: stop.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setFound(data);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') setFindError((err as Error).message || 'No se pudo buscar');
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [query]);

  const choose = () => {
    if (!listing) return;
    cmd('createProject', { workspaceId, path: listing.path });
    onClose();
  };
  const where = parent || listing?.path || '';
  const create = async () => {
    if (!name.trim() || !where || creating) return;
    setCreating(true);
    setNewError('');
    try {
      const made = await api<{ agentId: string; warning: string }>('/api/project/new', { workspaceId, parent: where, name: name.trim(), git: withGit });
      if (made.warning) toast(made.warning);
      // The new project and its agent arrive with the next update from the server.
      setTimeout(() => selectAgent(made.agentId), 150);
      onClose();
    } catch (err) {
      setNewError((err as Error).message);
      setCreating(false);
    }
  };
  const dirs = listing?.dirs.filter((d) => d.name.toLowerCase().includes(filter.toLowerCase())) ?? [];

  return (
    <Dialog title="Agregar proyecto" onClose={onClose} width={560}>
      <div className="picker-dialog">
        <Tabs
          tabs={[
            { id: 'recent', label: 'Recientes' },
            { id: 'find', label: 'Buscar' },
            { id: 'browse', label: 'Explorar' },
            { id: 'new', label: 'Nuevo' },
          ]}
          value={tab}
          onChange={(t) => {
            if (t === 'browse') setPlacing(false);
            setTab(t);
          }}
        />
        {tab === 'new' ? (
          <form
            className="new-project"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <label className="field">
              Nombre de la carpeta
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="mi-proyecto" autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={80} />
            </label>
            <div className="field">
              Dónde se crea
              <div className="new-where">
                <span className="mono" title={where}>
                  {where ? shortPath(tildePath(where, listing?.home)) : 'Elige una carpeta'}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    if (where) open(where);
                    setPlacing(true);
                    setTab('browse');
                  }}
                >
                  Cambiar
                </button>
              </div>
            </div>
            <label className="switch-row">
              <span>
                <span>Iniciar como repositorio git</span>
                <span className="menu-hint">Para ver los cambios de cada agente y poder usar worktrees</span>
              </span>
              <input type="checkbox" role="switch" checked={withGit} onChange={(e) => setWithGit(e.target.checked)} />
            </label>
            {newError && <p className="neg">{newError}</p>}
            <footer className="dialog-foot">
              <span className="chosen">Queda con un agente listo</span>
              <button type="button" className="btn" onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={!name.trim() || !where || creating}>
                Crear proyecto
              </button>
            </footer>
          </form>
        ) : tab === 'recent' ? (
          <>
            <div className="dir-list recents">
              {!recents && <p className="dir-empty">Buscando carpetas</p>}
              {recents?.length === 0 && <p className="dir-empty">No hay carpetas recientes de Claude Code que no estén ya en Puente</p>}
              {recents?.map((r) => (
                <button
                  key={r.path}
                  className="row row-session"
                  onClick={() => {
                    cmd('createProject', { workspaceId, path: r.path });
                    setRecents((cur) => cur?.filter((x) => x.path !== r.path) ?? null);
                  }}
                >
                  <span className="row-label">{r.name}</span>
                  <span className="row-meta mono">
                    {shortPath(tildePath(r.path, listing?.home))} · {fmtAgo(r.lastModified)}
                  </span>
                </button>
              ))}
            </div>
            <footer className="dialog-foot">
              <span className="chosen">Donde ya usaste Claude Code. Cada clic agrega la carpeta</span>
              <button className="btn btn-primary" onClick={onClose}>
                Listo
              </button>
            </footer>
          </>
        ) : tab === 'find' ? (
          <>
            <input className="filter" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cómo se llama la carpeta o el repositorio" aria-label="Buscar una carpeta por nombre" autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <div className="dir-list recents">
              {findError ? (
                <p className="dir-empty neg">{findError}</p>
              ) : query.trim().length < 2 ? (
                <p className="dir-empty find-hint">Escribe el nombre de la carpeta, el del repositorio en GitHub o el de una carpeta que tenga dentro.</p>
              ) : !found ? (
                <p className="dir-empty">Buscando en esta máquina</p>
              ) : found.results.length === 0 ? (
                <p className="dir-empty find-hint">Nada se llama así en tu carpeta personal. Si está en otro lado, ábrelo desde «Explorar».</p>
              ) : null}
              {!findError &&
                query.trim().length >= 2 &&
                found?.results.map((r) => (
                  <button
                    key={r.path}
                    className="row row-session"
                    disabled={r.added}
                    onClick={() => {
                      cmd('createProject', { workspaceId, path: r.path });
                      setFound((cur) => cur && { ...cur, results: cur.results.map((x) => (x.path === r.path ? { ...x, added: true } : x)) });
                    }}
                  >
                    <span className="row-label found-name">
                      {r.git ? <FolderGit2 {...ICON} /> : <Folder {...ICON} />}
                      {r.name}
                      {r.branch && (
                        <span className="found-branch mono">
                          <GitBranch size={12} strokeWidth={1.5} />
                          {r.branch}
                        </span>
                      )}
                    </span>
                    <span className="row-meta mono found-meta">{[r.added && 'ya está en Puente', r.inside && `tiene ${r.inside}${sep}`, shortPath(tildePath(r.path, listing?.home)), r.remote].filter(Boolean).join(' · ')}</span>
                  </button>
                ))}
            </div>
            <footer className="dialog-foot">
              <span className="chosen">{found?.partial && query.trim().length >= 2 ? 'Hay demasiadas carpetas: puede faltar alguna' : 'Cada clic agrega la carpeta a este workspace'}</span>
              <button className="btn btn-primary" onClick={onClose}>
                Listo
              </button>
            </footer>
          </>
        ) : (
          <>
            <form
              className="path-bar"
              onSubmit={(e) => {
                e.preventDefault();
                open(typed);
              }}
            >
              <button type="button" className="icon-btn" title="Carpeta personal" aria-label="Carpeta personal" onClick={() => open(listing?.home ?? '')}>
                <Home {...ICON} />
              </button>
              <button type="button" className="icon-btn" title="Subir un nivel" aria-label="Subir un nivel" disabled={!listing?.parent} onClick={() => listing?.parent && open(listing.parent)}>
                <CornerLeftUp {...ICON} />
              </button>
              <input className="mono" value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} aria-label="Ruta de la carpeta" />
            </form>
            <input className="filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrar carpetas" autoFocus />
            <div className="dir-list">
              {error && <p className="dir-empty neg">{error}</p>}
              {!error && listing && dirs.length === 0 && <p className="dir-empty">{filter ? 'Ninguna carpeta coincide' : 'Esta carpeta no tiene subcarpetas'}</p>}
              {dirs.map((d) => (
                <button key={d.name} className="row" onClick={() => open(listing!.path + (listing!.path.endsWith(sep) ? '' : sep) + d.name)}>
                  <span className="row-icon">{d.git ? <FolderGit2 {...ICON} /> : <Folder {...ICON} />}</span>
                  <span className="row-label">{d.name}</span>
                  {d.git && <span className="row-meta mono">git</span>}
                </button>
              ))}
            </div>
            <footer className="dialog-foot">
              <span className="chosen mono" title={listing?.path}>
                {listing ? shortPath(tildePath(listing.path, listing.home)) : ''}
              </span>
              <button className="btn" onClick={onClose}>
                Cancelar
              </button>
              {placing ? (
                <button
                  className="btn btn-primary"
                  disabled={!listing}
                  onClick={() => {
                    setParent(listing!.path);
                    setPlacing(false);
                    setTab('new');
                  }}
                >
                  Crear aquí
                </button>
              ) : (
                <button className="btn btn-primary" onClick={choose} disabled={!listing}>
                  Usar esta carpeta
                </button>
              )}
            </footer>
          </>
        )}
      </div>
    </Dialog>
  );
}

export function SessionsDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const project = useStore((s) => s.projects.find((p) => p.id === projectId));
  const data = useStore((s) => s.sessions);
  const loaded = data?.projectId === projectId;

  useEffect(() => {
    set({ sessions: null });
    cmd('listSessions', { projectId });
  }, [projectId]);

  return (
    <Dialog title={`Sesiones de Claude Code en ${project?.name ?? 'el proyecto'}`} onClose={onClose} width={560}>
      <div className="picker-dialog">
        <div className="dir-list sessions">
          {!loaded && <p className="dir-empty">Buscando sesiones</p>}
          {loaded && data!.error && <p className="dir-empty neg">{data!.error}</p>}
          {loaded && !data!.error && data!.sessions.length === 0 && <p className="dir-empty">No hay sesiones previas en esta carpeta</p>}
          {loaded &&
            data!.sessions.map((s) => (
              <button
                key={s.sessionId}
                className="row row-session"
                onClick={() => {
                  cmd('createAgent', { projectId, resumeSessionId: s.sessionId });
                  onClose();
                }}
              >
                <span className="row-label">{s.title}</span>
                <span className="row-meta mono">
                  {s.branch && (
                    <>
                      <GitBranch size={12} strokeWidth={1.5} />
                      {s.branch} ·{' '}
                    </>
                  )}
                  {fmtAgo(s.lastModified)}
                </span>
              </button>
            ))}
        </div>
      </div>
    </Dialog>
  );
}
