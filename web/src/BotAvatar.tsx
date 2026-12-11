// Agent avatars: the plush bots of bot-avatars (libraries.dev, MIT, Jakub
// Antalik). The server gives every agent a look of its own when it is created
// (server/avatars.mjs); here that look is drawn, and what the agent is doing
// shows in how it moves and in a small mark beside it.
import { memo } from 'react';
import { BotAvatar as Plush, botAvatarTypes, type BotAvatarProps, type BotAvatarState, type BotAvatarType } from 'bot-avatars';
import { useStore, type Avatar, type Status } from './store';

/** How the body moves in each status. The library knows three states; the rest is tempo. */
const MOTION: Record<Status, { state: BotAvatarState; speed?: number; jumpEvery?: number }> = {
  idle: { state: 'default' },
  thinking: { state: 'working', speed: 0.7 },
  working: { state: 'working' },
  // It keeps jumping until someone answers.
  waiting: { state: 'default', jumpEvery: 2.5 },
  blocked: { state: 'sleeping' },
  done: { state: 'default' },
};

const MARK: Partial<Record<Status, string>> = { waiting: '?', blocked: '!', done: '✓' };

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** An avatar from a Puente that still sends the old kind: a body picked from its old shape, always the same one. */
const bodyOf = (avatar: Avatar): BotAvatarType =>
  botAvatarTypes.includes(avatar.type as BotAvatarType) ? (avatar.type as BotAvatarType) : botAvatarTypes[hash(`${avatar.shape ?? ''}${avatar.color}`) % botAvatarTypes.length];

type Props = {
  avatar: Avatar;
  status: Status;
  size: number;
  /** Animate. Small avatars of resting agents stay still to save work. */
  live?: boolean;
  /** Look at the pointer and hop on a click. */
  follow?: boolean;
  /** Alone on an empty page: it jumps more often and higher, with a ring round each spin. */
  hero?: boolean;
};

const HERO = { whirl: 1, jumpEvery: 5, jumpHeight: 32 } as const;

export const BotAvatar = memo(function BotAvatar({ avatar, status, size, live = true, follow = false, hero = false }: Props) {
  const theme = useStore((s) => s.theme);
  const motion = MOTION[status];
  const mark = MARK[status];
  const look: BotAvatarProps = {
    type: bodyOf(avatar),
    color: avatar.color,
    face: avatar.face,
    shading: avatar.shading,
    hat: avatar.hat,
    glasses: avatar.glasses,
    headphones: avatar.headphones,
    bowTie: avatar.bowTie,
    accessoryColor: avatar.accessoryColor,
    furLength: avatar.furLength,
    furCurl: avatar.furCurl,
    seed: avatar.seed,
  };
  return (
    <span className="bot" style={{ width: size, height: size }} aria-hidden>
      <Plush {...look} {...(hero ? HERO : null)} state={motion.state} speed={motion.speed} jumpEvery={motion.jumpEvery ?? (hero ? HERO.jumpEvery : undefined)} size={size} paused={!live} interactive={follow} theme={theme} />
      {mark && <i className={`bot-mark bot-mark-${status} ${size < 32 ? 'bot-mark-sm' : ''}`}>{mark}</i>}
    </span>
  );
});
