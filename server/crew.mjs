// What an agent can do about itself and about helpers of its own: name its
// conversation, start another agent in the same project, write to the ones it
// started and wait for them. The same four tools for both engines.
//
// Starting agents is where this could run away, so the limits live in one
// place, in the server (index.mjs, `crew`): a helper cannot start helpers, a
// parent has a cap on how many it runs at once and in total, a project has a
// cap on how many agents work at the same time, a helper never inherits a
// permission mode, and a Claude Code agent's request to start one goes through
// the permission card like any other tool that acts.

export const CREW_LIMITS = {
  /** Helpers of one agent working or waiting on the person at the same time. */
  atOnce: 3,
  /** Helpers one agent may start over its whole conversation. */
  inTotal: 8,
  /** Agents working at the same time in one project, whoever started them. */
  perProject: 6,
  taskChars: 8000,
  waitMinutes: 10,
  waitMinutesMax: 20,
};

export const CREW_TOOLS = [
  {
    name: 'set_title',
    description:
      "Name this conversation so the user can tell it apart in Puente's lists. 3 to 6 words, in the user's language, saying what the work is (not how it is going). Call it once, as soon as you understand the task, and again only if the work turns into something else.",
    properties: { title: { type: 'string', description: 'The name, 3 to 6 words.' } },
    required: ['title'],
  },
  {
    name: 'spawn_agent',
    description:
      `Start another agent in this same project folder to do one part of the work at the same time as you, and put it on the project's board where the user sees it. Use it only when the task splits into parts that really are independent, or the user asks for more agents; for something you can do yourself in a few steps, do it. The new agent knows nothing of this conversation: put everything it needs in "task", and tell it which files are its own. It works on its own conversation, with its own cost, and answers to the user's approvals like any agent. Limits Puente enforces: at most ${CREW_LIMITS.atOnce} of your helpers at once and ${CREW_LIMITS.inTotal} in total, at most ${CREW_LIMITS.perProject} agents working in the project, and a helper cannot start helpers. Returns the new agent's id; collect its result with agents_wait.`,
    properties: {
      task: { type: 'string', description: 'The complete task for the new agent, in plain language.' },
      title: { type: 'string', description: 'A short name for the new agent, 3 to 6 words.' },
      engine: { type: 'string', enum: ['claude', 'codex'], description: 'Which agent does it: "claude" (Claude Code, the default; it asks the user before editing or running commands) or "codex" (edits on its own inside the project folder; only when the user asked for Codex).' },
    },
    required: ['task', 'title'],
  },
  {
    name: 'agent_message',
    description: 'Write a follow-up to an agent you started with spawn_agent: a correction, or the next part of its task. Not accepted while that agent waits for the user to approve or answer something.',
    properties: { agent_id: { type: 'string', description: 'The id spawn_agent returned.' }, message: { type: 'string', description: 'The message, in plain language.' } },
    required: ['agent_id', 'message'],
  },
  {
    name: 'agents_wait',
    description: `Wait for the agents you started to finish their turn and read what each answered. Returns as soon as all of them are done, stopped on an error, or waiting for the user; or after the time limit, with whoever is still working marked as such. An agent that waits for the user stays that way until the user answers in Puente: you cannot approve for it.`,
    properties: {
      agent_ids: { type: 'array', items: { type: 'string' }, description: 'Which agents. Leave out for all the ones you started.' },
      minutes: { type: 'number', description: `How long to wait at most. Default ${CREW_LIMITS.waitMinutes}, limit ${CREW_LIMITS.waitMinutesMax}.` },
    },
    required: [],
  },
];

export const CREW_TOOL_NAMES = CREW_TOOLS.map((t) => t.name);
/** The ones that only read or only concern the agent itself: no permission card. */
export const CREW_FREE = ['set_title', 'agent_message', 'agents_wait'];

/** Run one crew tool for this agent and shape the answer as an MCP tool result. */
export async function crewCall(rt, name, args = {}) {
  const crew = rt.hub.crew;
  try {
    let text;
    if (name === 'set_title') text = crew.setTitle(rt, args.title);
    else if (name === 'spawn_agent') text = crew.spawn(rt, args);
    else if (name === 'agent_message') text = crew.message(rt, args.agent_id, args.message);
    else if (name === 'agents_wait') text = await crew.wait(rt, args.agent_ids, args.minutes);
    else throw new Error('Unknown tool.');
    return { content: [{ type: 'text', text }] };
  } catch (err) {
    // A refusal is an answer the agent should read and act on.
    return { content: [{ type: 'text', text: err?.message || String(err) }], isError: true };
  }
}
