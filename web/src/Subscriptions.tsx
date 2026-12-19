import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Asterisk, Bot, Check, Copy, FolderPlus, RefreshCw, Sparkles, Terminal } from 'lucide-react';
import { api, isLocal, toast } from './store';
import { Dialog } from './ui';
import { locale, t, tc } from './i18n';
import './subscriptions.css';

type Provider = 'codex' | 'antigravity';
type Auth = 'signedIn' | 'signedOut' | 'other' | 'unknown';
type CliStatus = { available: boolean; canLaunch: boolean; auth: Auth };
type Login = { state: 'idle' | 'waiting' | 'done' | 'failed'; url?: string; error?: string };
type ClaudeStatus = { available: boolean; auth: 'signedIn' | 'signedOut' | 'expired' | 'unknown'; expiresAt: number | null; login?: Login };
type Status = Record<Provider, CliStatus> & { claude?: ClaudeStatus; claudeInstalled: boolean; claudeApiConfigured: boolean };
type Desktop = { loginSubscription?: (provider: Provider) => Promise<{ error?: string }> };

const providers = [
  { id: 'codex', name: 'Codex', account: t('ChatGPT account'), icon: Terminal, command: 'codex login', install: 'https://learn.chatgpt.com/docs/codex/cli' },
  { id: 'antigravity', name: 'Antigravity', account: t('Google account'), icon: Sparkles, command: 'agy login', install: 'https://antigravity.google/docs/getting-started/?tab=cli' },
] as const;

function statusLabel(status: CliStatus | undefined) {
  if (!status) return t('Status not checked');
  if (!status.available) return t('Not installed');
  if (status.auth === 'signedIn') return t('Sign-in detected');
  if (status.auth === 'other') return t('Another form of authentication');
  if (status.auth === 'signedOut') return t('Not signed in');
  return t('Sign-in not confirmed');
}

async function copyCommand(command: string) {
  try {
    await navigator.clipboard.writeText(command);
    toast(t('Command copied'));
  } catch {
    toast(t('Select the command and copy it manually'));
  }
}

function claudeLabel(info: ClaudeStatus | undefined) {
  if (!info) return t('Status not checked');
  if (!info.available) return t('Not installed');
  if (info.auth === 'expired') return t('The sign-in ended. Sign in again.');
  if (info.auth === 'signedOut') return t('Not signed in');
  if (info.auth === 'unknown') return t('Sign-in not confirmed');
  if (!info.expiresAt) return t('Sign-in detected');
  return t('Sign-in detected · ends {date}', { date: new Date(info.expiresAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) });
}

/**
 * Claude Code's account, with the sign-in done from here: one button runs
 * `claude auth login` on the machine where Puente runs, and the page it gives
 * opens on whatever device the person is holding.
 */
function ClaudeAccount({ info, autoStart, refresh }: { info: ClaudeStatus | undefined; autoStart: boolean; refresh: () => Promise<void> }) {
  const [login, setLogin] = useState<Login>();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const started = useRef(false);
  const shown = login || info?.login;
  const waiting = shown?.state === 'waiting';
  const signedIn = info?.auth === 'signedIn';

  const run = async (path: string, body: unknown) => {
    setBusy(true);
    setProblem('');
    try {
      const next = await api<Login>(path, body);
      setLogin(next);
      if (next.state === 'failed') setProblem(next.error || '');
      if (next.state === 'done') {
        setCode('');
        toast(t('Claude Code is signed in again'));
      }
    } catch (error) {
      setLogin({ state: 'idle' });
      setProblem(error instanceof Error ? error.message : '');
    } finally {
      await refresh();
      setBusy(false);
    }
  };
  const start = (restart = false) => run('/api/claude/login', { restart });

  useEffect(() => {
    if (!autoStart || started.current || !info?.available) return;
    started.current = true;
    if (info.login?.state !== 'waiting') void start();
  }, [autoStart, info]);

  // The sign-in can finish on its own, in the browser of the machine where Puente runs.
  useEffect(() => {
    if (!waiting || busy) return;
    const timer = setInterval(() => {
      setLogin(undefined);
      void refresh();
    }, 2500);
    return () => clearInterval(timer);
  }, [waiting, busy, refresh]);

  return (
    <li className="subscription">
      <Bot size={19} strokeWidth={1.5} className="subscription-icon" aria-hidden="true" />
      <div className="subscription-details">
        <h3>Claude Code</h3>
        <p>{t('Claude account')}</p>
        <p role="status" className={signedIn && !waiting ? 'subscription-ok' : undefined}>
          {signedIn && !waiting && <Check size={13} aria-hidden="true" />}
          {waiting ? t('Waiting for you to sign in') : claudeLabel(info)}
        </p>
      </div>
      {info && !info.available ? (
        <a className="btn" href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer" aria-label={t('Install {name}', { name: 'Claude Code' })}>
          {t('Install')} <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      ) : info && !waiting ? (
        <button className={signedIn ? 'btn' : 'btn btn-primary'} disabled={busy} onClick={() => void start()} aria-label={t('Sign in to {name}', { name: 'Claude Code' })}>
          {busy ? t('Connecting…') : signedIn ? t('Sign in again') : t('Sign in')}
        </button>
      ) : null}
      {waiting && shown?.url && (
        <div className="subscription-steps">
          <p>{t('1. Open the sign-in page and approve with your Claude account.')}</p>
          <a className="btn btn-primary" href={shown.url} target="_blank" rel="noreferrer">
            {t('Open the sign-in page')} <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <p>{t('2. If the page gives you a code, paste it here.')}</p>
          <form
            className="subscription-code"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim() && !busy) void run('/api/claude/login/code', { code });
            }}
          >
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t('Code from the page')} aria-label={t('Code from the page')} autoComplete="off" autoCapitalize="off" spellCheck={false} />
            <button className="btn" type="submit" disabled={busy || !code.trim()}>
              {busy ? t('Checking…') : t('Finish')}
            </button>
          </form>
          <button className="btn" type="button" disabled={busy} onClick={() => void start(true)}>
            {t('Start again with a new page')}
          </button>
        </div>
      )}
      {problem && <p className="subscription-problem neg" role="alert">{problem}</p>}
    </li>
  );
}

