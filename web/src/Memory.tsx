// What the agents know before the first message: the standing instructions
// kept in Puente (they reach every agent, whatever its engine), the files each
// engine reads on its own, and the skills within reach of each engine.
import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FilePlus2, FileText, Github, Menu as MenuIcon, Plus, Sparkles } from 'lucide-react';
import { Tabs } from './fx';
import { Dialog, Picker, Waiting, askConfirm, askText } from './ui';
import { fmtAgo, shortPath, tildePath } from './format';
import { api, set, toast, useStore } from './store';
import { t } from './i18n';
import './memory.css';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

type Engine = 'claude' | 'codex' | 'antigravity';
const ENGINE: Record<Engine, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const ENGINES = Object.keys(ENGINE) as Engine[];

type MemFile = { id: string; name: string; engine: Engine; path: string; exists: boolean; size: number; mtime: number; description?: string; type?: string };
type MemData = { rules: { all: string; own: string }; files: { global: MemFile[]; project: MemFile[]; notes: MemFile[]; notesPath: string }; home: string };
type Skill = { name: string; description: string; path: string; engines: Record<Engine, boolean>; copies: boolean };
type SkillData = { skills: Skill[]; engines: Record<Engine, { installed: boolean; path: string }>; store: string; home: string };
type Found = { name: string; description: string };

type Tab = 'rules' | 'files' | 'skills';
const TABS: { id: Tab; label: string }[] = [
  { id: 'rules', label: t('Instructions') },
  { id: 'files', label: t('Files') },
  { id: 'skills', label: t('Skills') },
];

