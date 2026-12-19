// A stand-in for the model behind Codex: a local server that speaks enough of
// the Responses API for Codex to run a turn. Each turn is scripted by the
// test: first the tool calls the "model" makes, then, once Codex has sent
// their results back, a closing line. No account, no quota.
import http from 'node:http';

const sse = (res, events) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  res.end();
};

const usage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 15 };
const done = (id) => ({ type: 'response.completed', response: { id, usage } });
const message = (text) => ({ type: 'response.output_item.done', item: { type: 'message', role: 'assistant', id: 'msg_1', content: [{ type: 'output_text', text }] } });

/** A patch handed to Codex's apply_patch tool, the way its own model does it. */
export const applyPatch = (patch, callId = 'call_patch') => ({ type: 'response.output_item.done', item: { type: 'custom_tool_call', id: `ctc_${callId}`, call_id: callId, name: 'apply_patch', input: patch, status: 'completed' } });
/** A shell command through Codex's command tool, which in 0.172 is exec_command with the line in `cmd`. */
export const shell = (command, callId = 'call_shell') => ({ type: 'response.output_item.done', item: { type: 'function_call', id: `fc_${callId}`, call_id: callId, name: 'exec_command', arguments: JSON.stringify({ cmd: command }), status: 'completed' } });

export const patch = {
  add: (file, text = 'new') => `*** Begin Patch\n*** Add File: ${file}\n+${text}\n*** End Patch`,
  update: (file, from, to) => `*** Begin Patch\n*** Update File: ${file}\n@@\n-${from}\n+${to}\n*** End Patch`,
  remove: (file) => `*** Begin Patch\n*** Delete File: ${file}\n*** End Patch`,
  move: (file, to, from, into) => `*** Begin Patch\n*** Update File: ${file}\n*** Move to: ${to}\n@@\n-${from}\n+${into}\n*** End Patch`,
};

/**
 * Start it. `script(n, body)` is asked for the tool calls of the n-th turn
 * the model is given (0 first); a request that already carries the results of
 * tool calls gets the closing line instead. Resolves with { url, requests,
 * outputs(), close }.
 */
export function startModel(script) {
  const requests = [];
  let turn = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.method !== 'POST' || !/\/responses$/.test(req.url.split('?')[0])) {
        res.writeHead(404, { 'content-type': 'application/json' });
        return res.end('{}');
      }
      let parsed = {};
      try {
        parsed = JSON.parse(body);
      } catch {
        // not something Codex sends
      }
      requests.push(parsed);
      const input = Array.isArray(parsed.input) ? parsed.input : [];
      const last = input.at(-1);
      const answered = last && /_output$/.test(String(last.type || ''));
      const id = `resp_${requests.length}`;
      if (answered) return sse(res, [{ type: 'response.created', response: { id } }, message('Done.'), done(id)]);
      const calls = script(turn++, parsed) || [];
      sse(res, [{ type: 'response.created', response: { id } }, ...(calls.length ? calls : [message('Nothing to do.')]), done(id)]);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}/v1`,
        requests,
        /** What Codex told the model each tool call came to, in order. */
        outputs: () => {
          // Codex sends the whole conversation each time, so a result is counted once, by the call it answers.
          const byCall = new Map();
          for (const r of requests) for (const i of r.input || []) if (/_output$/.test(String(i.type || ''))) byCall.set(i.call_id, typeof i.output === 'string' ? i.output : JSON.stringify(i.output));
          return [...byCall.values()];
        },
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}
