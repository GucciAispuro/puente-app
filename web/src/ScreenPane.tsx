// The machine's screen, with mouse and keyboard. noVNC draws it; the picture
// comes from the VNC server of the machine through Puente's own connection.
import { useEffect, useRef, useState } from 'react';
import RFB from '@novnc/novnc';
import { Keyboard, Maximize2, Minimize2, MonitorOff, MonitorUp, RefreshCw } from 'lucide-react';
import { api, useStore } from './store';
import { ImageGeneration } from 'img-fx';
import { Waiting } from './ui';

type Info = { available: boolean; port: number; platform: string; saved: boolean };
type Phase = 'idle' | 'connecting' | 'on';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

/** Keys worth a button: a phone has none of them, and Ctrl Alt Supr never reaches a web page. */
const KEYS: { label: string; title: string; keysym: number; code: string }[] = [
  { label: 'Esc', title: 'Escape', keysym: 0xff1b, code: 'Escape' },
  { label: 'Tab', title: 'Tabulador', keysym: 0xff09, code: 'Tab' },
  { label: 'Win', title: 'Tecla de Windows o Comando', keysym: 0xffeb, code: 'MetaLeft' },
  { label: '⌫', title: 'Borrar', keysym: 0xff08, code: 'Backspace' },
  { label: '↵', title: 'Enter', keysym: 0xff0d, code: 'Enter' },
];

/** The X11 key number for a typed character. */
const keysymOf = (ch: string) => {
  const cp = ch.codePointAt(0)!;
  if (ch === '\n') return 0xff0d;
  return cp < 0x100 ? cp : 0x01000000 | cp;
};

function howToEnable(info: Info) {
  if (info.platform === 'win32') return `Esta PC no tiene un servidor VNC escuchando en el puerto ${info.port}. Instala UltraVNC como servicio de Windows, limitado a conexiones de la propia máquina; el script de preparación de Puente lo deja listo.`;
  if (info.platform === 'darwin') return 'Activa «Compartir pantalla» en Ajustes del Sistema → General → Compartir. Al conectar, la Mac te pedirá tu usuario y tu contraseña.';
  return `Hace falta un servidor VNC que comparta la sesión actual en el puerto ${info.port}, por ejemplo x11vnc o wayvnc.`;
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

  // The saved password is asked for only now, and lives no longer than this connection attempt.
  const start = async () => {
    const password = info?.saved ? await api<{ password: string | null }>('/api/screen/credentials', {}).then((r) => r.password, () => null) : null;
    connect(password);
  };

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
      setProblem(usedSaved.current ? 'La contraseña guardada ya no sirve. Vuelve a conectar y escríbela de nuevo.' : `El servidor de pantalla rechazó la conexión${e.detail?.reason ? `: ${e.detail.reason}` : ''}`);
      if (usedSaved.current) api('/api/screen/password', { password: '' }).then(check, () => {});
    });
    r.addEventListener('disconnect', (e: any) => {
      rfb.current = null;
      setPhase('idle');
      setAsking(null);
      if (!e.detail.clean) setProblem((p) => p || 'Se perdió la conexión con la pantalla');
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

  if (!info) return <Waiting text="Buscando la pantalla de esta máquina" state="searching" />;

  return (
    <div className="screen">
      {phase === 'on' && (
        <div className="screen-bar" role="toolbar" aria-label="Pantalla remota">
          <button className="btn btn-sm" onClick={() => rfb.current?.disconnect()}>
            <MonitorOff {...ICON} />
            <span>Desconectar</span>
          </button>
          <button className="btn btn-sm" title="Abre la pantalla de seguridad o de inicio de sesión de Windows" onClick={() => rfb.current?.sendCtrlAltDel()}>
            Ctrl Alt Supr
          </button>
          <button className="btn btn-sm" aria-pressed={!fit} title={fit ? 'Verla a su tamaño real y moverla arrastrando' : 'Ajustarla a la ventana'} onClick={() => setFit((f) => !f)}>
            {fit ? <Maximize2 {...ICON} /> : <Minimize2 {...ICON} />}
            <span>{fit ? 'Tamaño real' : 'Ajustar'}</span>
          </button>
          <button className="btn btn-sm screen-touch" onClick={() => typing.current?.focus()}>
            <Keyboard {...ICON} />
            <span>Teclado</span>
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
        aria-label="Teclado para la pantalla remota"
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
                <div className="screen-coming-card" role="status" aria-label="Conectando con la pantalla" />
              </ImageGeneration>
              <p>Conectando con la pantalla</p>
            </>
          ) : info.available ? (
            <>
              <p>Ves la pantalla de esta máquina tal como está, con la misma sesión abierta, y la manejas con tu mouse y tu teclado. Desconectarte no la bloquea.</p>
              <button className="btn btn-primary" onClick={start}>
                <MonitorUp {...ICON} />
                <span>Ver la pantalla</span>
              </button>
            </>
          ) : (
            <>
              <p>{howToEnable(info)}</p>
              <button className="btn" onClick={check}>
                <RefreshCw {...ICON} />
                <span>Volver a revisar</span>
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
          <p>{asking.includes('username') ? 'La máquina pide una cuenta para mostrar su pantalla.' : 'La pantalla de esta máquina tiene contraseña.'}</p>
          {asking.includes('username') && (
            <label className="field">
              Usuario
              <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus />
            </label>
          )}
          {asking.includes('password') && (
            <label className="field">
              Contraseña
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoFocus={!asking.includes('username')} />
            </label>
          )}
          {asking.length === 1 && asking[0] === 'password' && (
            <label className="switch-row">
              <span>
                <span>Recordar en esta máquina</span>
                <span className="menu-hint">Para no escribirla en cada dispositivo</span>
              </span>
              <input type="checkbox" role="switch" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} />
            </label>
          )}
          <div className="screen-login-actions">
            <button type="button" className="btn" onClick={() => rfb.current?.disconnect()}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary">
              Entrar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