const get = async <T,>(url: string): Promise<T> => api<T>(url);
const fmtSize = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KB`);

export function Memory() {
  const projects = useStore((s) => s.projects);
  const workspaceId = useStore((s) => s.workspaceId);
  const [tab, setTab] = useState<Tab>(() => (['rules', 'files', 'skills'].includes(localStorage.getItem('puente-memory-tab') || '') ? (localStorage.getItem('puente-memory-tab') as Tab) : 'rules'));
  const [projectId, setProjectId] = useState('');
  const project = projects.find((p) => p.id === projectId);
  // The projects of the workspace in view first: they are the ones at hand.
  const listed = useMemo(() => [...projects].sort((a, b) => Number(b.workspaceId === workspaceId) - Number(a.workspaceId === workspaceId) || a.name.localeCompare(b.name)), [projects, workspaceId]);

  useEffect(() => localStorage.setItem('puente-memory-tab', tab), [tab]);
  useEffect(() => {
    if (projectId && !project) setProjectId('');
  }, [projectId, project]);

  return (
    <section className="memory">
      <header className="page-head">
        <button className="icon-btn nav-toggle" aria-label={t('Open navigation')} onClick={() => set({ navOpen: true })}>
          <MenuIcon {...ICON} />
        </button>
        <div>
          <h1>{t('Memory')}</h1>
          <p>{t('What your agents know before the first message')}</p>
        </div>
      </header>
      <div className="memory-bar">
        <Tabs tabs={TABS} value={tab} onChange={setTab} />
        {tab !== 'skills' && (
          <Picker
            label={t('Project')}
            value={project?.name ?? t('All projects')}
            side="bottom"
            width={280}
            items={[{ label: t('All projects'), selected: !project, onSelect: () => setProjectId('') }, ...(listed.length ? (['divider'] as const) : []), ...listed.map((p) => ({ label: p.name, hint: shortPath(p.path), selected: p.id === projectId, onSelect: () => setProjectId(p.id) }))]}
          />
        )}
      </div>
      <div className="page">{tab === 'skills' ? <Skills /> : <Notes key={projectId} tab={tab} projectId={projectId} projectName={project?.name ?? ''} />}</div>
    </section>
  );
}

// ---- standing instructions and files ---------------------------------------------

function Notes({ tab, projectId, projectName }: { tab: 'rules' | 'files'; projectId: string; projectName: string }) {
  const [data, setData] = useState<MemData | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<MemFile | null>(null);

  const load = () =>
    get<MemData>(`/api/memory?projectId=${encodeURIComponent(projectId)}`).then(
      (d) => {
        setData(d);
        setError('');
      },
      (err) => setError((err as Error).message),
    );
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  if (error) return <p className="memory-empty neg">{error}</p>;
  if (!data) return <div className="memory-empty"><Waiting text={t('Reading the memory')} state="connecting" /></div>;

  if (tab === 'rules') {
    return (
      <div className="memory-col">
        <p className="memory-lede">{t('Write here how you want your agents to work. Puente gives it to every agent with its next message, whether it runs on Claude Code, Codex or Antigravity, and again whenever you change it.')}</p>
        <Rules key="all" title={t('In every project')} hint={t('For every agent on this machine')} placeholder={t('For example: answer me in Spanish. Commit only when I ask. Before saying something is done, run it and tell me what you saw.')} projectId="" initial={data.rules.all} />
        {projectId ? (
          <Rules key={projectId} title={t('Only in {project}', { project: projectName })} hint={t('Added to the ones above for the agents of this project')} placeholder={t('For example: this project deploys by itself on every push to main, so ask me before pushing.')} projectId={projectId} initial={data.rules.own} />
        ) : (
          <p className="memory-foot">{t('Choose a project above to add instructions only for its agents.')}</p>
        )}
      </div>
    );
  }

  const newNote = async () => {
    const typed = await askText({ title: t('New note'), label: t('File name'), initial: '', confirm: t('Create') });
    if (!typed) return;
    const name = `${typed.trim().toLowerCase().replace(/\.md$/, '').replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')}.md`;
    if (name === '.md') return toast(t('Name it with letters, numbers and dashes'));
    if (data.files.notes.some((n) => n.name === name)) return toast(t('There is already a note called {name}', { name }));
    setOpen({ id: `m:${name}`, name, engine: 'claude', path: `${data.files.notesPath}/${name}`, exists: false, size: 0, mtime: 0 });
  };

  return (
    <div className="memory-col">
      <p className="memory-lede">{t('These are the files each engine reads on its own at the start of a conversation. Puente opens them where they are: what you save here is what the agent finds.')}</p>
      <Group title={t('In every project')} hint={t('One per engine, in your home folder')}>
        {data.files.global.map((f) => (
          <FileRow key={f.id} file={f} home={data.home} onOpen={() => setOpen(f)} />
        ))}
      </Group>
      {projectId ? (
        <>
          <Group title={t('In the folder of {project}', { project: projectName })} hint={t('They travel with the repository')}>
            {data.files.project.map((f) => (
              <FileRow key={f.id} file={f} home={data.home} onOpen={() => setOpen(f)} />
            ))}
          </Group>
          <Group
            title={t('What Claude Code has noted about {project}', { project: projectName })}
            hint={t('Its own notes from earlier conversations. It rereads the index at the start of each one')}
            action={
              <button className="btn btn-sm" onClick={newNote}>
                <FilePlus2 {...ICON} />
                {t('New note')}
              </button>
            }
          >
            {data.files.notes.length === 0 && <p className="memory-none">{t('Claude Code has not noted anything about this project yet')}</p>}
            {data.files.notes.map((f) => (
              <FileRow key={f.id} file={f} home={data.home} onOpen={() => setOpen(f)} />
            ))}
          </Group>
        </>
      ) : (
        <p className="memory-foot">{t('Choose a project above to see its own files and what Claude Code has noted about it.')}</p>
      )}
      {open && (
        <Editor
          title={open.name}
          where={tildePath(open.path, data.home)}
          load={() => (open.exists ? get<{ text: string; mtime: number }>(`/api/memory/file?id=${encodeURIComponent(open.id)}&projectId=${encodeURIComponent(projectId)}`) : Promise.resolve({ text: '', mtime: 0 }))}
          save={(text, mtime) => api<{ text: string; mtime: number }>('/api/memory/file', { id: open.id, projectId, text, mtime })}
          remove={open.id.startsWith('m:') && open.name !== 'MEMORY.md' && open.exists ? { ask: t('Remove the note {name}?', { name: open.name }), body: t('Claude Code stops finding it and its line leaves the index. It is kept in the trash folder of Puente.'), run: () => api('/api/memory/file/delete', { id: open.id, projectId }) } : undefined}
          onClose={(changed) => {
            setOpen(null);
            if (changed) load();
          }}
        />
      )}
    </div>
  );
}

