// Hermes and Grok Bot: agents that are not Claude Code but live on the same
// machine. Each view offers what that agent really exposes and says so.
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ExternalLink, Menu as MenuIcon, Paperclip, Play, RefreshCw, RotateCw, Square, Trash2, X } from 'lucide-react';
import { toAttachment, type Attachment } from './AgentView';
import { Orb, Waiting, askConfirm } from './ui';
import { Answering, Plush, Tabs } from './fx';
import { Prose } from './Transcript';
import { api, openMachine, openModal, refreshExternal, set, toast, useStore } from './store';
import { t, tx } from './i18n';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

function Head({ title, line, face, children }: { title: string; line: string; face?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="page-head">
      <button className="icon-btn nav-toggle" aria-label={t('Open navigation')} onClick={() => set({ navOpen: true })}>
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
  { id: 'logs', label: t('Logs') },
  { id: 'status', label: t('Status') },
];

export function HermesView() {
  const hermes = useStore((s) => s.external?.hermes);
  const [tab, setTab] = useState<Tab>('chat');
  const [working, setWorking] = useState('');

  const gateway = async (action: 'start' | 'stop' | 'restart') => {
    if (action !== 'start') {
      const ok = await askConfirm(
        action === 'stop'
          ? { title: t('Stop the Hermes gateway?'), body: t('Hermes stops answering on Telegram and on its other channels until you start it again.'), confirm: t('Stop'), danger: true }
          : { title: t('Restart the Hermes gateway?'), body: t('Whatever Hermes is doing right now is cut off, and it starts up again.'), confirm: t('Restart'), danger: true },
      );
      if (!ok) return;
    }
    setWorking(action);
    try {
      await api('/api/external/hermes/gateway', { action });
      toast(action === 'start' ? t('Hermes gateway started') : action === 'stop' ? t('Hermes gateway stopped') : t('Hermes gateway restarted'));
    } catch (err) {
      toast((err as Error).message);
    }
    setWorking('');
    // The gateway takes a moment to come up or go away.
    setTimeout(refreshExternal, 1500);
    refreshExternal();
  };

  if (!hermes) return <Waiting text={t('Looking for Hermes')} state="searching" />;
  if (!hermes.installed) return <p className="machine-note">{t('Hermes is not installed on this machine.')}</p>;

  const noModel = hermes.gateway !== 'down' && hermes.trouble === 'no-model';
  // A stopped gateway never reports a missing model, so that pair has no text.
  const line =
    hermes.gateway === 'down'
      ? t('Gateway stopped')
      : hermes.gateway === 'up'
        ? noModel
          ? t('Gateway running, no model configured')
          : t('Gateway running')
        : noModel
          ? t('Unknown whether the gateway is running, no model configured')
          : t('Unknown whether the gateway is running');
  return (
    <section className="machine">
      <Head title="Hermes" line={`${line} · Nous Research`} face={<Plush type="droid" state={hermes.gateway === 'down' ? 'sleeping' : working ? 'working' : 'default'} />}>
        <div className="ext-actions">
          {hermes.gateway !== 'up' && (
            <button className="btn" disabled={!!working} onClick={() => gateway('start')} title={t('Start the gateway')} aria-label={t('Start the gateway')}>
              <Play {...ICON} />
              <span>{t('Start')}</span>
            </button>
          )}
          {hermes.gateway !== 'down' && (
            <>
              <button className="btn" disabled={!!working} onClick={() => gateway('restart')} title={t('Restart the gateway')} aria-label={t('Restart the gateway')}>
                <RotateCw {...ICON} />
                <span>{t('Restart')}</span>
              </button>
              <button className="btn" disabled={!!working} onClick={() => gateway('stop')} title={t('Stop the gateway')} aria-label={t('Stop the gateway')}>
                <Square size={12} strokeWidth={0} fill="currentColor" />
                <span>{t('Stop')}</span>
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
    if (!withMemory) return toast(t('Sending images to Hermes needs its API server running'));
    const added: Attachment[] = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      const a = await toAttachment(file);
      if (a) added.push(a);
    }
    if (added.length) setImages((cur) => [...cur, ...added].slice(0, 4));
    else toast(t('Only images can be attached'));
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
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || t('Hermes did not respond'));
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
    if (!(await askConfirm({ title: t('Start a new conversation?'), body: t('This conversation is deleted from Puente. What Hermes saved in its own memory is left alone.'), confirm: t('Start over'), danger: true }))) return;
    await api('/api/external/hermes/reset', {}).catch(() => {});
    load();
  };

  return (
    <div className="ext-chat">
      <div className="scroll">
        <div className="column transcript">
          {messages?.length === 0 && !live && noModel && <p className="machine-note neg">{t('Hermes has no model configured and will not be able to answer. The steps are under "Status".')}</p>}
          {messages?.length === 0 && !live && !noModel && (
            <p className="machine-note">{withMemory ? t('Write to Hermes. The conversation carries on from one message to the next.') : t('Write to Hermes. Without its API server running, each message goes on its own and it does not remember the earlier ones; "Status" says how to turn it on.')}</p>
          )}
          {messages?.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="item user">
                {m.images?.length || m.localImages?.length ? (
                  <div className="sent-images">
                    {(m.localImages ?? m.images!.map((name) => `/api/upload/${name}`)).map((src) => (
                      <a key={src} href={src} target="_blank" rel="noreferrer">
                        <img src={src} alt={t('Attached image')} loading="lazy" />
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
                  <Orb state="working" label={t('Hermes is working')} />
                  {t('Hermes is working')}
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
                      <button type="button" aria-label={t('Remove image')} onClick={() => setImages((cur) => cur.filter((_, j) => j !== i))}>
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
                placeholder={t('Message for Hermes')}
                aria-label={t('Message for Hermes')}
                rows={1}
              />
              <div className="composer-bar">
                <button type="button" className="btn btn-sm" onClick={reset} disabled={sending || !messages?.length}>
                  <Trash2 {...ICON} />
                  <span>{t('New conversation')}</span>
                </button>
                <button type="button" className="icon-btn" onClick={() => picker.current?.click()} title={t('Attach image')} aria-label={t('Attach image')}>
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
                <button type="submit" className="btn btn-primary btn-send" aria-label={t('Send')} title={t('Send (Enter)')} disabled={(!draft.trim() && !images.length) || sending}>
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
          <span>{t('Refresh')}</span>
        </button>
      </div>
      {error ? <p className="machine-note neg">{error}</p> : text === null ? <Waiting text={t('Reading the gateway logs')} state="searching" /> : <pre className="code ext-logs" ref={box}>{text || t('The log is empty')}</pre>}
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
          <h2>{t('Model')}</h2>
          <p className="neg">{t('Hermes has no model configured. Its gateway is running, but the last message failed with "No LLM provider configured", so it cannot answer here or on its other channels.')}</p>
          <p>{t('To give it one, open a terminal on this machine (Machine → Terminal) and run:')}</p>
          <pre className="code">hermes model</pre>
          <p>{t('Choose a provider and follow what it asks for: signing in, for example with your ChatGPT plan, or pasting an API key. That part is yours to do; Puente neither sees nor stores those credentials. Then write to it again: this notice goes away when Hermes answers or when you restart its gateway.')}</p>
        </section>
      )}
      <section className="fleet-group">
        <h2>{t('What Hermes says')}</h2>
        <pre className="code">{text === null ? t('Asking') : text || t('hermes gateway status returned nothing')}</pre>
      </section>
      <section className="fleet-group">
        <h2>{t('API server')}</h2>
        {hermes.apiUp ? (
          <p>{t('Running. Puente chats with Hermes through it, in a single conversation that carries on.')}</p>
        ) : hermes.apiEnabled ? (
          <p>{t("It is turned on in Hermes's configuration but does not respond. It runs inside the gateway: if the gateway is stopped, start it; if you just turned it on, restart it.")}</p>
        ) : (
          <>
            <p>{t("It is not turned on. Without it, Puente sends each message on its own and Hermes does not remember the earlier ones. To turn it on, add these two lines to Hermes's .env file and restart the gateway:")}</p>
            <pre className="code">{`API_SERVER_ENABLED=true\nAPI_SERVER_KEY=${t('a-long-key-you-make-up')}`}</pre>
            <p>{t('Puente reads that key from the same file; there is no need to copy it here.')}</p>
          </>
        )}
        {hermes.apiEnabled && !hermes.apiKey && <p className="neg">{t("API_SERVER_KEY is missing from Hermes's .env; without a key its API server does not start.")}</p>}
      </section>
      <section className="fleet-group">
        <h2>{t('Let Hermes send work to your agents')}</h2>
        <p>{t('Puente has an MCP server for that: Hermes can launch Claude Code agents, write to them and read what they answer, without being able to approve anything for you.')}</p>
        <button className="btn" onClick={() => openModal({ kind: 'mcp' })}>
          {t('See the token and the configuration')}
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

  if (!grok) return <Waiting text={t('Looking for Grok Bot')} state="searching" />;
  if (!grok.installed) return <p className="machine-note">{t('Grok Bot is not installed on this machine.')}</p>;

  const open = async (message: string) => {
    setBusy(true);
    try {
      await api('/api/external/grok/open', { text: message });
      toast(message ? t('It is typed into Grok Bot. It still has to be sent from there') : t('Grok Bot opened on the machine'));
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
      toast(botId ? t('Bot ID saved') : t('Your main Bot will be used'));
      refreshExternal();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  return (
    <section className="machine">
      <Head title="Grok Bot" line={`${grok.running ? t('The app is open') : t('The app is closed')} · xAI`} face={<Plush type="alien" state={!grok.running ? 'sleeping' : busy ? 'working' : 'default'} />}>
        <div className="ext-actions">
          <button className="btn" disabled={busy} onClick={() => open('')} title={t('Open Grok Bot on the machine')} aria-label={t('Open Grok Bot on the machine')}>
            <ExternalLink {...ICON} />
            <span>{t('Open on the machine')}</span>
          </button>
        </div>
      </Head>
      <div className="page ext-state">
        <section className="fleet-group">
          <h2>{t('Leave it a message')}</h2>
          <p>
            {tx('Grok Bot has no way to receive messages from another program. All it allows is opening its app with the text already typed in the box; it does not send it. To send it you have to press Enter in the app, which you can do from {link}.', {
              link: (
                <button className="ext-link" onClick={openMachine}>
                  {t('Machine → Screen')}
                </button>
              ),
            })}
          </p>
          <form
            className="ext-prompt"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) open(text);
            }}
          >
            <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, GROK_LIMIT))} placeholder={t('Message for Grok Bot')} aria-label={t('Message for Grok Bot')} rows={4} />
            <div className="ext-prompt-foot">
              <span className="mono">
                {text.length} / {GROK_LIMIT}
              </span>
              <button type="submit" className="btn btn-primary" disabled={!text.trim() || busy}>
                {t('Leave it typed in Grok Bot')}
              </button>
            </div>
          </form>
          <p className="ext-fine">{t("If Grok Bot's box already has text, the app does not replace it.")}</p>
        </section>

        <section className="fleet-group">
          <h2>{t('Which Bot')}</h2>
          <p>{t("Without an ID your main Bot is used. For another one, in Grok Bot click the Bot's name, choose Share and then Copy link: the ID is the end of that link.")}</p>
          <form
            className="ext-id"
            onSubmit={(e) => {
              e.preventDefault();
              saveId();
            }}
          >
            <input className="filter mono" value={botId} onChange={(e) => setBotId(e.target.value.trim())} placeholder={t('Bot ID (optional)')} aria-label={t('Bot ID')} spellCheck={false} autoCapitalize="none" autoCorrect="off" />
            <button className="btn" type="submit" disabled={botId === grok.botId}>
              {t('Save')}
            </button>
          </form>
        </section>
      </div>
    </section>
  );
}
