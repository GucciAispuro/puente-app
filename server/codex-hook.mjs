#!/usr/bin/env node
// The hook Puente gives Codex to run before each tool: it asks the Puente
// that started this Codex whether the change touches a file another agent
// holds, and says no for it when it does.
//
// Codex reads the answer two ways, and only these two stop a tool: a JSON
// "deny" on stdout, or exit code 2 with the reason on stderr. Any other
// failure of a hook lets the tool run. So everything that can go wrong here,
// from a missing variable to a server that does not answer in time, ends in
// exit code 2: a check that could not be made is a no.
//
// It imports nothing of Puente's and reads only what it is handed, so it
// starts fast and runs the same from Node and from the desktop app's own
// runtime.

const LIMIT_MS = Number(process.env.PUENTE_HOOK_LIMIT_MS) || 7000;

function refuse(why) {
  process.stderr.write(`Blocked by Puente: the check for files held by other agents could not be made (${why}), so this is refused. Tell the user.\n`);
  process.exit(2);
}

// Above everything: nothing may leave this process with a code that lets the tool run.
process.on('uncaughtException', (err) => refuse(err?.message || String(err)));
process.on('unhandledRejection', (err) => refuse(err?.message || String(err)));
const clock = setTimeout(() => refuse(`no answer from Puente in ${LIMIT_MS} ms`), LIMIT_MS);

const url = process.env.PUENTE_HOOK_URL;
const token = process.env.PUENTE_BRIDGE_TOKEN;
if (!url || !token) refuse('this Codex was not started with the address of its Puente');
// Only ever this machine: the token must not travel anywhere else.
if (!/^http:\/\/127\.0\.0\.1:\d{1,5}\//.test(url)) refuse('the address of Puente is not on this machine');

let input = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) input += chunk;

let call;
try {
  call = JSON.parse(input);
} catch {
  refuse('Codex did not say what it is about to do');
}

let verdict;
try {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ tool_name: call?.tool_name, tool_input: call?.tool_input, cwd: call?.cwd }),
    signal: AbortSignal.timeout(LIMIT_MS),
  });
  if (!res.ok) refuse(`Puente answered ${res.status}`);
  verdict = await res.json();
} catch (err) {
  refuse(err?.cause?.code || err?.name || String(err));
}

clearTimeout(clock);
if (verdict?.allow === true) process.exit(0);
if (verdict?.allow === false && typeof verdict.reason === 'string' && verdict.reason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: verdict.reason } }));
  process.exit(0);
}
refuse('Puente gave an answer that is neither yes nor no');