function Rules({ title, hint, placeholder, projectId, initial }: { title: string; hint: string; placeholder: string; projectId: string; initial: string }) {
  const [saved, setSaved] = useState(initial);
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const dirty = text.trim() !== saved.trim();
  const save = async () => {
    setSaving(true);
    try {
      const done = await api<{ text: string }>('/api/memory/rules', { projectId, text });
      setSaved(done.text);
      setText(done.text);
      toast(done.text ? t('Saved. Each agent gets it with its next message') : t('Removed. Each agent is told with its next message'));
    } catch (err) {
      toast((err as Error).message);
    }
    setSaving(false);
  };
  return (
    <section className="memory-card">
      <header>
        <h2>{title}</h2>
        <p>{hint}</p>
      </header>
      <textarea className="memory-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} rows={8} maxLength={20000} spellCheck={false} aria-label={title} />
      <footer>
        <span className="memory-count mono">{text.length > 15000 ? `${text.length.toLocaleString()} / 20,000` : dirty ? t('Not saved yet') : ''}</span>
        {dirty && (
          <button className="btn btn-sm" disabled={saving} onClick={() => setText(saved)}>
            {t('Discard')}
          </button>
        )}
        <button className="btn btn-sm btn-primary" disabled={!dirty || saving} onClick={save}>
          {t('Save')}
        </button>
      </footer>
    </section>
  );
}

function Group({ title, hint, action, children }: { title: string; hint: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="memory-card">
      <header className="memory-group-head">
        <div>
          <h2>{title}</h2>
          <p>{hint}</p>
        </div>
        {action}
      </header>
      <div className="memory-list">{children}</div>
    </section>
  );
}

function FileRow({ file, home, onOpen }: { file: MemFile; home: string; onOpen: () => void }) {
  const isNote = file.id.startsWith('m:');
  return (
    <button className="memory-row" onClick={onOpen}>
      <FileText {...ICON} />
      <span className="memory-row-main">
        <span className="memory-row-name">
          {file.name}
          {!isNote && <span className="memory-tag">{ENGINE[file.engine]}</span>}
          {isNote && file.type && <span className="memory-tag">{file.type}</span>}
        </span>
        <span className="memory-row-meta mono">{file.exists ? (isNote && file.description ? file.description : `${shortPath(tildePath(file.path, home))} · ${fmtSize(file.size)} · ${fmtAgo(file.mtime)}`) : t('Not written yet. Open it to start one')}</span>
      </span>
      <ChevronRight {...ICON} />
    </button>
  );
}

