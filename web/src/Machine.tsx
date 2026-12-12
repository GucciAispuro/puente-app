// The machine Puente runs on: how loaded it is, a terminal and its files.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowRight, CornerLeftUp, Download, File as FileIcon, Folder, FolderPlus, HardDrive, Home, Menu as MenuIcon, Moon, RotateCw, Upload } from 'lucide-react';
import { Waiting, askConfirm, askText } from './ui';
import { Tabs } from './fx';
import { fmtAgo, fmtBytes, fmtUptime } from './format';
import { api, hostHint, loadHosts, set, toast, useStore, visitHost } from './store';
import { t, tc } from './i18n';

const TerminalPane = lazy(() => import('./TerminalPane'));
const ScreenPane = lazy(() => import('./ScreenPane'));

const ICON = { size: 16, strokeWidth: 1.5 } as const;

type Tab = 'status' | 'terminal' | 'files' | 'screen';
const TABS: { id: Tab; label: string }[] = [
  { id: 'status', label: t('Status') },
  { id: 'terminal', label: 'Terminal' },
  { id: 'files', label: t('Files') },
  { id: 'screen', label: t('Screen') },
];

type Status = {
  name: string;
  system: string;
  release: string;
  uptime: number;
  cores: number;
  cpu: number;
  memory: { total: number; used: number };
  disks: { name: string; total: number; used: number }[];
  desktop: boolean;
};
type Proc = { pid: number; name: string; cpu: number; memory: number };

