// The effects of libraries.dev (Jakub Antalik), each one in the single place
// where it says something: who needs you, who is writing, what you are about
// to send, where you are, who the other bots are. They follow Puente's theme.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { BorderBeam } from 'border-beam';
import { BotAvatar as PlushBot, type BotAvatarProps } from 'bot-avatars';
import { Liquid } from 'liquid-gooey';
import { MetalFx, useMetalBend } from 'metal-fx';
import { VoiceBeam, type VoiceBeamMotion } from 'voice-glow';
import { levelOf } from './pulse';
import { useStore } from './store';

const useTheme = () => useStore((s) => s.theme);

const STILL = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Whether the person asked for less motion, kept up to date. */
function useReducedMotion() {
  const [reduced, setReduced] = useState(STILL.matches);
  useEffect(() => {
    const on = () => setReduced(STILL.matches);
    STILL.addEventListener('change', on);
    return () => STILL.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** A breathing edge of light on something that waits for the person. */
export function Attention({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <BorderBeam className="fx-attention" size="pulse-inner" colorVariant="sunset" theme={theme} strength={theme === 'dark' ? 0.85 : 0.7} duration={2.8}>
      {children}
    </BorderBeam>
  );
}

/**
 * A line of light travelling along the bottom of a box that was sent something
 * and has not answered yet. The travelling beams do not stop on their own for
 * someone who asked for less motion, so they are not shown to them.
 */
export function Answering({ on, children }: { on: boolean; children: ReactNode }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  return (
    <BorderBeam className="fx-answering" size="line" colorVariant="sunset" theme={theme} active={on && !reduced} duration={2.4}>
      {children}
    </BorderBeam>
  );
}

/** Below this much text arriving, the agent is taken to be thinking or using a tool, not writing. */
const QUIET = 0.05;

/**
 * The glow along the bottom of the writing box. While the agent writes it
 * rises with the text, the way a voice glow rises with a voice; while the
 * agent thinks or uses a tool it gathers into a beam that moves side to side.
 * Codex uses the pixel look to distinguish it at a glance.
 */
export function WritingGlow({ agentId, on, codex = false, children }: { agentId: string; on: boolean; codex?: boolean; children: ReactNode }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const sweep = useRef({ lastFrame: 0, phase: 0, gather: 0 });
  const level = useCallback(() => levelOf(agentId), [agentId]);
  const motion = useCallback((): VoiceBeamMotion | null => {
    const frame = sweep.current;
    const now = performance.now();
    const elapsed = Math.min(80, now - (frame.lastFrame || now));
    frame.lastFrame = now;
    const thinking = on && level() < QUIET;
    if (reduced) {
      frame.phase = 0;
      frame.gather = thinking ? 1 : 0;
      return thinking ? { gather: 1, heldLevel: 0.28 } : null;
    }
    const target = thinking ? 1 : 0;
    frame.gather += (target - frame.gather) * (1 - Math.exp(-elapsed / 170));
    if (!thinking && frame.gather < 0.01) {
      frame.phase = 0;
      frame.gather = 0;
      return null;
    }
    frame.phase += elapsed * Math.PI / 1450;
    return { gather: frame.gather, offset: Math.sin(frame.phase) * 0.72 * frame.gather, heldLevel: 0.28 };
  }, [level, on, reduced]);
  return (
    <VoiceBeam className="fx-writing" look={codex ? 'dither' : 'glow'} level={level} motion={motion} active={on} idle={0.16} attack={0.12} release={0.7} theme={theme} strength={theme === 'dark' ? 0.9 : 0.75} distortion={0}>
      {children}
    </VoiceBeam>
  );
}

/** Liquid metal round the send button once there is something to send; the ring gives way under the pointer. */
export function Metal({ on, children }: { on: boolean; children: ReactElement }) {
  const theme = useTheme();
  const ring = useRef<HTMLDivElement>(null);
  useMetalBend(ring);
  return (
    <MetalFx ref={ring} className="fx-metal" variant="circle" preset="silver" theme={theme} strength={on ? 1 : 0} paused={!on} innerShadow>
      {children}
    </MetalFx>
  );
}

/**
 * Tabs whose marker travels as liquid from one to the next. The marker is an
 * empty box the stylesheet moves; the liquid that fills it trails behind.
 */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (id: T) => void }) {
  const at = Math.max(0, tabs.findIndex((t) => t.id === value));
  return (
    <Liquid className="tabs tabs-liquid" role="tablist" fill="var(--raised)" blur={4} contrast={20} filterPadding={8} style={{ '--tabs': tabs.length, '--at': at } as CSSProperties}>
      <Liquid.Item effect="move" move={{ springiness: 0.62, wobble: 0.35, stretch: 0.3, trail: 0.42 }}>
        <div className="tabs-thumb" aria-hidden />
      </Liquid.Item>
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={t.id === value ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </Liquid>
  );
}

/** The face of a bot that is not one of Puente's agents: asleep when it is off, busy when it answers. */
export function Plush({ type, state, size = 40, color }: { type: BotAvatarProps['type']; state: 'default' | 'working' | 'sleeping'; size?: number; color?: string }) {
  const theme = useTheme();
  return <PlushBot className="fx-plush" type={type} state={state} size={size} color={color} theme={theme} interactive={false} aria-hidden />;
}
