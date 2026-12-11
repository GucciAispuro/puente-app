// Hermes and Grok Bot: agents that are not Claude Code but live on the same
// machine. Each view offers what that agent really exposes and says so.
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ExternalLink, Menu as MenuIcon, Paperclip, Play, RefreshCw, RotateCw, Square, Trash2, X } from 'lucide-react';
import { toAttachment, type Attachment } from './AgentView';
import { Orb, Waiting, askConfirm } from './ui';
import { Answering, Plush, Tabs } from './fx';
import { Prose } from './Transcript';
import { api, openMachine, openModal, refreshExternal, set, toast, useStore } from './store';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

function Head({ title, line, face, children }: { title: string; line: string; face?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="page-head">
      <button className="icon-btn nav-toggle" aria-label="Abrir navegación" onClick={() => set({ navOpen: true })}>
        <MenuIcon {...ICON} />
      </button>
      {face && <span className="ext-face">{face}</span>}
      <div>
        <h1>{title}</h1>
        <p>{line}</p>
      </div>
      {children}
    </header>
  );
}

// ---- Hermes ------------------------------------------------------------------

type Message = { id: string; role: 'user' | 'assistant' | 'error'; text: string; images?: string[]; localImages?: string[] };
type Tab = 'chat' | 'logs' | 'status';
const HERMES_TABS: { id: Tab; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'logs', label: 'Registros' },
  { id: 'status', label: 'Estado' },
];

export function HermesView() {
  const hermes = useStore((s) => s.external?.hermes);
  const [tab, setTab] = useState<Tab>('chat');
  const [working, setWorking] = useState('');

  const gateway = async (action: 'start' | 'stop' | 'restart') => {
    if (action !== 'start') {
      const ok = await askConfirm(
        action === 'stop'
          ? { title: '¿Detener el gateway de Hermes?', body: 'Hermes deja de contestar en Telegram y en sus demás canales hasta que lo inicies otra vez.', confirm: 'Detener', danger: true }
          : { title: '¿Reiniciar el gateway de Hermes?', body: 'Se corta lo que Hermes esté haciendo en este momento y vuelve a arrancar.', confirm: 'Reiniciar', danger: true },
      );
      if (!ok) return;
    }
    setWorking(action);
    try {
      await api('/api/external/hermes/gateway', { action });
      toast(action === 'start' ? 'Gateway de Hermes iniciado' : action === 'stop' ? 'Gateway de Hermes detenido' : 'Gateway de Hermes reiniciado');
    } catch (err) {
      toast((err as Error).message);
    }
    setWorking('');
    // The gateway takes a moment to come up or go away.
    setTimeout(refreshExternal, 1500);
    refreshExternal();
  };

  if (!hermes) return <Waiting text="Buscando a Hermes" state="searching" />;
  if (!hermes.installed) return <p className="machine-note">Hermes no está instalado en esta máquina.</p>;

  const noModel = hermes.gateway !== 'down' && hermes.trouble === 'no-model';
  const line = `${hermes.gateway === 'up' ? 'Gateway activo' : hermes.gateway === 'down' ? 'Gateway detenido' : 'No se sabe si el gateway corre'}${noModel ? ', sin modelo configurado' : ''}`;
  return (
    <section className="machine">
      <Head title="Hermes" line={`${line} · Nous Research`} face={<Plush type="droid" state={hermes.gateway === 'down' ? 'sleeping' : working ? 'working' : 'default'} />}>
        <div className="ext-actions">
          {hermes.gateway !== 'up' && (
            <button className="btn" disabled={!!working} onClick={() => gateway('start')} title="Iniciar el gateway" aria-label="Iniciar el gateway">
              <Play {...ICON} />
              <span>Iniciar</span>
            </button>
          )}
          {hermes.gateway !== 'down' && (
            <>
              <button className="btn" disabled={!!working} onClick={() => gateway('restart')} title="Reiniciar el gateway" aria-label="Reiniciar el gateway">
                <RotateCw {...ICON} />
                <span>Reiniciar</span>
              </button>
              <button className="btn" disabled={!!working} onClick={() => gateway('stop')} title="Detener el gateway" aria-label="Detener el gateway">
                <Square size={12} strokeWidth={0} fill="currentColor" />
                <span>Detener</span>
              </button>
            </>
          )}
        </div>
      </Head>
      <div className="machine-tabs">
        <Tabs tabs={HERMES_TABS} value={tab} onChange={setTab} />
      </div>
      {tab === 'chat' && <HermesChat withMemory={hermes.apiUp} noModel={noModel} />}
      {tab === 'logs' && <HermesLogs />}
      {tab === 'status' && <HermesState />}
    </section>
  );
}

