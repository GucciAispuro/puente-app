// The machine Puente runs on: how loaded it is, a terminal and its files.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowRight, CornerLeftUp, Download, File as FileIcon, Folder, FolderPlus, HardDrive, Home, Menu as MenuIcon, Moon, RotateCw, Upload } from 'lucide-react';
import { Waiting, askConfirm, askText } from './ui';
import { Tabs } from './fx';
import { fmtAgo, fmtBytes, fmtUptime } from './format';
import { api, hostHint, loadHosts, set, toast, useStore, visitHost } from './store';

const TerminalPane = lazy(() => import('./TerminalPane'));
const ScreenPane = lazy(() => import('./ScreenPane'));

const ICON = { size: 16, strokeWidth: 1.5 } as const;

type Tab = 'status' | 'terminal' | 'files' | 'screen';
const TABS: { id: Tab; label: string }[] = [
  { id: 'status', label: 'Estado' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'files', label: 'Archivos' },
  { id: 'screen', label: 'Pantalla' },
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
  const choose = (t: Tab) => {
    localStorage.setItem('puente-machine-tab', t);
    setTab(t);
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
        <button className="icon-btn nav-toggle" aria-label="Abrir navegación" onClick={() => set({ navOpen: true })}>
          <MenuIcon {...ICON} />
        </button>
        <div>
          <h1>{status?.name.split('.')[0] ?? 'Máquina'}</h1>
          <p>{status ? `${status.system} · encendida hace ${fmtUptime(status.uptime)}` : 'Leyendo el estado'}</p>
        </div>
        {/* Each machine runs its own Puente: the others are one press away. */}
        {others.map((h) => (
          <button key={h.name} className="btn btn-sm host-jump" disabled={!h.url} onClick={() => visitHost(h)} title={h.url ? `Usar ${h.name} desde aquí` : `${h.name}: ${hostHint(h).toLowerCase()}`}>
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
        <Suspense fallback={<Waiting text="Cargando la terminal" state="connecting" />}>
          <TerminalPane />
        </Suspense>
      )}
      {tab === 'files' && <FilesPanel />}
      {tab === 'screen' && (
        <Suspense fallback={<Waiting text="Cargando la pantalla" state="connecting" />}>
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
        ? { title: `¿Reiniciar ${name}?`, body: 'Se cierran los agentes, las terminales y todo lo que esté abierto en esta máquina. Puente vuelve solo si está configurado para abrirse al iniciar sesión.', confirm: 'Reiniciar', danger: true }
        : { title: `¿Suspender ${name}?`, body: 'La máquina se duerme y deja de responder en el tailnet. No vas a poder volver a entrar desde aquí hasta que alguien la despierte.', confirm: 'Suspender', danger: true },
    );
    if (!ok) return;
    try {
      await api('/api/machine/power', { action, confirm: status.name });
      toast(action === 'restart' ? `${name} se está reiniciando` : `${name} se está suspendiendo`);
    } catch (err) {
      toast((err as Error).message);
    }
  };

  if (!status) return <Waiting text="Leyendo el estado de la máquina" state="searching" />;
  const mem = status.memory;
  return (
    <div className="page machine-status">
      <dl className="gauges">
        <Gauge label="CPU" value={`${Math.round(status.cpu)}%`} detail={`${status.cores} núcleos`} share={status.cpu / 100} />
        <Gauge label="Memoria" value={`${Math.round((mem.used / mem.total) * 100)}%`} detail={`${fmtBytes(mem.used)} de ${fmtBytes(mem.total)}`} share={mem.used / mem.total} />
        {status.disks.map((d) => (
          <Gauge key={d.name} label={d.name} value={`${Math.round((d.used / d.total) * 100)}%`} detail={`${fmtBytes(d.total - d.used)} libres de ${fmtBytes(d.total)}`} share={d.used / d.total} />
        ))}
      </dl>

      <section className="fleet-group">
        <h2>Lo que más consume</h2>
        <div className="procs">
          {!procs && <Waiting text="Leyendo procesos" state="searching" />}
          {procs?.length === 0 && <p className="machine-note">No se pudo leer la lista de procesos</p>}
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
        <h2>Energía</h2>
        <div className="power">
          <button className="btn" onClick={() => power('restart')}>
            <RotateCw {...ICON} />
            <span>Reiniciar</span>
          </button>
          <button className="btn" onClick={() => power('sleep')}>
            <Moon {...ICON} />
            <span>Suspender</span>
          </button>
          <p>Las dos acciones piden confirmación antes de ejecutarse.</p>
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
        if (typeof next?.supported !== 'boolean') throw new Error('otro servidor');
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
        <p className="machine-note">La interfaz ya es la nueva, pero Puente sigue corriendo con el código anterior. Reinícialo en la máquina para terminar de actualizar; después esta sección podrá hacerlo sola.</p>
      </section>
    );
  if (!info) return null;
  const name = machine.split('.')[0];

  const start = async (only: '' | 'restart') => {
    const working = info.agentsRunning ? ` Hay ${info.agentsRunning === 1 ? 'un agente trabajando' : `${info.agentsRunning} agentes trabajando`}: se interrumpe y habrá que pedirle que siga.` : '';
    const ok = await askConfirm(
      only
        ? { title: `¿Reiniciar Puente en ${name}?`, body: `Puente se apaga y vuelve a abrir, unos segundos. Las terminales abiertas se cierran.${working}`, confirm: 'Reiniciar Puente', danger: true }
        : { title: `¿Actualizar Puente en ${name}?`, body: `Baja los cambios, instala lo que falte, compila y reinicia Puente. Si algo falla antes del reinicio, Puente se queda como está. Las terminales abiertas se cierran.${working}`, confirm: 'Actualizar', danger: !!info.agentsRunning },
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
            <span>Actualizar</span>
          </button>
          <button className="btn" onClick={() => start('restart')} disabled={busy}>
            <RotateCw {...ICON} />
            <span>Reiniciar Puente</span>
          </button>
          <button className="btn" onClick={check} disabled={busy || checking}>
            <span>{checking ? 'Buscando' : 'Buscar cambios'}</span>
          </button>
          <p>
            {lost
              ? `Puente no volvió a responder. Hay que abrirlo en ${name}; lo que dijo al arrancar está en .puente/reinicio.log.`
              : waitingFor
                ? 'Reiniciando Puente. Esta página se recarga sola cuando vuelva.'
                : info.running
                  ? `${info.step || 'Actualizando'}…`
                  : info.error
                    ? `La actualización falló y Puente quedó como estaba: ${info.error}`
                    : !info.tracked
                      ? `En ${info.branch} (${info.commit}). Esta rama no sigue a ninguna en GitHub, así que no hay con qué comparar.`
                      : behind
                        ? `${behind === 1 ? 'Hay 1 cambio nuevo' : `Hay ${behind} cambios nuevos`} en ${info.branch}. Instalado: ${info.commit}.`
                        : `Al día en ${info.branch}: ${info.commit}, ${info.subject}${info.committedAt ? ` (${fmtAgo(info.committedAt)})` : ''}.`}
          </p>
          {!busy && !info.error && behind > 0 && (
            <ul className="update-incoming">
              {info.incoming!.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
              {behind > info.incoming!.length && <li>y {behind - info.incoming!.length} más</li>}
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
      xhr.onerror = () => patch({ error: 'La subida se cortó' });
      xhr.onload = () => {
        if (xhr.status === 200) {
          setSending((list) => list.filter((s) => s.id !== id));
          open(here);
        } else {
          let message = 'No se pudo subir';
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
    const name = await askText({ title: 'Nueva carpeta', label: 'Nombre', confirm: 'Crear' });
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
        <button type="button" className="icon-btn" title="Carpeta personal" aria-label="Carpeta personal" onClick={() => open(listing?.home ?? '')}>
          <Home {...ICON} />
        </button>
        <button type="button" className="icon-btn" title="Subir un nivel" aria-label="Subir un nivel" disabled={!listing?.parent} onClick={() => listing?.parent && open(listing.parent)}>
          <CornerLeftUp {...ICON} />
        </button>
        <input className="mono" value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} autoCapitalize="none" autoCorrect="off" aria-label="Ruta de la carpeta" placeholder={here === DRIVES ? 'Unidades de esta máquina' : ''} />
      </form>
      <div className="files-actions">
        <button className="btn btn-sm" disabled={!inFolder} onClick={() => picker.current?.click()}>
          <Upload {...ICON} />
          <span>Subir archivos</span>
        </button>
        <button className="btn btn-sm" disabled={!inFolder} onClick={newFolder}>
          <FolderPlus {...ICON} />
          <span>Nueva carpeta</span>
        </button>
        {hiddenCount > 0 && (
          <button className="btn btn-sm files-hidden" aria-pressed={hidden} onClick={() => setHidden((h) => !h)}>
            {hidden ? 'Esconder ocultos' : `Ver ${hiddenCount} ocultos`}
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
                  Quitar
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
        {!error && listing && entries.length === 0 && <p className="dir-empty">Esta carpeta está vacía</p>}
        {!error &&
          entries.map((e) =>
            e.dir ? (
              <button key={e.name} className="file" onClick={() => open(join(e.name))}>
                <span className="row-icon">{here === DRIVES ? <HardDrive {...ICON} /> : <Folder {...ICON} />}</span>
                <span className="file-name">{e.name}</span>
                <span className="file-meta mono">{e.mtime ? fmtAgo(e.mtime) : ''}</span>
              </button>
            ) : (
              <a key={e.name} className="file" href={`/api/files/download?path=${encodeURIComponent(join(e.name))}`} download={e.name} title={`Descargar ${e.name}`}>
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
        {listing?.truncated && <p className="dir-empty">Hay más elementos de los que se muestran</p>}
      </div>
    </div>
  );
}
