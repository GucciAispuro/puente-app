import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Asterisk, Check, Copy, FolderPlus, RefreshCw, Sparkles, Terminal } from 'lucide-react';
import { api, isLocal, toast } from './store';
import { Dialog } from './ui';
import './subscriptions.css';

type Provider = 'codex' | 'antigravity';
type Auth = 'signedIn' | 'signedOut' | 'other' | 'unknown';
type CliStatus = { available: boolean; canLaunch: boolean; auth: Auth };
type Status = Record<Provider, CliStatus> & { claudeInstalled: boolean; claudeApiConfigured: boolean };
type Desktop = { loginSubscription?: (provider: Provider) => Promise<{ error?: string }> };

const providers = [
  { id: 'codex', name: 'Codex', account: 'Cuenta de ChatGPT', icon: Terminal, command: 'codex login', install: 'https://learn.chatgpt.com/docs/codex/cli' },
  { id: 'antigravity', name: 'Antigravity', account: 'Cuenta de Google', icon: Sparkles, command: 'agy login', install: 'https://antigravity.google/docs/getting-started/?tab=cli' },
] as const;

function statusLabel(status: CliStatus | undefined) {
  if (!status) return 'Estado sin comprobar';
  if (!status.available) return 'Falta instalar';
  if (status.auth === 'signedIn') return 'Sesión detectada';
  if (status.auth === 'other') return 'Otra forma de autenticación';
  if (status.auth === 'signedOut') return 'Falta iniciar sesión';
  return 'Sesión sin confirmar';
}

async function copyCommand(command: string) {
  try {
    await navigator.clipboard.writeText(command);
    toast('Comando copiado');
  } catch {
    toast('Selecciona el comando y cópialo manualmente');
  }
}

export function Subscriptions({ onClose, onAddProject }: { onClose: () => void; onAddProject?: () => void }) {
  const desktop = (window as Window & { puenteDesktop?: Desktop }).puenteDesktop;
  const [status, setStatus] = useState<Status>();
  const [checking, setChecking] = useState(false);
  const [pending, setPending] = useState<Provider>();
  const [error, setError] = useState('');
  const request = useRef(0);
  const firstControl = useRef<HTMLButtonElement>(null);

  const refresh = useCallback(async () => {
    const current = ++request.current;
    setChecking(true);
    try {
      const next = await api<Status>('/api/subscriptions');
      if (!next.codex || !next.antigravity) throw new Error();
      if (request.current === current) {
        setStatus(next);
        setError('');
      }
    } catch {
      if (request.current === current) setError('No se pudo comprobar el estado de las cuentas. Vuelve a intentarlo.');
    } finally {
      if (request.current === current) setChecking(false);
    }
  }, []);

  useEffect(() => {
    const previous = document.activeElement;
    firstControl.current?.focus();
    void refresh();
    const onReturn = () => void refresh();
    window.addEventListener('focus', onReturn);
    return () => {
      request.current++;
      window.removeEventListener('focus', onReturn);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [refresh]);

  const login = async (provider: Provider) => {
    if (!desktop?.loginSubscription || pending) return;
    firstControl.current?.focus();
    setPending(provider);
    setError('');
    let problem = '';
    try {
      const result = await desktop.loginSubscription(provider);
      problem = result.error || '';
    } catch {
      problem = 'No se pudo iniciar sesión desde la app. Usa el comando en una terminal.';
    } finally {
      await refresh();
      if (problem) setError(problem);
      setPending(undefined);
    }
  };

  return (
    <Dialog title="Cuentas de agentes" onClose={onClose} width={570}>
      <div className="dialog-body subscriptions">
        <p className="dialog-text">
          {isLocal() ? 'Usa las cuentas de esta máquina. El proveedor se encarga del inicio de sesión.' : 'Las cuentas deben estar configuradas en la máquina donde corre Puente.'}
        </p>
        <ul className="subscriptions-list" aria-busy={checking}>
          {providers.map(({ id, name, account, icon: Icon, command, install }) => {
            const info = status?.[id];
            const signedIn = info?.auth === 'signedIn';
            return (
              <li className="subscription" key={id}>
                <Icon size={19} strokeWidth={1.5} className="subscription-icon" aria-hidden="true" />
                <div className="subscription-details">
                  <h3>{name}</h3>
                  <p>{account}</p>
                  <p role="status" className={signedIn ? 'subscription-ok' : undefined}>
                    {signedIn && <Check size={13} aria-hidden="true" />}
                    {pending === id ? 'Completa el acceso en tu navegador' : statusLabel(info)}
                  </p>
                </div>
                {info && !info.available ? (
                  <a className="btn" href={install} target="_blank" rel="noreferrer" aria-label={`Instalar ${name}`}>
                    Instalar <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                ) : !signedIn && desktop?.loginSubscription && info?.canLaunch ? (
                  <button className="btn" disabled={!!pending} onClick={() => void login(id)} aria-label={`Iniciar sesión en ${name}`}>
                    {pending === id ? 'Conectando…' : 'Iniciar sesión'}
                  </button>
                ) : null}
                {(info?.available || !info) && !signedIn && (
                  <div className="subscription-command">
                    <code>{command}</code>
                    <button className="icon-btn" onClick={() => void copyCommand(command)} title="Copiar comando para la terminal" aria-label={`Copiar comando de ${name}`}>
                      <Copy size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
          <li className="subscription">
            <Asterisk size={19} strokeWidth={1.5} className="subscription-icon" aria-hidden="true" />
            <div className="subscription-details">
              <h3>Claude Agent</h3>
              <p>Anthropic API · facturación por uso</p>
              {status && !status.claudeInstalled && <p role="status">Claude Code no está instalado en esta máquina</p>}
              {status?.claudeApiConfigured && <p className="subscription-ok"><Check size={13} aria-hidden="true" /> Clave detectada en el entorno</p>}
            </div>
            <a className="btn" href="https://code.claude.com/docs/en/agent-sdk/overview#get-started" target="_blank" rel="noreferrer" aria-label="Configurar la API de Claude">
              Configurar <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </li>
        </ul>
        {error && <p className="dialog-text neg" role="alert">{error}</p>}
        <footer className="dialog-foot subscriptions-foot">
          <button ref={firstControl} className="btn" aria-disabled={checking} onClick={() => !checking && void refresh()}>
            <RefreshCw size={14} aria-hidden="true" /> {checking ? 'Comprobando…' : 'Volver a comprobar'}
          </button>
          {onAddProject && <button className="btn btn-primary" onClick={onAddProject}><FolderPlus size={15} aria-hidden="true" /> Agregar proyecto</button>}
        </footer>
      </div>
    </Dialog>
  );
}
