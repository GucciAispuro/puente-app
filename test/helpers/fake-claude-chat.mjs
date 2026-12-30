// A stand-in for Claude Code in a conversation, as far as its SDK needs: it
// accepts the opening request, answers every message at once and stays alive.
// Each message is written down (FAKE_CLAUDE_LOG) with the process that got it
// and the configuration it was started with. No account, no model.
import fs from 'node:fs';
import readline from 'node:readline';

const joined = process.argv.slice(2).join('\u0000');
const sources = /--setting-sources[=\u0000]([^\u0000]*)/.exec(joined)?.[1] ?? null;
const write = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.type === 'control_request') return write({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { commands: [], models: [], agents: [] } } });
  if (m.type !== 'user') return;
  const content = m.message.content;
  fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({ pid: process.pid, sources, text: typeof content === 'string' ? content : JSON.stringify(content) })}\n`);
  write({ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: 's1', uuid: `u${Date.now()}`, duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 }, modelUsage: {}, permission_denials: [] });
});
