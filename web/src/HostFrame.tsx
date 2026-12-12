// Another of the person's machines, used from this window. Every machine runs
// its own Puente; the other one's is shown here in a frame, over this
// machine's, which stays loaded underneath and keeps reporting on its agents.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RotateCw } from 'lucide-react';
import { DistortionWave } from 'distortion-waves';
import { VoiceRing } from 'voice-ring';
import { leaveHost, loadHosts, useStore, type TailnetHost } from './store';
import { t } from './i18n';

const ICON = { size: 16, strokeWidth: 1.5 } as const;
const SYSTEMS: Record<string, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

export function HostFrame({ host }: { host: TailnetHost & { agent?: string } }) {
  const here = useStore((s) => s.host?.name?.split('.')[0]) ?? t('this machine');
  // What the tailnet says about that machine now, which may differ from when it was opened.
  const now = useStore((s) => s.hosts?.find((h) => h.name === host.name));
  const gone = !!now && !now.url;
  const theme = useStore((s) => s.theme);
  const [loaded, setLoaded] = useState(false);
  // The cover stays until the wave that opens the other machine has passed.
  const [arrived, setArrived] = useState(false);
  const [round, setRound] = useState(0);
  const ring = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    // A frame cannot tell a page from an error, so the tailnet is asked whether the machine still answers.
    const timer = setInterval(() => !document.hidden && loadHosts(true), 30_000);
    return () => clearInterval(timer);
  }, []);

  const reload = () => {
    setLoaded(false);
    setArrived(false);
    loadHosts(true);
    setRound((r) => r + 1);
  };

  return (
    <div className="host-frame" role="region" aria-label={t("{name}'s Puente", { name: host.name })}>
      <header className="host-bar">
        <button className="btn btn-sm" onClick={leaveHost} title={t("Back to {name}'s Puente", { name: here })}>
          <ArrowLeft {...ICON} />
          <span>{here}</span>
        </button>
        <span className="host-now" title={gone ? t('{name} stopped responding', { name: host.name }) : t('You are using {name} from {here}', { name: host.name, here })}>
          <i className={gone ? '' : 'on'} />
          <span className="mono">{host.name}</span>
          <span className="host-sys">{SYSTEMS[host.system.toLowerCase()] ?? host.system}</span>
        </span>
        <button className="icon-btn" onClick={reload} title={t('Reload')} aria-label={t('Reload')}>
          <RotateCw {...ICON} />
        </button>
      </header>
      {gone ? (
        <div className="machine-note host-wait">
          <p>{now?.online ? t('{name} is on, but its Puente stopped responding.', { name: host.name }) : t('{name} was turned off or lost its connection to your tailnet.', { name: host.name })}</p>
          <button className="btn" onClick={reload}>
            <RotateCw {...ICON} />
            <span>{t('Retry')}</span>
          </button>
        </div>
      ) : (
        <>
          <iframe key={`${round}-${host.agent ?? ''}`} src={`${host.url}/${host.agent ? `?agent=${encodeURIComponent(host.agent)}` : ''}`} title={t("{name}'s Puente", { name: host.name })} allow="clipboard-read; clipboard-write; fullscreen" onLoad={() => setLoaded(true)} />
          {!arrived && (
            <DistortionWave key={round} className="host-wait" type="center" palette="ocean" revealed={loaded} source={ring} revealedContent={<div className="host-clear" />} onFinish={(open) => open && setArrived(true)}>
              <div className="host-cover" role="status">
                <span ref={ring} className="host-ring">
                  <VoiceRing size={132} state="processing" theme={theme} aria-hidden />
                </span>
                <p>{t('Opening {name}', { name: host.name })}</p>
              </div>
            </DistortionWave>
          )}
        </>
      )}
    </div>
  );
}
