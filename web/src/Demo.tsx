// Welcome illustration: one agent taking an instruction to done, in a window
// that runs off the bottom of the stage. Built on the Stageshow kit
// (benjitaylor/skills, MIT), starting from its ai-chat example.
//
// Beats: the instruction is typed and sent; the bot thinks; three tool calls
// resolve top to bottom; the answer streams in; the bot celebrates and the
// turn's time and cost land under it. Plays once; the still is the payoff.
//
// Real strings: the instruction, the three tool calls, the answer, the turn
// line and the composer placeholder. Everything else is placeholder bars.
import { FileText, Pencil, Terminal } from 'lucide-react';
import { Bar, Check, Collapse, Field, Row, Stage, Stream, Text, Window, type Act } from './stageshow';
import { BotAvatar } from './BotAvatar';
import { ContextMeter } from './ui';
import { useStore, type Status } from './store';
import { t } from './i18n';
import './demo.css';

const DEMO_BOT = { type: 'ghost', color: '#e8743b', hat: 'beanie', accessoryColor: '#27406b' } as const;
const Q = t('Fix the failing test in checkout');
const A = t('The discount was applied after tax. I fixed the order in cart.js and all 14 tests pass.');
const WORDS = A.split(' ').length;
const STEPS = [
  { icon: FileText, name: 'Read', target: 'src/cart.js' },
  { icon: Pencil, name: 'Edit', target: 'src/cart.js' },
  { icon: Terminal, name: 'Bash', target: 'npm test' },
];

type S = { draft: string; sent: boolean; bot: Status; shown: number; ok: number; answer: boolean; words: number; end: boolean; used: number };

const initial: S = { draft: '', sent: false, bot: 'idle', shown: 0, ok: 0, answer: false, words: 0, end: false, used: 31_000 };
const poster: S = { draft: '', sent: true, bot: 'done', shown: 3, ok: 3, answer: true, words: WORDS, end: true, used: 52_000 };

async function script(a: Act<S>) {
  await a.wait(800);
  a.mark('type');
  await a.type('draft', Q, { interval: 40 });
  await a.wait(400);
  a.mark('send');
  a.put({ sent: true, draft: '', bot: 'thinking' });
  await a.wait(1400);
  a.mark('tools');
  for (let i = 1; i <= STEPS.length; i++) {
    a.put({ shown: i, bot: 'working', used: 31_000 + i * 6_000 });
    await a.wait(i === STEPS.length ? 1500 : 800);
    a.put({ ok: i });
    await a.wait(260);
  }
  a.mark('answer');
  a.put({ answer: true, bot: 'thinking' });
  for (let i = 1; i <= WORDS; i++) {
    a.put({ words: i });
    await a.wait(45);
  }
  await a.wait(350);
  a.mark('done');
  a.put({ end: true, bot: 'done', used: 52_000 });
  await a.wait(3000);
}

export default function Demo() {
  const theme = useStore((s) => s.theme);
  return (
    <Stage width={640} height={440} compact={{ below: 560, width: 358, height: 500 }} initial={initial} poster={poster} script={script} play="once" theme={theme} accent="#d97757" className="pd">
      {(s) => (
        <Window title={t('shop-api')} className="pd-win">
          <div className="pd-body">
            <div className="pd-head">
              <BotAvatar avatar={DEMO_BOT} status={s.bot} size={32} />
              <div className="pd-id">
                <Text className="pd-title">Checkout</Text>
                <Bar w={72} h={6} r={3} tone={2} />
              </div>
              <ContextMeter context={{ used: s.used, max: 200_000, pct: 0 }} ticks={16} />
            </div>
            <div className="pd-thread">
              <div className="pd-past">
                <Bar w="82%" h={8} r={4} tone={2} />
                <Bar w="54%" h={8} r={4} tone={2} />
              </div>
              <Collapse open={s.sent} reveal="drop" from="below">
                <div className="pd-q">
                  <Text>{Q}</Text>
                </div>
              </Collapse>
              <div className="pd-tools">
                {STEPS.map((step, i) => (
                  <Collapse key={i} open={s.shown > i}>
                    <Row
                      className="pd-tool"
                      pad={0}
                      lead={<step.icon size={14} strokeWidth={1.5} />}
                      title={
                        <>
                          <span className="pd-tool-name">{step.name}</span>
                          <span className="pd-tool-target">{step.target}</span>
                        </>
                      }
                      meta={<Check on={s.ok > i} pending={s.shown > i} size={14} />}
                    />
                  </Collapse>
                ))}
              </div>
              <Collapse open={s.answer}>
                <div className="pd-a">
                  <Stream className="pd-stream" text={A} count={s.words} />
                  <span className="pd-end" data-on={s.end || undefined}>
                    41 s · $0.08
                  </span>
                </div>
              </Collapse>
            </div>
            <Field className="pd-composer" value={s.draft} placeholder={t('Instruction for the agent')} focused={!s.sent} />
          </div>
        </Window>
      )}
    </Stage>
  );
}
