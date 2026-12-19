// The machine's screen, with mouse and keyboard. noVNC draws it; the picture
// comes from the VNC server of the machine through Puente's own connection.
import { useEffect, useRef, useState } from 'react';
import RFB from '@novnc/novnc';
import { Keyboard, Maximize2, Minimize2, MonitorOff, MonitorUp, RefreshCw } from 'lucide-react';
import { api, useStore } from './store';
import { ImageGeneration } from 'img-fx';
import { Waiting } from './ui';
import { t, tc } from './i18n';

/** `saved` says a password is kept on the server; the password itself is only asked for at the moment of connecting. */
type Info = { available: boolean; port: number; platform: string; saved: boolean };
type Phase = 'idle' | 'connecting' | 'on';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

/** Keys worth a button: a phone has none of them, and Ctrl Alt Delete never reaches a web page. */
const KEYS: { label: string; title: string; keysym: number; code: string }[] = [
  { label: 'Esc', title: 'Escape', keysym: 0xff1b, code: 'Escape' },
  { label: 'Tab', title: tc('key', 'Tab'), keysym: 0xff09, code: 'Tab' },
  { label: 'Win', title: t('Windows or Command key'), keysym: 0xffeb, code: 'MetaLeft' },
  { label: '⌫', title: t('Backspace'), keysym: 0xff08, code: 'Backspace' },
  { label: '↵', title: 'Enter', keysym: 0xff0d, code: 'Enter' },
];

/** The X11 key number for a typed character. */
const keysymOf = (ch: string) => {
  const cp = ch.codePointAt(0)!;
  if (ch === '\n') return 0xff0d;
  return cp < 0x100 ? cp : 0x01000000 | cp;
};

function howToEnable(info: Info) {
  if (info.platform === 'win32') return t("This PC has no VNC server listening on port {port}. Install UltraVNC as a Windows service, limited to connections from the machine itself; Puente's setup script leaves it ready.", { port: info.port });
  if (info.platform === 'darwin') return t('Turn on "Screen Sharing" in System Settings → General → Sharing. When you connect, the Mac will ask for your user name and password.');
  return t('A VNC server that shares the current session on port {port} is needed, for example x11vnc or wayvnc.', { port: info.port });
}