export function Subscriptions({ onClose, onAddProject, signIn }: { onClose: () => void; onAddProject?: () => void; signIn?: 'claude' }) {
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
      if (request.current === current) setError(t('Could not check the status of the accounts. Try again.'));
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
      problem = t('Could not sign in from the app. Use the command in a terminal.');
    } finally {
      await refresh();
      if (problem) setError(problem);
      setPending(undefined);
    }
  };

  return (
    <Dialog title={t('Agent accounts')} onClose={onClose} width={570}>
      <div className="dialog-body subscriptions">
        <p className="dialog-text">
          {isLocal() ? t("It uses this machine's accounts. The provider takes care of signing in.") : t('The accounts must be set up on the machine where Puente runs.')}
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
                    {pending === id ? t('Finish signing in in your browser') : statusLabel(info)}
                  </p>
                </div>
                {info && !info.available ? (
                  <a className="btn" href={install} target="_blank" rel="noreferrer" aria-label={t('Install {name}', { name })}>
                    {t('Install')} <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                ) : !signedIn && desktop?.loginSubscription && info?.canLaunch ? (
                  <button className="btn" disabled={!!pending} onClick={() => void login(id)} aria-label={t('Sign in to {name}', { name })}>
                    {pending === id ? t('Connecting…') : t('Sign in')}
                  </button>
                ) : null}
                {(info?.available || !info) && !signedIn && (
                  <div className="subscription-command">
                    <code>{command}</code>
                    <button className="icon-btn" onClick={() => void copyCommand(command)} title={t('Copy command for the terminal')} aria-label={t('Copy the {name} command', { name })}>
                      <Copy size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
          <ClaudeAccount info={status?.claude} autoStart={signIn === 'claude'} refresh={refresh} />
          <li className="subscription">
            <Asterisk size={19} strokeWidth={1.5} className="subscription-icon" aria-hidden="true" />
            <div className="subscription-details">
              <h3>Claude Agent</h3>
              <p>{t('Anthropic API · usage-based billing')}</p>
              {status && !status.claudeInstalled && <p role="status">{t('Claude Code is not installed on this machine')}</p>}
              {status?.claudeApiConfigured && <p className="subscription-ok"><Check size={13} aria-hidden="true" /> {t('Key detected in the environment')}</p>}
            </div>
            <a className="btn" href="https://code.claude.com/docs/en/agent-sdk/overview#get-started" target="_blank" rel="noreferrer" aria-label={t('Set up the Claude API')}>
              {t('Set up')} <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </li>
        </ul>
        {error && <p className="dialog-text neg" role="alert">{error}</p>}
        <footer className="dialog-foot subscriptions-foot">
          <button ref={firstControl} className="btn" aria-disabled={checking} onClick={() => !checking && void refresh()}>
            <RefreshCw size={14} aria-hidden="true" /> {checking ? tc('accounts', 'Checking…') : tc('accounts', 'Check again')}
          </button>
          {onAddProject && <button className="btn btn-primary" onClick={onAddProject}><FolderPlus size={15} aria-hidden="true" /> {t('Add project')}</button>}
        </footer>
      </div>
    </Dialog>
  );
}
