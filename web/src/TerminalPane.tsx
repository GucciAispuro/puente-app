// Terminals of the host machine, drawn with xterm.js. The terminals themselves
// live on the server: this only attaches to them, so closing the page or
// losing the connection does not end what is running.
import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { Plus, X } from 'lucide-react';
import { Waiting, askConfirm } from './ui';
import { onTerm, say, useStore } from './store';
import { t, tc } from './i18n';

type Info = { id: string; title: string; createdAt: number };
type Support = { available: boolean; error: string; shell: string; max: number };

/** Keys a phone keyboard does not have. */
const KEYS: { label: string; send: string; title: string }[] = [
  { label: 'Esc', send: '\x1b', title: 'Escape' },
  { label: 'Tab', send: '\t', title: tc('key', 'Tab') },
  { label: 'Ctrl C', send: '\x03', title: t('Interrupt') },
  { label: 'Ctrl D', send: '\x04', title: t('End of input') },
  { label: '↑', send: '\x1b[A', title: tc('key', 'Up') },
  { label: '↓', send: '\x1b[B', title: tc('key', 'Down') },
  { label: '←', send: '\x1b[D', title: tc('key', 'Left') },
  { label: '→', send: '\x1b[C', title: tc('key', 'Right') },
];

export default function TerminalPane() {
  const connected = useStore((s) => s.connected);
  const [support, setSupport] = useState<Support | null>(null);
  const [terms, setTerms] = useState<Info[]>([]);
  const [active, setActive] = useState<string | null>(() => localStorage.getItem('puente-terminal'));

  useEffect(
    () =>
      onTerm((m) => {
        if (m.t === 'term.list') {
          setSupport({ available: m.available, error: m.error, shell: m.shell, max: m.max });
          setTerms(m.terminals);
          setActive((cur) => (m.terminals.some((x: Info) => x.id === cur) ? cur : (m.terminals.at(-1)?.id ?? null)));
        } else if (m.t === 'term.opened') {
          setActive(m.terminal.id);
        }
      }),
    [],
  );

  useEffect(() => {
    if (connected) say('term.list');
  }, [connected]);

  useEffect(() => {
    if (active) localStorage.setItem('puente-terminal', active);
  }, [active]);

  const open = () => say('term.open', { cols: 100, rows: 30 });
  const close = async (id: string) => {
    if (await askConfirm({ title: t('Close this terminal?'), body: t('Whatever is running in it is ended.'), confirm: t('Close'), danger: true })) say('term.kill', { id });
  };

  if (!support) return <Waiting text={t('Asking about the terminal')} state="connecting" />;
  if (!support.available) {
    return (
      <div className="machine-note">
        <p>{t('The terminal is not available on this machine.')}</p>
        <p className="mono">{support.error}</p>
      </div>
    );
  }

  return (
    <div className="terminal">
      <div className="terminal-bar">
        {terms.map((item, i) => (
          <span key={item.id} className={`term-tab ${item.id === active ? 'on' : ''}`}>
            <button onClick={() => setActive(item.id)}>
              {item.title} {i + 1}
            </button>
            <button className="term-close" aria-label={t('Close {title} {n}', { title: item.title, n: i + 1 })} title={t('Close terminal')} onClick={() => close(item.id)}>
              <X size={12} strokeWidth={1.5} />
            </button>
          </span>
        ))}
        <button className="btn btn-sm" onClick={open} disabled={terms.length >= support.max}>
          <Plus size={16} strokeWidth={1.5} />
          <span>{t('New terminal')}</span>
        </button>
      </div>
      {active && terms.some((x) => x.id === active) ? (
        <Screen key={`${active}-${connected}`} id={active} />
      ) : (
        <div className="machine-note">
          <p>{t('Open a {shell} terminal on this machine. It keeps running even if you close Puente on this device.', { shell: support.shell })}</p>
          <button className="btn btn-primary" onClick={open}>
            <Plus size={16} strokeWidth={1.5} />
            <span>{t('New terminal')}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function Screen({ id }: { id: string }) {
  const host = useRef<HTMLDivElement>(null);
  const theme = useStore((s) => s.theme);
  const term = useRef<Terminal | null>(null);

  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const xterm = new Terminal({
      fontFamily: "'Geist Mono Variable', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.25,
      cursorBlink: true,
      scrollback: 5000,
      theme: { background: color('--bg'), foreground: color('--text'), cursor: color('--text'), cursorAccent: color('--bg'), selectionBackground: color('--line-2') },
    });
    term.current = xterm;
    const fit = new FitAddon();
    xterm.loadAddon(fit);
    xterm.open(host.current!);
    const resize = () => {
      try {
        fit.fit();
      } catch {
        // not laid out yet
      }
      say('term.resize', { id, cols: xterm.cols, rows: xterm.rows });
    };
    const off = onTerm((m) => {
      if (m.id !== id) return;
      if (m.t === 'term.replay') {
        xterm.reset();
        xterm.write(m.data);
      } else if (m.t === 'term.out') xterm.write(m.data);
      else if (m.t === 'term.exit') xterm.write(`\r\n\x1b[2m${t('The terminal closed')}\x1b[0m\r\n`);
    });
    say('term.attach', { id });
    resize();
    const typed = xterm.onData((data) => say('term.in', { id, data }));
    const watch = new ResizeObserver(resize);
    watch.observe(host.current!);
    xterm.focus();
    return () => {
      off();
      typed.dispose();
      watch.disconnect();
      say('term.detach', { id });
      xterm.dispose();
      term.current = null;
    };
    // The theme is part of the key so the colors follow it.
  }, [id, theme]);

  return (
    <>
      <div className="terminal-screen" ref={host} />
      <div className="terminal-keys" role="toolbar" aria-label={t("Keys the phone's keyboard does not have")}>
        {KEYS.map((k) => (
          <button
            key={k.label}
            className="btn btn-sm mono"
            title={k.title}
            // Keep the keyboard open: the tap must not take focus away from the terminal.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              say('term.in', { id, data: k.send });
              term.current?.focus();
            }}
          >
            {k.label}
          </button>
        ))}
      </div>
    </>
  );
}