export function Machine() {
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('puente-machine-tab') as Tab) || 'status');
  const [status, setStatus] = useState<Status | null>(null);
  const others = useStore((s) => s.hosts)?.filter((h) => !h.self) ?? [];
  useEffect(() => loadHosts(), []);
  const choose = (next: Tab) => {
    localStorage.setItem('puente-machine-tab', next);
    setTab(next);
  };

  useEffect(() => {
    let alive = true;
    const read = () => api<Status>('/api/machine').then((s) => alive && setStatus(s), () => {});
    read();
    // The load figures only matter while someone is looking at them.
    const timer = setInterval(() => !document.hidden && read(), 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <section className="machine">
      <header className="page-head">
        <button className="icon-btn nav-toggle" aria-label={t('Open navigation')} onClick={() => set({ navOpen: true })}>
          <MenuIcon {...ICON} />
        </button>
        <div>
          <h1>{status?.name.split('.')[0] ?? t('Machine')}</h1>
          <p>{status ? t('{system} · up for {time}', { system: status.system, time: fmtUptime(status.uptime) }) : t('Reading the status')}</p>
        </div>
        {/* Each machine runs its own Puente: the others are one press away. */}
        {others.map((h) => (
          <button key={h.name} className="btn btn-sm host-jump" disabled={!h.url} onClick={() => visitHost(h)} title={h.url ? t('Use {name} from here', { name: h.name }) : `${h.name}: ${hostHint(h).toLowerCase()}`}>
            <i className={h.url ? 'on' : ''} />
            <span>{h.name}</span>
            {h.url && <ArrowRight {...ICON} />}
          </button>
        ))}
      </header>
      <div className="machine-tabs">
        <Tabs tabs={TABS} value={tab} onChange={choose} />
      </div>
      {tab === 'status' && <StatusPanel status={status} />}
      {tab === 'terminal' && (
        <Suspense fallback={<Waiting text={t('Loading the terminal')} state="connecting" />}>
          <TerminalPane />
        </Suspense>
      )}
      {tab === 'files' && <FilesPanel />}
      {tab === 'screen' && (
        <Suspense fallback={<Waiting text={t('Loading the screen')} state="connecting" />}>
          <ScreenPane />
        </Suspense>
      )}
    </section>
  );
}

// ---- status and power --------------------------------------------------------

function Gauge({ label, value, detail, share }: { label: string; value: string; detail: string; share: number }) {
  const level = share >= 0.9 ? 'high' : share >= 0.75 ? 'warn' : 'ok';
  return (
    <div className="gauge">
      <dt>{label}</dt>
      <dd className="mono">{value}</dd>
      <div className={`gauge-bar gauge-${level}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
        <i style={{ width: `${Math.max(1, Math.min(100, share * 100))}%` }} />
      </div>
      <p>{detail}</p>
    </div>
  );
}

function StatusPanel({ status }: { status: Status | null }) {
  const [procs, setProcs] = useState<Proc[] | null>(null);

  useEffect(() => {
    let alive = true;
    const read = () => api<{ processes: Proc[] }>('/api/machine/processes').then((r) => alive && setProcs(r.processes), () => {});
    read();
    const timer = setInterval(() => !document.hidden && read(), 6000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const power = async (action: 'restart' | 'sleep') => {
    if (!status) return;
    const name = status.name.split('.')[0];
    const ok = await askConfirm(
      action === 'restart'
        ? { title: t('Restart {name}?', { name }), body: t('The agents, the terminals and everything open on this machine are closed. Puente comes back on its own if it is set to open at login.'), confirm: t('Restart'), danger: true }
        : { title: t('Put {name} to sleep?', { name }), body: t('The machine goes to sleep and stops answering on the tailnet. You will not be able to get back in from here until someone wakes it up.'), confirm: t('Sleep'), danger: true },
    );
    if (!ok) return;
    try {
      await api('/api/machine/power', { action, confirm: status.name });
      toast(action === 'restart' ? t('{name} is restarting', { name }) : t('{name} is going to sleep', { name }));
    } catch (err) {
      toast((err as Error).message);
    }
  };

  if (!status) return <Waiting text={t("Reading the machine's status")} state="searching" />;
  const mem = status.memory;
  return (
    <div className="page machine-status">
      <dl className="gauges">
        <Gauge label="CPU" value={`${Math.round(status.cpu)}%`} detail={t('{n} cores', { n: status.cores })} share={status.cpu / 100} />
        <Gauge label={t('Memory')} value={`${Math.round((mem.used / mem.total) * 100)}%`} detail={t('{used} of {total}', { used: fmtBytes(mem.used), total: fmtBytes(mem.total) })} share={mem.used / mem.total} />
        {status.disks.map((d) => (
          <Gauge key={d.name} label={d.name} value={`${Math.round((d.used / d.total) * 100)}%`} detail={t('{free} free of {total}', { free: fmtBytes(d.total - d.used), total: fmtBytes(d.total) })} share={d.used / d.total} />
        ))}
      </dl>

      <section className="fleet-group">
        <h2>{t('Top processes')}</h2>
        <div className="procs">
          {!procs && <Waiting text={t('Reading processes')} state="searching" />}
          {procs?.length === 0 && <p className="machine-note">{t('Could not read the process list')}</p>}
          {procs?.map((p) => (
            <div key={p.pid} className="proc">
              <span className="proc-name">{p.name}</span>
              <span className="mono proc-pid">{p.pid}</span>
              <span className="mono">{p.cpu.toFixed(1)}%</span>
              <span className="mono">{fmtBytes(p.memory)}</span>
            </div>
          ))}
        </div>
      </section>

      <UpdateSection machine={status.name} />

      <section className="fleet-group">
        <h2>{t('Power')}</h2>
        <div className="power">
          <button className="btn" onClick={() => power('restart')}>
            <RotateCw {...ICON} />
            <span>{t('Restart')}</span>
          </button>
          <button className="btn" onClick={() => power('sleep')}>
            <Moon {...ICON} />
            <span>{t('Sleep')}</span>
          </button>
          <p>{t('Both actions ask for confirmation before they run.')}</p>
        </div>
      </section>
    </div>
  );
}

// ---- updating Puente ---------------------------------------------------------

type Update = {
  supported: boolean;
  reason: string;
  startedAt: number;
  agentsRunning: number;
  running: boolean;
  restarting: boolean;
  step: string;
  log: string[];
  error: string;
  branch?: string;
  commit?: string;
  subject?: string;
  committedAt?: number;
  tracked?: boolean;
  behind?: number;
  incoming?: string[];
};

function UpdateSection({ machine }: { machine: string }) {
  const [info, setInfo] = useState<Update | null>(null);
  const [checking, setChecking] = useState(false);
  // Set while this page waits for the server that replaces the one it asked to restart.
  const [waitingFor, setWaitingFor] = useState(0);
  const [lost, setLost] = useState(false);
  const logEnd = useRef<HTMLSpanElement>(null);

  // A server from before this section existed answers with something else: the page was rebuilt but Puente was not restarted.
  const [stale, setStale] = useState(false);
  const read = (check = false) =>
    api<Update>(`/api/machine/update${check ? '?check' : ''}`).then((next) => {
      if (typeof next?.supported === 'boolean' && Array.isArray(next.log)) setInfo(next);
      else setStale(true);
    });
  useEffect(() => {
    setChecking(true);
    read(true)
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);

  const busy = !!info?.running || !!info?.restarting || waitingFor > 0;
  useEffect(() => {
    if (!busy) return;
    let tries = 0;
    const timer = setInterval(async () => {
      try {
        const next = await api<Update>('/api/machine/update');
        if (typeof next?.supported !== 'boolean') throw new Error('another server');
        if (waitingFor && next.startedAt !== waitingFor) {
          // A different server answered: the new one. Its page may be new too.
          location.reload();
          return;
        }
        setInfo(next);
        if (next.restarting && !waitingFor) setWaitingFor(next.startedAt);
      } catch {
        // No answer is expected while it restarts.
        if (info && !waitingFor) setWaitingFor(info.startedAt);
        if (++tries > 60) {
          setLost(true);
          clearInterval(timer);
        }
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [busy, waitingFor]);
  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [info?.log.length]);

  if (stale && !info)
    return (
      <section className="fleet-group">
        <h2>Puente</h2>
        <p className="machine-note">{t('The interface is already the new one, but Puente is still running the previous code. Restart it on the machine to finish updating; after that, this section will be able to do it on its own.')}</p>
      </section>
    );
  if (!info) return null;
  const name = machine.split('.')[0];

  const start = async (only: '' | 'restart') => {
    // A second sentence for the confirmation, only when it would interrupt someone.
    const working = !info.agentsRunning
      ? ''
      : ` ${info.agentsRunning === 1 ? t('One agent is working: it gets interrupted and you will have to ask it to continue.') : t('{n} agents are working: they get interrupted and you will have to ask them to continue.', { n: info.agentsRunning })}`;
    const ok = await askConfirm(
      only
        ? { title: t('Restart Puente on {name}?', { name }), body: `${t('Puente shuts down and opens again; it takes a few seconds. Open terminals are closed.')}${working}`, confirm: t('Restart Puente'), danger: true }
        : { title: t('Update Puente on {name}?', { name }), body: `${t('It pulls the changes, installs whatever is missing, builds and restarts Puente. If something fails before the restart, Puente stays as it is. Open terminals are closed.')}${working}`, confirm: t('Update'), danger: !!info.agentsRunning },
    );
    if (!ok) return;
    try {
      setLost(false);
      await api('/api/machine/update', { confirm: machine, only });
      await read();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const check = () => {
    setChecking(true);
    read(true)
      .catch((err) => toast((err as Error).message))
      .finally(() => setChecking(false));
  };

  const behind = info.behind ?? 0;
  return (
    <section className="fleet-group">
      <h2>Puente</h2>
      {!info.supported ? (
        <p className="machine-note">{info.reason}</p>
      ) : (
        <div className="power">
          <button className="btn btn-primary" onClick={() => start('')} disabled={busy || behind === 0}>
            <ArrowDownToLine {...ICON} />
            <span>{t('Update')}</span>
          </button>
          <button className="btn" onClick={() => start('restart')} disabled={busy}>
            <RotateCw {...ICON} />
            <span>{t('Restart Puente')}</span>
          </button>
          <button className="btn" onClick={check} disabled={busy || checking}>
            <span>{checking ? tc('updates', 'Checking') : t('Check for changes')}</span>
          </button>
          <p>
            {lost
              ? t('Puente did not answer again. It has to be opened on {name}; what it said on startup is in {file}.', { name, file: '.puente/reinicio.log' })
              : waitingFor
                ? t('Restarting Puente. This page reloads on its own when it is back.')
                : info.running
                  ? `${info.step || t('Updating')}…`
                  : info.error
                    ? t('The update failed and Puente was left as it was: {error}', { error: info.error })
                    : !info.tracked
                      ? t('On {branch} ({commit}). This branch does not track any branch on GitHub, so there is nothing to compare with.', { branch: info.branch!, commit: info.commit! })
                      : behind
                        ? behind === 1
                          ? t('There is 1 new change on {branch}. Installed: {commit}.', { branch: info.branch!, commit: info.commit! })
                          : t('There are {n} new changes on {branch}. Installed: {commit}.', { n: behind, branch: info.branch!, commit: info.commit! })
                        : info.committedAt
                          ? t('Up to date on {branch}: {commit}, {subject} ({ago}).', { branch: info.branch!, commit: info.commit!, subject: info.subject!, ago: fmtAgo(info.committedAt) })
                          : t('Up to date on {branch}: {commit}, {subject}.', { branch: info.branch!, commit: info.commit!, subject: info.subject! })}
          </p>
          {!busy && !info.error && behind > 0 && (
            <ul className="update-incoming">
              {info.incoming!.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
              {behind > info.incoming!.length && <li>{t('and {n} more', { n: behind - info.incoming!.length })}</li>}
            </ul>
          )}
          {(info.running || info.error) && info.log.length > 0 && (
            <pre className="update-log">
              {info.log.join('\n')}
              <span ref={logEnd} />
            </pre>
          )}
        </div>
      )}
    </section>
  );
}

// ---- files -------------------------------------------------------------------

type Entry = { name: string; dir: boolean; size: number; mtime: number };
type Listing = { path: string; parent: string | null; home: string; sep: string; entries: Entry[]; truncated: boolean };
type Sending = { id: number; name: string; done: number; total: number; error?: string };

const DRIVES = 'drives:';
let sendId = 0;

function FilesPanel() {
  const [listing, setListing] = useState<Listing | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);
  const [sending, setSending] = useState<Sending[]>([]);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const open = async (path: string) => {
    setError('');
    try {
      const data = await api<Listing>(`/api/files?path=${encodeURIComponent(path)}`);
      setListing(data);
      setTyped(data.path === DRIVES ? '' : data.path);
      localStorage.setItem('puente-files-dir', data.path);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    open(localStorage.getItem('puente-files-dir') || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const here = listing?.path ?? '';
  const inFolder = !!listing && here !== DRIVES;
  const join = (name: string) => (here === DRIVES ? name : here + (here.endsWith(listing!.sep) ? '' : listing!.sep) + name);

  const upload = (files: FileList | File[]) => {
    if (!inFolder) return;
    for (const file of Array.from(files)) {
      const id = ++sendId;
      const patch = (p: Partial<Sending>) => setSending((list) => list.map((s) => (s.id === id ? { ...s, ...p } : s)));
      setSending((list) => [...list, { id, name: file.name, done: 0, total: file.size }]);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/files/upload?dir=${encodeURIComponent(here)}&name=${encodeURIComponent(file.name)}`);
      xhr.upload.onprogress = (e) => patch({ done: e.loaded, total: e.total || file.size });
      xhr.onerror = () => patch({ error: t('The upload was cut off') });
      xhr.onload = () => {
        if (xhr.status === 200) {
          setSending((list) => list.filter((s) => s.id !== id));
          open(here);
        } else {
          let message = t('Could not upload');
          try {
            message = JSON.parse(xhr.responseText).error || message;
          } catch {
            // the server answered something that is not JSON
          }
          patch({ error: message });
        }
      };
      xhr.send(file);
    }
  };

  const newFolder = async () => {
    const name = await askText({ title: t('New folder'), label: t('Name'), confirm: t('Create') });
    if (!name) return;
    try {
      await api('/api/files/mkdir', { dir: here, name });
      open(here);
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const entries = listing?.entries.filter((e) => hidden || !e.name.startsWith('.')) ?? [];
  const hiddenCount = (listing?.entries.length ?? 0) - (listing?.entries.filter((e) => !e.name.startsWith('.')).length ?? 0);

  return (
    <div className="files">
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
        <input className="mono" value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} autoCapitalize="none" autoCorrect="off" aria-label={t('Folder path')} placeholder={here === DRIVES ? t("This machine's drives") : ''} />
      </form>
      <div className="files-actions">
        <button className="btn btn-sm" disabled={!inFolder} onClick={() => picker.current?.click()}>
          <Upload {...ICON} />
          <span>{t('Upload files')}</span>
        </button>
        <button className="btn btn-sm" disabled={!inFolder} onClick={newFolder}>
          <FolderPlus {...ICON} />
          <span>{t('New folder')}</span>
        </button>
        {hiddenCount > 0 && (
          <button className="btn btn-sm files-hidden" aria-pressed={hidden} onClick={() => setHidden((h) => !h)}>
            {hidden ? t('Hide hidden items') : t('Show {n} hidden items', { n: hiddenCount })}
          </button>
        )}
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) upload([...e.target.files]);
            e.target.value = '';
          }}
        />
      </div>
      {sending.length > 0 && (
        <ul className="sending">
          {sending.map((s) => (
            <li key={s.id} className={s.error ? 'neg' : ''}>
              <span className="sending-name">{s.name}</span>
              <span className="mono">{s.error ?? `${Math.round((s.done / Math.max(1, s.total)) * 100)}%`}</span>
              {s.error && (
                <button className="btn btn-sm" onClick={() => setSending((list) => list.filter((x) => x.id !== s.id))}>
                  {t('Remove')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div
        className={`file-list ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          if (!inFolder) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) upload([...e.dataTransfer.files]);
        }}
      >
        {error && <p className="dir-empty neg">{error}</p>}
        {!error && listing && entries.length === 0 && <p className="dir-empty">{t('This folder is empty')}</p>}
        {!error &&
          entries.map((e) =>
            e.dir ? (
              <button key={e.name} className="file" onClick={() => open(join(e.name))}>
                <span className="row-icon">{here === DRIVES ? <HardDrive {...ICON} /> : <Folder {...ICON} />}</span>
                <span className="file-name">{e.name}</span>
                <span className="file-meta mono">{e.mtime ? fmtAgo(e.mtime) : ''}</span>
              </button>
            ) : (
              <a key={e.name} className="file" href={`/api/files/download?path=${encodeURIComponent(join(e.name))}`} download={e.name} title={t('Download {name}', { name: e.name })}>
                <span className="row-icon">
                  <FileIcon {...ICON} />
                </span>
                <span className="file-name">{e.name}</span>
                <span className="file-meta mono">
                  {fmtBytes(e.size)} · {fmtAgo(e.mtime)}
                </span>
                <Download {...ICON} className="file-get" />
              </a>
            ),
          )}
        {listing?.truncated && <p className="dir-empty">{t('There are more items than the ones shown')}</p>}
      </div>
    </div>
  );
}