function HermesChat({ withMemory, noModel }: { withMemory: boolean; noModel: boolean }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState('');
  const [images, setImages] = useState<Attachment[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const attach = async (files: Iterable<File>) => {
    if (!withMemory) return toast('Para mandarle imágenes a Hermes hace falta su servidor API activo');
    const added: Attachment[] = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const a = await toAttachment(file);
      if (a) added.push(a);
    }
    if (added.length) setImages((cur) => [...cur, ...added].slice(0, 4));
    else toast('Solo se pueden adjuntar imágenes');
  };

  const load = () => api<{ messages: Message[]; busy: boolean }>('/api/external/hermes/chat').then((r) => setMessages(r.messages), () => setMessages([]));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages, live]);

  const send = async () => {
    const text = draft.trim();
    if ((!text && !images.length) || sending) return;
    const sent = images;
    setDraft('');
    setImages([]);
    setSending(true);
    setLive('');
    setMessages((m) => [...(m ?? []), { id: `local-${Date.now()}`, role: 'user', text, localImages: sent.map((i) => i.url) }]);
    try {
      const res = await fetch('/api/external/hermes/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, images: sent.map(({ mediaType, data }) => ({ mediaType, data })) }) });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || 'Hermes no respondió');
      // The answer is written as Hermes produces it.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let so = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        so += decoder.decode(value, { stream: true });
        setLive(so);
      }
    } catch (err) {
      toast((err as Error).message);
    }
    setLive('');
    setSending(false);
    load();
    refreshExternal();
  };

  const reset = async () => {
    if (!(await askConfirm({ title: '¿Empezar una conversación nueva?', body: 'Se borra esta conversación de Puente. Lo que Hermes guardó en su propia memoria no se toca.', confirm: 'Empezar de nuevo', danger: true }))) return;
    await api('/api/external/hermes/reset', {}).catch(() => {});
    load();
  };

  return (
    <div className="ext-chat">
      <div className="scroll">
        <div className="column transcript">
          {messages?.length === 0 && !live && noModel && <p className="machine-note neg">Hermes no tiene un modelo configurado y no va a poder contestar. En «Estado» están los pasos.</p>}
          {messages?.length === 0 && !live && !noModel && (
            <p className="machine-note">{withMemory ? 'Escríbele a Hermes. La conversación continúa de un mensaje al siguiente.' : 'Escríbele a Hermes. Sin su servidor API activo, cada mensaje va suelto y no recuerda los anteriores; en «Estado» dice cómo activarlo.'}</p>
          )}
          {messages?.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="item user">
                {m.images?.length || m.localImages?.length ? (
                  <div className="sent-images">
                    {(m.localImages ?? m.images!.map((name) => `/api/upload/${name}`)).map((src) => (
                      <a key={src} href={src} target="_blank" rel="noreferrer">
                        <img src={src} alt="Imagen adjunta" loading="lazy" />
                      </a>
                    ))}
                  </div>
                ) : null}
                {m.text && <div className="bubble">{m.text}</div>}
              </div>
            ) : m.role === 'error' ? (
              <div key={m.id} className="item note note-error">
                <span>{m.text}</span>
              </div>
            ) : (
              <div key={m.id} className="item assistant">
                <Prose text={m.text} />
              </div>
            ),
          )}
          {sending && (
            <div className="item assistant">
              {live ? <Prose text={live} /> : <p className="ext-waiting">
                  <Orb state="working" label="Hermes está trabajando" />
                  Hermes está trabajando
                </p>}
            </div>
          )}
          <div ref={end} />
        </div>
      </div>
      <div className="dock">
        <div className="column">
          <Answering on={sending}>
            <form
              className="composer ext-composer"
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              {images.length > 0 && (
                <div className="attachments">
                  {images.map((img, i) => (
                    <div key={i} className="attachment">
                      <img src={img.url} alt="" />
                      <button type="button" aria-label="Quitar imagen" onClick={() => setImages((cur) => cur.filter((_, j) => j !== i))}>
                        <X size={12} strokeWidth={2} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={(e) => {
                  const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
                  if (files.length) {
                    e.preventDefault();
                    attach(files);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="Mensaje para Hermes"
                aria-label="Mensaje para Hermes"
                rows={1}
              />
              <div className="composer-bar">
                <button type="button" className="btn btn-sm" onClick={reset} disabled={sending || !messages?.length}>
                  <Trash2 {...ICON} />
                  <span>Conversación nueva</span>
                </button>
                <button type="button" className="icon-btn" onClick={() => picker.current?.click()} title="Adjuntar imagen" aria-label="Adjuntar imagen">
                  <Paperclip {...ICON} />
                </button>
                <input
                  ref={picker}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    if (e.target.files) attach([...e.target.files]);
                    e.target.value = '';
                  }}
                />
                <span className="card-spacer" />
                <button type="submit" className="btn btn-primary btn-send" aria-label="Enviar" title="Enviar (Enter)" disabled={(!draft.trim() && !images.length) || sending}>
                  <ArrowUp {...ICON} />
                </button>
              </div>
            </form>
          </Answering>
        </div>
      </div>
    </div>
  );
}

function HermesLogs() {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const box = useRef<HTMLPreElement>(null);

  const load = () => {
    setError('');
    api<{ text: string }>('/api/external/hermes/logs?lines=300').then(
      (r) => setText(r.text),
      (err) => setError(err.message),
    );
  };
  useEffect(load, []);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);

  return (
    <div className="ext-pane">
      <div className="files-actions">
        <button className="btn btn-sm" onClick={load}>
          <RefreshCw {...ICON} />
          <span>Actualizar</span>
        </button>
      </div>
      {error ? <p className="machine-note neg">{error}</p> : text === null ? <Waiting text="Leyendo los registros del gateway" state="searching" /> : <pre className="code ext-logs" ref={box}>{text || 'El registro está vacío'}</pre>}
    </div>
  );
}

function HermesState() {
  const hermes = useStore((s) => s.external?.hermes);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    api<{ text: string }>('/api/external/hermes/gateway').then((r) => setText(r.text), () => setText(''));
  }, [hermes?.gateway]);
  if (!hermes) return null;
  return (
    <div className="page ext-state">
      {hermes.gateway !== 'down' && hermes.trouble === 'no-model' && (
        <section className="fleet-group">
          <h2>Modelo</h2>
          <p className="neg">Hermes no tiene un modelo configurado. Su gateway corre, pero el último mensaje falló con «No LLM provider configured», así que no puede contestar aquí ni en sus demás canales.</p>
          <p>Para darle uno, abre una terminal en esta máquina (Máquina → Terminal) y corre:</p>
          <pre className="code">hermes model</pre>
          <p>Elige un proveedor y sigue lo que pida: iniciar sesión, por ejemplo con tu plan de ChatGPT, o pegar una llave de API. Eso lo haces tú; Puente no ve ni guarda esas credenciales. Después escríbele otra vez: este aviso se quita cuando Hermes contesta o cuando reinicias su gateway.</p>
        </section>
      )}
      <section className="fleet-group">
        <h2>Lo que dice Hermes</h2>
        <pre className="code">{text === null ? 'Preguntando' : text || 'hermes gateway status no devolvió nada'}</pre>
      </section>
      <section className="fleet-group">
        <h2>Servidor API</h2>
        {hermes.apiUp ? (
          <p>Activo. Puente chatea con Hermes por ahí, en una sola conversación que continúa.</p>
        ) : hermes.apiEnabled ? (
          <p>Está activado en la configuración de Hermes pero no responde. Corre dentro del gateway: si el gateway está detenido, inícialo; si lo acabas de activar, reinícialo.</p>
        ) : (
          <>
            <p>No está activado. Sin él, Puente le manda cada mensaje suelto y Hermes no recuerda los anteriores. Para activarlo, agrega estas dos líneas al archivo .env de Hermes y reinicia el gateway:</p>
            <pre className="code">{'API_SERVER_ENABLED=true\nAPI_SERVER_KEY=una-llave-larga-que-inventes'}</pre>
            <p>Puente lee esa llave del mismo archivo; no hay que copiarla aquí.</p>
          </>
        )}
        {hermes.apiEnabled && !hermes.apiKey && <p className="neg">Falta API_SERVER_KEY en el .env de Hermes; sin llave su servidor API no arranca.</p>}
      </section>
      <section className="fleet-group">
        <h2>Que Hermes le mande trabajo a tus agentes</h2>
        <p>Puente tiene un servidor MCP para eso: Hermes puede lanzar agentes de Claude Code, escribirles y leer lo que contestan, sin poder aprobar nada por ti.</p>
        <button className="btn" onClick={() => openModal({ kind: 'mcp' })}>
          Ver el token y la configuración
        </button>
      </section>
    </div>
  );
}

// ---- Grok Bot ----------------------------------------------------------------

const GROK_LIMIT = 1000;

export function GrokView() {
  const grok = useStore((s) => s.external?.grok);
  const [text, setText] = useState('');
  const [botId, setBotId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (grok) setBotId(grok.botId);
  }, [grok?.botId]);

  if (!grok) return <Waiting text="Buscando a Grok Bot" state="searching" />;
  if (!grok.installed) return <p className="machine-note">Grok Bot no está instalado en esta máquina.</p>;

  const open = async (message: string) => {
    setBusy(true);
    try {
      await api('/api/external/grok/open', { text: message });
      toast(message ? 'Quedó escrito en Grok Bot. Falta enviarlo ahí' : 'Grok Bot se abrió en la máquina');
      if (message) setText('');
    } catch (err) {
      toast((err as Error).message);
    }
    setBusy(false);
    setTimeout(refreshExternal, 1500);
  };

  const saveId = async () => {
    try {
      await api('/api/external/grok/config', { botId });
      toast(botId ? 'ID del Bot guardado' : 'Se usará tu Bot principal');
      refreshExternal();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  return (
    <section className="machine">
      <Head title="Grok Bot" line={`${grok.running ? 'La app está abierta' : 'La app está cerrada'} · xAI`} face={<Plush type="alien" state={!grok.running ? 'sleeping' : busy ? 'working' : 'default'} />}>
        <div className="ext-actions">
          <button className="btn" disabled={busy} onClick={() => open('')} title="Abrir Grok Bot en la máquina" aria-label="Abrir Grok Bot en la máquina">
            <ExternalLink {...ICON} />
            <span>Abrir en la máquina</span>
          </button>
        </div>
      </Head>
      <div className="page ext-state">
        <section className="fleet-group">
          <h2>Dejarle un mensaje</h2>
          <p>
            Grok Bot no tiene forma de recibir mensajes desde otro programa. Lo único que permite es abrir su app con el texto ya escrito en la caja; no lo envía. Para enviarlo hay que presionar Enter en la app, lo que puedes hacer desde{' '}
            <button className="ext-link" onClick={openMachine}>
              Máquina → Pantalla
            </button>
            .
          </p>
          <form
            className="ext-prompt"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) open(text);
            }}
          >
            <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, GROK_LIMIT))} placeholder="Mensaje para Grok Bot" aria-label="Mensaje para Grok Bot" rows={4} />
            <div className="ext-prompt-foot">
              <span className="mono">
                {text.length} / {GROK_LIMIT}
              </span>
              <button type="submit" className="btn btn-primary" disabled={!text.trim() || busy}>
                Dejarlo escrito en Grok Bot
              </button>
            </div>
          </form>
          <p className="ext-fine">Si la caja de Grok Bot ya tiene texto, la app no lo reemplaza.</p>
        </section>

        <section className="fleet-group">
          <h2>A cuál Bot</h2>
          <p>Sin un ID se usa tu Bot principal. Para otro, en Grok Bot haz clic en el nombre del Bot, elige Share y luego Copy link: el ID es el final de ese enlace.</p>
          <form
            className="ext-id"
            onSubmit={(e) => {
              e.preventDefault();
              saveId();
            }}
          >
            <input className="filter mono" value={botId} onChange={(e) => setBotId(e.target.value.trim())} placeholder="ID del Bot (opcional)" aria-label="ID del Bot" spellCheck={false} autoCapitalize="none" autoCorrect="off" />
            <button className="btn" type="submit" disabled={botId === grok.botId}>
              Guardar
            </button>
          </form>
        </section>
      </div>
    </section>
  );
}