export default function ScreenPane() {
  const theme = useStore((s) => s.theme);
  const [info, setInfo] = useState<Info | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [problem, setProblem] = useState('');
  const [asking, setAsking] = useState<string[] | null>(null);
  const [form, setForm] = useState({ username: '', password: '', remember: true });
  // Fitted to the window, or at its real size and moved by dragging: a whole desktop is too small to read on a phone.
  const [fit, setFit] = useState(true);
  const view = useRef<HTMLDivElement>(null);
  const rfb = useRef<any>(null);
  const typing = useRef<HTMLTextAreaElement>(null);
  // A stored password that the server refuses must not be offered again.
  const usedSaved = useRef(false);

  const check = () => api<Info>('/api/screen').then(setInfo, () => setInfo({ available: false, port: 5900, platform: '', saved: false }));

  useEffect(() => {
    check();
    return () => rfb.current?.disconnect();
  }, []);

  const connect = (password?: string | null) => {
    setProblem('');
    setAsking(null);
    setPhase('connecting');
    usedSaved.current = !!password;
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const r = new RFB(view.current!, `${scheme}://${location.host}/vnc`, password ? { credentials: { password } } : {});
    rfb.current = r;
    r.scaleViewport = true;
    r.resizeSession = false;
    r.focusOnClick = true;
    r.addEventListener('connect', () => setPhase('on'));
    r.addEventListener('credentialsrequired', (e: any) => {
      // The saved password was already sent and the server asks again: it is wrong.
      setAsking(e.detail.types);
    });
    r.addEventListener('securityfailure', (e: any) => {
      setProblem(
        usedSaved.current
          ? t('The saved password no longer works. Connect again and type it once more.')
          : e.detail?.reason
            ? t('The screen server refused the connection: {reason}', { reason: e.detail.reason })
            : t('The screen server refused the connection'),
      );
      if (usedSaved.current) api('/api/screen/password', { password: '' }).then(check, () => {});
    });
    r.addEventListener('disconnect', (e: any) => {
      rfb.current = null;
      setPhase('idle');
      setAsking(null);
      if (!e.detail.clean) setProblem((p) => p || t('The connection to the screen was lost'));
      check();
    });
  };

  const sendCredentials = () => {
    const wanted = asking ?? [];
    const creds: Record<string, string> = {};
    if (wanted.includes('username')) creds.username = form.username;
    if (wanted.includes('password')) creds.password = form.password;
    // Only a VNC password of its own is kept; an account's name and password never are.
    if (form.remember && wanted.length === 1 && wanted[0] === 'password') api('/api/screen/password', { password: form.password }).catch(() => {});
    usedSaved.current = false;
    rfb.current?.sendCredentials(creds);
    setAsking(null);
    setForm((f) => ({ ...f, password: '' }));
  };

  const press = (keysym: number, code: string) => rfb.current?.sendKey(keysym, code);

  useEffect(() => {
    const r = rfb.current;
    if (!r) return;
    r.scaleViewport = fit;
    r.clipViewport = !fit;
    r.dragViewport = !fit;
  }, [fit, phase]);

  if (!info) return <Waiting text={t("Looking for this machine's screen")} state="searching" />;

  return (
    <div className="screen">
      {phase === 'on' && (
        <div className="screen-bar" role="toolbar" aria-label={t('Remote screen')}>
          <button className="btn btn-sm" onClick={() => rfb.current?.disconnect()}>
            <MonitorOff {...ICON} />
            <span>{t('Disconnect')}</span>
          </button>
          <button className="btn btn-sm" title={t('Opens the Windows security or sign-in screen')} onClick={() => rfb.current?.sendCtrlAltDel()}>
            {t('Ctrl Alt Delete')}
          </button>
          <button className="btn btn-sm" aria-pressed={!fit} title={fit ? t('See it at its actual size and move it by dragging') : t('Fit it to the window')} onClick={() => setFit((f) => !f)}>
            {fit ? <Maximize2 {...ICON} /> : <Minimize2 {...ICON} />}
            <span>{fit ? t('Actual size') : t('Fit')}</span>
          </button>
          <button className="btn btn-sm screen-touch" onClick={() => typing.current?.focus()}>
            <Keyboard {...ICON} />
            <span>{t('Keyboard')}</span>
          </button>
          {KEYS.map((k) => (
            <button key={k.label} className="btn btn-sm mono screen-touch" title={k.title} onPointerDown={(e) => e.preventDefault()} onClick={() => press(k.keysym, k.code)}>
              {k.label}
            </button>
          ))}
        </div>
      )}

      <div className={`screen-view ${phase === 'on' ? 'on' : ''}`} ref={view} />

      {/* What the phone's keyboard types goes to the remote machine one key at a time. */}
      <textarea
        ref={typing}
        className="screen-typing"
        aria-label={t('Keyboard for the remote screen')}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value=""
        onChange={(e) => {
          for (const ch of e.target.value) rfb.current?.sendKey(keysymOf(ch), null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Backspace') press(0xff08, 'Backspace');
          else if (e.key === 'Enter') {
            e.preventDefault();
            press(0xff0d, 'Enter');
          }
        }}
      />

      {phase !== 'on' && !asking && (
        <div className="machine-note screen-note">
          {problem && <p className="neg">{problem}</p>}
          {phase === 'connecting' ? (
            <>
              <ImageGeneration className="screen-coming" preset="sweep-gradient" theme={theme}>
                <div className="screen-coming-card" role="status" aria-label={t('Connecting to the screen')} />
              </ImageGeneration>
              <p>{t('Connecting to the screen')}</p>
            </>
          ) : info.available ? (
            <>
              <p>{t("You see this machine's screen just as it is, with the same session open, and you control it with your mouse and keyboard. Disconnecting does not lock it.")}</p>
              <button className="btn btn-primary" onClick={() => (info.saved ? api<{ password: string | null }>('/api/screen/credentials', {}).then((r) => connect(r.password), () => connect()) : connect())}>
                <MonitorUp {...ICON} />
                <span>{t('View the screen')}</span>
              </button>
            </>
          ) : (
            <>
              <p>{howToEnable(info)}</p>
              <button className="btn" onClick={check}>
                <RefreshCw {...ICON} />
                <span>{tc('screen', 'Check again')}</span>
              </button>
            </>
          )}
        </div>
      )}

      {asking && (
        <form
          className="machine-note screen-note screen-login"
          onSubmit={(e) => {
            e.preventDefault();
            sendCredentials();
          }}
        >
          <p>{asking.includes('username') ? t('The machine asks for an account to show its screen.') : t("This machine's screen has a password.")}</p>
          {asking.includes('username') && (
            <label className="field">
              {t('Username')}
              <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus />
            </label>
          )}
          {asking.includes('password') && (
            <label className="field">
              {t('Password')}
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoFocus={!asking.includes('username')} />
            </label>
          )}
          {asking.length === 1 && asking[0] === 'password' && (
            <label className="switch-row">
              <span>
                <span>{t('Remember on this machine')}</span>
                <span className="menu-hint">{t('So you do not have to type it on every device')}</span>
              </span>
              <input type="checkbox" role="switch" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} />
            </label>
          )}
          <div className="screen-login-actions">
            <button type="button" className="btn" onClick={() => rfb.current?.disconnect()}>
              {t('Cancel')}
            </button>
            <button type="submit" className="btn btn-primary">
              {t('Log in')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
