// Small shared parts: menus, the context meter, dialogs, toasts.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';
import { ThinkingOrb } from 'thinking-orbs';
import { fmtDuration, fmtTokens } from './format';
import { useStore, set, get, type Agent } from './store';
import { t } from './i18n';

// The server writes the activity line in its own language, which can differ from this page's.
const COMPACTING = /^(?:Compacting|Compactando)/;
const INTERRUPTING = /^(?:Interrupting|Interrumpiendo)/;

// ---- menu --------------------------------------------------------------------

export type MenuItem =
  | { label: string; hint?: string; icon?: ReactNode; selected?: boolean; danger?: boolean; disabled?: boolean; /** For a list where several can be ticked: choosing does not close it. */ keepOpen?: boolean; onSelect: () => void }
  | 'divider'
  | { heading: string };

type MenuProps = {
  items: MenuItem[];
  trigger: (props: { onClick: (e: React.MouseEvent) => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode;
  align?: 'start' | 'end';
  side?: 'top' | 'bottom';
  width?: number;
};

export function Menu({ items, trigger, align = 'start', side = 'bottom', width = 240 }: MenuProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; flip: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchor.current || !panel.current) return;
    const a = (anchor.current.firstElementChild ?? anchor.current).getBoundingClientRect();
    const h = panel.current.offsetHeight;
    const w = Math.min(width, window.innerWidth - 16);
    let left = align === 'end' ? a.right - w : a.left;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    let above = side === 'top';
    if (above && a.top - h - 8 < 8) above = false;
    if (!above && a.bottom + h + 8 > window.innerHeight - 8 && a.top - h - 8 >= 8) above = true;
    setPos({ left, top: above ? a.top - h - 6 : a.bottom + 6, flip: above });
  }, [open, align, side, width, items.length]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof MouseEvent && (panel.current?.contains(e.target as Node) || anchor.current?.contains(e.target as Node))) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <span ref={anchor} className="menu-anchor">
        {trigger({
          onClick: (e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          },
          'aria-expanded': open,
          'aria-haspopup': 'menu',
        })}
      </span>
      {open &&
        createPortal(
          <div
            ref={panel}
            className={`menu ${pos ? 'menu-in' : ''} ${pos?.flip ? 'menu-up' : ''}`}
            role="menu"
            style={{ width: Math.min(width, window.innerWidth - 16), left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
          >
            {items.map((item, i) =>
              item === 'divider' ? (
                <div key={i} className="menu-divider" />
              ) : 'heading' in item ? (
                <div key={i} className="menu-heading">
                  {item.heading}
                </div>
              ) : (
                <button
                  key={i}
                  role="menuitem"
                  className={`menu-item ${item.danger ? 'danger' : ''}`}
                  disabled={item.disabled}
                  onClick={() => {
                    if (!item.keepOpen) setOpen(false);
                    item.onSelect();
                  }}
                >
                  {item.icon !== undefined && <span className="menu-icon">{item.icon}</span>}
                  <span className="menu-text">
                    <span>{item.label}</span>
                    {item.hint && <span className="menu-hint">{item.hint}</span>}
                  </span>
                  {item.selected && <Check size={16} strokeWidth={1.5} className="menu-check" />}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

/** A quiet button that opens a list of choices, used for model, effort and mode. */
export function Picker({ label, value, items, side = 'top', width, tone }: { label: string; value: string; items: MenuItem[]; side?: 'top' | 'bottom'; width?: number; tone?: 'danger' }) {
  return (
    <Menu
      items={items}
      side={side}
      width={width}
      trigger={(p) => (
        <button {...p} className={`picker ${tone === 'danger' ? 'picker-danger' : ''}`} title={label}>
          <span className="picker-label">{label}</span>
          <span className="picker-value">{value}</span>
          <ChevronDown size={14} strokeWidth={1.5} />
        </button>
      )}
    />
  );
}

// ---- context meter -----------------------------------------------------------
// The console's signature: the context window drawn as an instrument scale.

export function ContextMeter({ context, ticks = 24, compacting = false }: { context: Agent['context']; ticks?: number; compacting?: boolean }) {
  const pct = context ? Math.min(100, (context.used / context.max) * 100) : 0;
  const filled = context && context.used > 0 ? Math.max(1, Math.round((pct / 100) * ticks)) : 0;
  const level = pct >= 90 ? 'high' : pct >= 75 ? 'warn' : 'ok';
  return (
    <span className={`meter meter-${level} ${compacting ? 'meter-compacting' : ''}`} role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={t('Context window')}>
      {Array.from({ length: ticks }, (_, i) => (
        <i key={i} className={i < filled ? 'on' : ''} />
      ))}
    </span>
  );
}

export function ContextReadout({ agent }: { agent: Agent }) {
  const c = agent.context;
  const compacting = agent.running && COMPACTING.test(agent.activity);
  const items: MenuItem[] = c?.parts?.length
    ? [{ heading: t('What takes up the context') }, ...c.parts.map((p) => ({ label: p.name, hint: `${fmtTokens(p.tokens)} tokens`, onSelect: () => {} }))]
    : [{ heading: t('Measured when the first turn ends') }];
  return (
    <Menu
      items={items}
      align="end"
      width={280}
      trigger={(p) => (
        <button {...p} className="readout" title={t('Context window')}>
          <ContextMeter context={c} compacting={compacting} />
          <span className="readout-text">{c ? `${fmtTokens(c.used)} / ${fmtTokens(c.max)}` : t('Not measured')}</span>
        </button>
      )}
    />
  );
}

// ---- thinking orbs ------------------------------------------------------------
// The animated orb shown wherever something is thinking, working or loading.
// It comes in two designs: 20 px to sit in a line of text, 64 px on its own.

export type OrbState = 'working' | 'searching' | 'solving' | 'listening' | 'connecting' | 'weaving' | 'composing' | 'breathing' | 'shaping';

export function Orb({ state = 'breathing', size = 20, label, color }: { state?: OrbState; size?: 20 | 64; label?: string; /** Tint, for the orb of one agent: its avatar's color. */ color?: string }) {
  return <ThinkingOrb className="orb" state={state} size={size} color={color} aria-label={label} />;
}

/** Which orb fits what an agent is doing right now. */
export function orbFor(agent: Pick<Agent, 'status' | 'activity'>): OrbState {
  const doing = agent.activity || '';
  if (COMPACTING.test(doing)) return 'weaving';
  if (INTERRUPTING.test(doing)) return 'shaping';
  if (agent.status === 'thinking') return 'breathing';
  if (/^(Grep|Glob|Read|ToolSearch|WebSearch|WebFetch)\b/.test(doing)) return 'searching';
  if (/^(Edit|Write|MultiEdit|NotebookEdit)\b/.test(doing)) return 'composing';
  if (/^(Agent|Task|mcp__)/.test(doing)) return 'connecting';
  return 'working';
}

/** A whole area that is not ready yet: a large orb and a line saying what is being waited for. */
export function Waiting({ text, state = 'breathing' }: { text: string; state?: OrbState }) {
  return (
    <div className="machine-note waiting" role="status">
      <Orb state={state} size={64} label={text} />
      <p>{text}</p>
    </div>
  );
}

// ---- elapsed -----------------------------------------------------------------

export function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="mono">{fmtDuration(Date.now() - since)}</span>;
}

// ---- dialogs -----------------------------------------------------------------

export function Dialog({ title, onClose, children, width = 440, bare = false }: { title: string; onClose: () => void; children: ReactNode; width?: number; bare?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className={`scrim ${bare ? 'scrim-top' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal aria-label={title} style={{ width }}>
        {!bare && (
          <header className="dialog-head">
            <h2>{title}</h2>
            <button className="icon-btn" onClick={onClose} aria-label={t('Close')}>
              <X size={16} strokeWidth={1.5} />
            </button>
          </header>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}

type Ask =
  | { kind: 'prompt'; title: string; label: string; initial?: string; confirm: string; resolve: (v: string | null) => void }
  | { kind: 'confirm'; title: string; body: string; confirm: string; danger?: boolean; resolve: (v: boolean) => void };

let setAsk: (a: Ask | null) => void = () => {};

export const askText = (o: { title: string; label: string; initial?: string; confirm: string }) => new Promise<string | null>((resolve) => setAsk({ kind: 'prompt', ...o, resolve }));
export const askConfirm = (o: { title: string; body: string; confirm: string; danger?: boolean }) => new Promise<boolean>((resolve) => setAsk({ kind: 'confirm', ...o, resolve }));

export function AskHost() {
  const [ask, update] = useState<Ask | null>(null);
  const [value, setValue] = useState('');
  setAsk = (a) => {
    setValue(a?.kind === 'prompt' ? a.initial ?? '' : '');
    update(a);
  };
  if (!ask) return null;
  const close = (ok: boolean) => {
    if (ask.kind === 'prompt') ask.resolve(ok && value.trim() ? value.trim() : null);
    else ask.resolve(ok);
    update(null);
  };
  return (
    <Dialog title={ask.title} onClose={() => close(false)}>
      <form
        className="dialog-body"
        onSubmit={(e) => {
          e.preventDefault();
          close(true);
        }}
      >
        {ask.kind === 'prompt' ? (
          <label className="field">
            <span>{ask.label}</span>
            <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} onFocus={(e) => e.target.select()} />
          </label>
        ) : (
          <p className="dialog-text">{ask.body}</p>
        )}
        <footer className="dialog-foot">
          <button type="button" className="btn" onClick={() => close(false)}>
            {t('Cancel')}
          </button>
          <button type="submit" className={`btn ${ask.kind === 'confirm' && ask.danger ? 'btn-danger' : 'btn-primary'}`} autoFocus={ask.kind === 'confirm'}>
            {ask.confirm}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  if (!toasts.length) return null;
  return (
    <div className="toasts" role="status">
      {toasts.map((toast) => (
        <div key={toast.id} className="toast">
          <span>{toast.text}</span>
          <button className="icon-btn" aria-label={t('Close')} onClick={() => set({ toasts: get().toasts.filter((x) => x.id !== toast.id) })}>
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      ))}
    </div>
  );
}