/** A text file in a dialog: read when it opens, saved only if nobody changed it meanwhile. */
function Editor({ title, where, load, save, remove, extra, onClose }: { title: string; where: string; load: () => Promise<{ text: string; mtime: number }>; save: (text: string, mtime: number) => Promise<{ text: string; mtime: number }>; remove?: { ask: string; body: string; run: () => Promise<unknown> }; extra?: React.ReactNode; onClose: (changed: boolean) => void }) {
  const [read, setRead] = useState<{ text: string; mtime: number } | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const dirty = read !== null && text !== read.text;

  useEffect(() => {
    load().then(
      (r) => {
        setRead(r);
        setText(r.text);
      },
      (err) => setError((err as Error).message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = async () => {
    if (dirty && !(await askConfirm({ title: t('Close without saving?'), body: t('What you changed in {name} is lost.', { name: title }), confirm: t('Close'), danger: true }))) return;
    onClose(changed);
  };
  const onSave = async () => {
    if (!read) return;
    setBusy(true);
    setError('');
    try {
      const done = await save(text, read.mtime);
      setRead(done);
      setText(done.text);
      setChanged(true);
      toast(t('Saved'));
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  const onRemove = async () => {
    if (!remove || !(await askConfirm({ title: remove.ask, body: remove.body, confirm: t('Remove'), danger: true }))) return;
    try {
      await remove.run();
      onClose(true);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Dialog title={title} onClose={close} width={760}>
      <div className="memory-editor">
        <p className="memory-where mono" title={where}>
          {where}
        </p>
        {extra}
        {read ? <textarea className="memory-text" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label={title} autoFocus /> : <div className="memory-empty">{error ? null : <Waiting text={t('Opening')} state="connecting" />}</div>}
        {error && <p className="neg">{error}</p>}
        <footer className="dialog-foot">
          {remove && (
            <button className="btn btn-danger memory-remove" onClick={onRemove}>
              {t('Remove')}
            </button>
          )}
          <button className="btn" onClick={close}>
            {t('Close')}
          </button>
          <button className="btn btn-primary" disabled={!dirty || busy} onClick={onSave}>
            {t('Save')}
          </button>
        </footer>
      </div>
    </Dialog>
  );
}

// ---- skills ------------------------------------------------------------------------

function Skills() {
  const [data, setData] = useState<SkillData | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<Skill | null>(null);
  const [adding, setAdding] = useState<'' | 'github' | 'new'>('');

  const load = () =>
    get<SkillData>('/api/skills').then(
      (d) => {
        setData(d);
        setError('');
      },
      (err) => setError((err as Error).message),
    );
  useEffect(() => {
    load();
  }, []);

  if (error) return <p className="memory-empty neg">{error}</p>;
  if (!data) return <div className="memory-empty"><Waiting text={t('Reading the skills')} state="connecting" /></div>;

  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = data.skills.filter((s) => words.every((w) => s.name.toLowerCase().includes(w) || s.description.toLowerCase().includes(w)));
  const toggle = async (skill: Skill, engine: Engine) => {
    const on = !skill.engines[engine];
    // Shown at once; the list is read again to say what is really there.
    setData((d) => d && { ...d, skills: d.skills.map((s) => (s.name === skill.name ? { ...s, engines: { ...s.engines, [engine]: on } } : s)) });
    try {
      await api('/api/skills/connect', { name: skill.name, engine, on });
    } catch (err) {
      toast((err as Error).message);
    }
    load();
  };

  return (
    <div className="memory-col memory-col-wide">
      <p className="memory-lede">{t('A skill is a folder of instructions an agent loads when the work calls for it. Each engine looks for skills in a folder of its own: connect a skill to the engines that are to have it. New conversations pick up the change.')}</p>
      <div className="skill-bar">
        <input className="filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('Filter {n} skills', { n: data.skills.length })} aria-label={t('Filter skills')} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <button className="btn btn-sm" onClick={() => setAdding('github')}>
          <Github {...ICON} />
          {t('From GitHub')}
        </button>
        <button className="btn btn-sm" onClick={() => setAdding('new')}>
          <Plus {...ICON} />
          {t('New skill')}
        </button>
      </div>
      <section className="memory-card">
        <div className="memory-list">
          {shown.length === 0 && <p className="memory-none">{data.skills.length ? t('No skill matches') : t('There are no skills on this machine yet')}</p>}
          {shown.map((s) => (
            <div key={s.name} className="skill-row">
              <button className="skill-main" onClick={() => setOpen(s)} title={tildePath(s.path, data.home)}>
                <Sparkles {...ICON} />
                <span className="memory-row-main">
                  <span className="memory-row-name">{s.name}</span>
                  <span className="memory-row-meta">{s.description || t('No description')}</span>
                </span>
              </button>
              <span className="skill-engines" role="group" aria-label={t('Engines that have {name}', { name: s.name })}>
                {ENGINES.map((e) => (
                  <button key={e} className={`skill-engine ${s.engines[e] ? 'on' : ''}`} aria-pressed={s.engines[e]} disabled={!data.engines[e].installed && !s.engines[e]} title={!data.engines[e].installed && !s.engines[e] ? t('{engine} is not on this machine', { engine: ENGINE[e] }) : s.engines[e] ? t('Take it away from {engine}', { engine: ENGINE[e] }) : t('Connect it to {engine}', { engine: ENGINE[e] })} onClick={() => toggle(s, e)}>
                    {ENGINE[e]}
                  </button>
                ))}
              </span>
            </div>
          ))}
        </div>
      </section>
      <p className="memory-foot">{t('Skills that come inside a Claude Code plugin are not listed: the plugin manages them.')}</p>
      {open && (
        <Editor
          title={open.name}
          where={`${tildePath(open.path, data.home)}/SKILL.md`}
          extra={open.copies ? <p className="memory-warn">{t('More than one engine holds its own copy of this skill. This is the one in {path}.', { path: shortPath(tildePath(open.path, data.home)) })}</p> : undefined}
          load={() => get<{ text: string; mtime: number }>(`/api/skills/read?name=${encodeURIComponent(open.name)}`)}
          save={(text, mtime) => api<{ text: string; mtime: number }>('/api/skills/save', { name: open.name, text, mtime })}
          remove={{ ask: t('Remove the skill {name}?', { name: open.name }), body: t('It leaves every engine. Its folder is kept in the trash folder of Puente.'), run: () => api('/api/skills/remove', { name: open.name }) }}
          onClose={(changed) => {
            setOpen(null);
            if (changed) load();
          }}
        />
      )}
      {adding === 'github' && (
        <FromGitHub
          onClose={(done) => {
            setAdding('');
            if (done) load();
          }}
        />
      )}
      {adding === 'new' && (
        <NewSkill
          onClose={(done) => {
            setAdding('');
            if (done) load();
          }}
        />
      )}
    </div>
  );
}

function FromGitHub({ onClose }: { onClose: (done: boolean) => void }) {
  const [source, setSource] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (names?: string[]) => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ choose?: Found[]; installed?: string[] }>('/api/skills/install', { source, names });
      if (r.choose) {
        setFound(r.choose);
        setPicked(new Set());
      } else {
        toast(r.installed?.length === 1 ? t('{name} is installed and connected', { name: r.installed[0] }) : t('{n} skills installed and connected', { n: r.installed?.length ?? 0 }));
        return onClose(true);
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  const flip = (name: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (!next.delete(name)) next.add(name);
      return next;
    });

  return (
    <Dialog title={t('Skills from GitHub')} onClose={() => onClose(false)} width={560}>
      <form
        className="dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          if (found) run([...picked]);
          else run();
        }}
      >
        <label className="field">
          {t('Repository')}
          <input
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setFound(null);
            }}
            placeholder={t('owner/name, or the address of the skill on GitHub')}
            autoFocus
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </label>
        {found && (
          <div className="memory-list skill-found">
            {found.map((f) => (
              <label key={f.name} className="skill-pick">
                <input type="checkbox" checked={picked.has(f.name)} onChange={() => flip(f.name)} />
                <span className="memory-row-main">
                  <span className="memory-row-name">{f.name}</span>
                  <span className="memory-row-meta">{f.description || t('No description')}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        <p className="menu-hint">{found ? t('This repository has {n} skills. Choose the ones you want.', { n: found.length }) : t('A skill can bring scripts that your agents will run. Install only from someone you trust. It uses the GitHub session of this machine, so your private repositories work too.')}</p>
        {error && <p className="neg">{error}</p>}
        <footer className="dialog-foot">
          <button type="button" className="btn" onClick={() => onClose(false)}>
            {t('Cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !source.trim() || (found !== null && picked.size === 0)}>
            {busy ? t('Bringing it') : found ? t('Install {n}', { n: picked.size }) : t('Look for skills')}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function NewSkill({ onClose }: { onClose: (done: boolean) => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const made = await api<{ name: string }>('/api/skills/new', { name, description, body });
      toast(t('{name} is installed and connected', { name: made.name }));
      return onClose(true);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  return (
    <Dialog title={t('New skill')} onClose={() => onClose(false)} width={640}>
      <form
        className="dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <label className="field">
          {t('Name')}
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="weekly-report" autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={64} />
        </label>
        <label className="field">
          {t('When to use it')}
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('One line the agent reads to decide whether this skill applies')} maxLength={400} />
        </label>
        <label className="field">
          {t('Instructions')}
          <textarea className="memory-text memory-text-short" value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('The steps to follow, as you would explain them to someone doing it for the first time')} spellCheck={false} />
        </label>
        {error && <p className="neg">{error}</p>}
        <footer className="dialog-foot">
          <button type="button" className="btn" onClick={() => onClose(false)}>
            {t('Cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim() || !description.trim()}>
            {t('Create and connect')}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
