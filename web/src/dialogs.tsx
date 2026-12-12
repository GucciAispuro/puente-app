// Folder picker for new projects and the list of existing Claude Code sessions.
import { useEffect, useState } from 'react';
import { CornerLeftUp, Folder, FolderGit2, GitBranch, Home, Lock, RefreshCw } from 'lucide-react';
import type { Project } from './store';
import { Dialog } from './ui';
import { Tabs } from './fx';
import { fmtAgo, shortPath, tildePath } from './format';
import { api, cmd, get, selectAgent, set, toast, useStore } from './store';
import { t, tc } from './i18n';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

type Recent = { path: string; name: string; lastModified: number; sessions: number };
type Listing = { path: string; parent: string | null; isGit: boolean; dirs: { name: string; git: boolean }[]; home: string };
/** A folder found by name. `inside`: the folder of the repository that matched, when it was not the repository's own name. */
/** A repository on GitHub. `local`: its folder on this machine, when it was already cloned; `added`: that folder is in Puente. */
type Repo = { slug: string; name: string; description: string; private: boolean; fork: boolean; archived: boolean; pushedAt: number; local: string; added: boolean };
type Found = { path: string; name: string; git: boolean; branch: string; remote: string; inside: string; added: boolean };

/** "owner/name" out of what was typed or pasted (that, or the repository's address); '' when it is not one. */
function repoSlug(text: string) {
  const parts = text
    .trim()
    .replace(/^(?:https?:\/\/|ssh:\/\/)?(?:[^/@\s]*@)?(?:www\.)?github\.com[/:]/i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .split('/');
  return parts.length === 2 && parts.every((p) => /^[A-Za-z0-9_.][\w.-]{0,99}$/.test(p) && p !== '.' && p !== '..') ? parts.join('/') : '';
}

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
  const [tab, setTab] = useState<'recent' | 'find' | 'browse' | 'github' | 'new'>('recent');
  // Looking for a folder by what it is called, for when the name is all one remembers.
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ results: Found[]; partial: boolean } | null>(null);
  const [findError, setFindError] = useState('');
  const [recents, setRecents] = useState<Recent[] | null>(null);
  // A project that does not exist yet: its name, where it goes and whether it starts as a repo.
  const [name, setName] = useState('');
  const [parent, setParent] = useState(() => usualParent(get().projects, sep));
  const [withGit, setWithGit] = useState(true);
  // Choosing, in "Browse", where a new project or a clone goes: which of the two asked.
  const [placing, setPlacing] = useState<'' | 'new' | 'github'>('');
  // A repository that is on GitHub and not on this machine.
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [reposError, setReposError] = useState('');
  const [repoFilter, setRepoFilter] = useState('');
  const [picked, setPicked] = useState('');
  const [cloneAt, setCloneAt] = useState(() => localStorage.getItem('puente-clone-dir') || usualParent(get().projects, sep));
  const [cloning, setCloning] = useState(false);
  const [cloneError, setCloneError] = useState('');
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
      setError((err as Error).message || t('Could not open that folder'));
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
        if ((err as Error).name !== 'AbortError') setFindError((err as Error).message || t('Could not search'));
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [query]);

  const loadRepos = async (fresh = false) => {
    setRepos(null);
    setReposError('');
    try {
      const res = await fetch(`/api/github/repos${fresh ? '?fresh' : ''}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setRepos(data.repos);
      setReposError(data.error || '');
    } catch (err) {
      setRepos([]);
      setReposError((err as Error).message || t('Could not read the list from GitHub'));
    }
  };
  useEffect(() => {
    if (tab === 'github' && !repos && !reposError) loadRepos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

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
  const cloneWhere = cloneAt || listing?.path || '';
  const clone = async () => {
    if (!chosen || !cloneWhere || cloning) return;
    setCloning(true);
    setCloneError('');
    try {
      const made = await api<{ agentId: string }>('/api/github/clone', { workspaceId, repo: chosen, parent: cloneWhere });
      localStorage.setItem('puente-clone-dir', cloneWhere);
      setTimeout(() => selectAgent(made.agentId), 150);
      onClose();
    } catch (err) {
      setCloneError((err as Error).message);
      setCloning(false);
    }
  };
  const repoWords = repoFilter.toLowerCase().split(/\s+/).filter(Boolean);
  const typedSlug = repoSlug(repoFilter);
  const shownRepos = (repos ?? []).filter((r) => typedSlug.toLowerCase() === r.slug.toLowerCase() || repoWords.every((w) => r.slug.toLowerCase().includes(w) || r.description.toLowerCase().includes(w)));
  // Someone else's repository, or one past the end of the list: written out, it can be cloned all the same.
  const typedOther = typedSlug && !(repos ?? []).some((r) => r.slug.toLowerCase() === typedSlug.toLowerCase()) ? typedSlug : '';
  // What is chosen is what can be seen: a filter that hides the row lets go of it.
  const chosen = picked && (picked === typedOther || shownRepos.some((r) => r.slug === picked && !r.local)) ? picked : '';
  const dirs = listing?.dirs.filter((d) => d.name.toLowerCase().includes(filter.toLowerCase())) ?? [];

  return (
    <Dialog title={t('Add project')} onClose={onClose} width={560}>
      <div className="picker-dialog">
        <Tabs
          tabs={[
            { id: 'recent', label: t('Recent') },
            { id: 'find', label: t('Search') },
            { id: 'browse', label: t('Browse') },
            { id: 'github', label: 'GitHub' },
            { id: 'new', label: t('New') },
          ]}
          value={tab}
          onChange={(next) => {
            if (next === 'browse') setPlacing('');
            setTab(next);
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
              {t('Folder name')}
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('my-project')} autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={80} />
            </label>
            <div className="field">
              {t('Where to create it')}
              <div className="new-where">
                <span className="mono" title={where}>
                  {where ? shortPath(tildePath(where, listing?.home)) : t('Choose a folder')}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    if (where) open(where);
                    setPlacing('new');
                    setTab('browse');
                  }}
                >
                  {t('Change')}
                </button>
              </div>
            </div>
            <label className="switch-row">
              <span>
                <span>{t('Start as a git repository')}</span>
                <span className="menu-hint">{t("To see each agent's changes and be able to use worktrees")}</span>
              </span>
              <input type="checkbox" role="switch" checked={withGit} onChange={(e) => setWithGit(e.target.checked)} />
            </label>
            {newError && <p className="neg">{newError}</p>}
            <footer className="dialog-foot">
              <span className="chosen">{t('It starts with an agent ready')}</span>
              <button type="button" className="btn" onClick={onClose}>
                {t('Cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={!name.trim() || !where || creating}>
                {t('Create project')}
              </button>
            </footer>
          </form>
        ) : tab === 'recent' ? (
          <>
            <div className="dir-list recents">
              {!recents && <p className="dir-empty">{t('Looking for folders')}</p>}
              {recents?.length === 0 && <p className="dir-empty">{t('No recent Claude Code folders that are not already in Puente')}</p>}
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
              <span className="chosen">{t("Where you've already used Claude Code. Each click adds the folder")}</span>
              <button className="btn btn-primary" onClick={onClose}>
                {tc('button', 'Done')}
              </button>
            </footer>
          </>
        ) : tab === 'github' ? (
          <>
            <div className="repo-search">
              <input className="filter" value={repoFilter} onChange={(e) => setRepoFilter(e.target.value)} placeholder={t('Filter, or owner/name')} aria-label={t('Filter GitHub repositories')} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
              <button type="button" className="icon-btn" title={t('Reload the list')} aria-label={t('Reload the list')} disabled={!repos || cloning} onClick={() => loadRepos(true)}>
                <RefreshCw {...ICON} />
              </button>
            </div>
            <div className="dir-list repo-list">
              {!repos ? (
                <p className="dir-empty">{t('Reading your GitHub repositories')}</p>
              ) : reposError && !typedOther ? (
                <p className="dir-empty find-hint neg">{reposError}</p>
              ) : shownRepos.length === 0 && !typedOther ? (
                <p className="dir-empty find-hint">{repos.length ? t("None of your repositories match. To clone someone else's, type it as owner/name.") : t('This GitHub account has no repositories')}</p>
              ) : null}
              {repos && typedOther && (
                <button className={`row row-session${chosen === typedOther ? ' on' : ''}`} aria-pressed={chosen === typedOther} disabled={cloning} onClick={() => setPicked(typedOther)}>
                  <span className="row-label found-name">
                    <FolderGit2 {...ICON} />
                    {typedOther}
                  </span>
                  <span className="row-meta mono found-meta">{t('not in your list · clones if your account can see it')}</span>
                </button>
              )}
              {repos &&
                !reposError &&
                shownRepos.map((r) => (
                  <button
                    key={r.slug}
                    className={`row row-session${chosen === r.slug ? ' on' : ''}`}
                    aria-pressed={r.local ? undefined : chosen === r.slug}
                    disabled={r.added || cloning}
                    onClick={() => {
                      // Already on this machine: the folder that is here is what opens, not a second copy.
                      if (!r.local) return setPicked(r.slug);
                      cmd('createProject', { workspaceId, path: r.local });
                      setRepos((cur) => cur?.map((x) => (x.slug === r.slug ? { ...x, added: true } : x)) ?? null);
                    }}
                  >
                    <span className="row-label found-name">
                      <FolderGit2 {...ICON} />
                      {r.name}
                      {r.private && (
                        <span className="found-branch mono">
                          <Lock size={12} strokeWidth={1.5} />
                          {t('private')}
                        </span>
                      )}
                    </span>
                    <span className="row-meta mono found-meta">
                      {[r.added ? t('already in Puente') : r.local && t('already in {path}', { path: shortPath(tildePath(r.local, listing?.home)) }), !r.local && r.pushedAt > 0 && fmtAgo(r.pushedAt), r.archived && t('archived'), r.fork && 'fork', !r.local && r.description].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                ))}
            </div>
            <div className="new-where">
              <span className="mono" title={cloneWhere}>
                {cloneWhere ? t('Clones into {path}', { path: shortPath(tildePath(cloneWhere, listing?.home)) }) : t('Choose where to clone it')}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={cloning}
                onClick={() => {
                  if (cloneWhere) open(cloneWhere);
                  setPlacing('github');
                  setTab('browse');
                }}
              >
                {t('Change')}
              </button>
            </div>
            {cloneError && <p className="neg">{cloneError}</p>}
            <footer className="dialog-foot">
              <span className="chosen">{cloning ? t('Cloning {repo}. A large repository takes a while', { repo: chosen }) : chosen ? t('{repo} starts with an agent ready', { repo: chosen }) : t('Choose one to clone it. Those already on this machine are added with one click')}</span>
              <button type="button" className="btn" onClick={onClose}>
                {cloning ? t('Close') : t('Cancel')}
              </button>
              <button type="button" className="btn btn-primary" disabled={!chosen || !cloneWhere || cloning} onClick={clone}>
                {cloning ? t('Cloning') : t('Clone and open')}
              </button>
            </footer>
          </>
        ) : tab === 'find' ? (
          <>
            <input className="filter" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('The name of the folder or the repository')} aria-label={t('Search for a folder by name')} autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <div className="dir-list recents">
              {findError ? (
                <p className="dir-empty neg">{findError}</p>
              ) : query.trim().length < 2 ? (
                <p className="dir-empty find-hint">{t('Type the name of the folder, of its repository on GitHub, or of a folder inside it.')}</p>
              ) : !found ? (
                <p className="dir-empty">{t('Searching this machine')}</p>
              ) : found.results.length === 0 ? (
                <p className="dir-empty find-hint">{t('Nothing has that name in your home folder. If it is somewhere else, open it from "Browse".')}</p>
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
                    <span className="row-meta mono found-meta">{[r.added && t('already in Puente'), r.inside && t('contains {folder}', { folder: `${r.inside}${sep}` }), shortPath(tildePath(r.path, listing?.home)), r.remote].filter(Boolean).join(' · ')}</span>
                  </button>
                ))}
            </div>
            <footer className="dialog-foot">
              <span className="chosen">{found?.partial && query.trim().length >= 2 ? t('There are too many folders: some may be missing') : t('Each click adds the folder to this workspace')}</span>
              <button className="btn btn-primary" onClick={onClose}>
                {tc('button', 'Done')}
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
              <button type="button" className="icon-btn" title={t('Home folder')} aria-label={t('Home folder')} onClick={() => open(listing?.home ?? '')}>
                <Home {...ICON} />
              </button>
              <button type="button" className="icon-btn" title={t('Up one level')} aria-label={t('Up one level')} disabled={!listing?.parent} onClick={() => listing?.parent && open(listing.parent)}>
                <CornerLeftUp {...ICON} />
              </button>
              <input className="mono" value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} aria-label={t('Folder path')} />
            </form>
            <input className="filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('Filter folders')} autoFocus />
            <div className="dir-list">
              {error && <p className="dir-empty neg">{error}</p>}
              {!error && listing && dirs.length === 0 && <p className="dir-empty">{filter ? t('No folders match') : t('This folder has no subfolders')}</p>}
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
                {t('Cancel')}
              </button>
              {placing ? (
                <button
                  className="btn btn-primary"
                  disabled={!listing}
                  onClick={() => {
                    if (placing === 'github') setCloneAt(listing!.path);
                    else setParent(listing!.path);
                    setTab(placing);
                    setPlacing('');
                  }}
                >
                  {placing === 'github' ? t('Clone here') : t('Create here')}
                </button>
              ) : (
                <button className="btn btn-primary" onClick={choose} disabled={!listing}>
                  {t('Use this folder')}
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
    <Dialog title={project?.name != null ? t('Claude Code sessions in {name}', { name: project.name }) : t('Claude Code sessions in the project')} onClose={onClose} width={560}>
      <div className="picker-dialog">
        <div className="dir-list sessions">
          {!loaded && <p className="dir-empty">{t('Looking for sessions')}</p>}
          {loaded && data!.error && <p className="dir-empty neg">{data!.error}</p>}
          {loaded && !data!.error && data!.sessions.length === 0 && <p className="dir-empty">{t('No previous sessions in this folder')}</p>}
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
