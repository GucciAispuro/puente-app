# Puente 1.0

English · [Español](README.es.md)

Run Claude Code, Codex and Antigravity side by side on one project. Give each agent a task and follow their progress on the project board or in the 3D office. Puente runs on your computer and you can also reach it from your tailnet.

Puente is free and open source under the [MIT licence](LICENSE). You supply the agent accounts. Each provider sets its own usage limits and prices.

## What it does

- **Workspaces and projects.** Group folders into workspaces and move projects between them. Each project shows its branch and how many files have changes.
- **Agent accounts.** Connect ChatGPT for Codex and Google for Antigravity with each provider's official tools. Claude agents run on the Claude Code installed on the machine; set up the Anthropic API in the server's environment.
- **File claims.** Reserve a file or folder for one agent. Puente refuses overlapping claims and checks edits when the engine asks before writing. See [how claims work](#several-agents-in-one-project-the-channel).
- **Several agents per project**, each with its own avatar. The avatar changes with what the agent is doing: thinking, working, waiting for your answer, done, or stopped with an error.
- **Overview with an inbox.** At the top, what needs you: every pending permission or question is answered right there, without opening the agent. Below, who is working, who is done and who is idle.
- **Office.** The same agents in a 3D office: one room per project, one desk per agent, and what each one is doing shows in how it behaves. Details are below.
- **History per project.** Every turn is recorded in a log with what you asked, the result, the files, the commits, the time and the cost. It also lists every Claude Code conversation in that folder, Puente's and the terminal's, so you can reopen them. With a switch, the log is also written to `docs/bitacora.md` in the repo.
- **Animations.** Wherever something is thinking, working or loading there is an animated orb that changes with what the agent is doing: thinking, searching, writing or running a command.
- **Usage.** A dashboard with tokens and cost by model, by project and by agent, for today, the week, the month or all time, with one bar per hour or per day. Tapping a model or a project leaves only its usage across the whole screen. It comes from `~/.puente/usage.jsonl`, where Puente records every reading; anything from before that file is reconstructed from each agent's totals and marked as approximate.
- **Per agent:** context window (with a breakdown), accumulated cost, a compact button, an interrupt button (or `Esc`), and model, effort and permission-mode selectors that apply live.
- **Permissions in the interface.** Every edit or command that needs permission appears as a card with its diff or command: allow, always allow, or deny with a note. It is also where you answer the agent's questions and approve plans.
- **Terminal sessions.** Resume in Puente a session you started with `claude`, or copy the command to continue in the terminal one you started here.
- **Worktrees.** Start an agent on its own branch and folder so several can work on the same repo without stepping on each other.
- **Archive.** An archived agent leaves the list and stays in the history, from where it can be restored.
- **Readable conversation.** Consecutive tool calls fold into one line ("Read 4 files, edited 2 files, ran 1 command") that opens if you want the detail.
- **File links.** In messages, tap a linked image from the host machine to view it inside the chat. Other linked files can be downloaded, from the phone too.
- **Short sidebar.** Only the projects with agents or pinned; the rest sit under "All projects".
- **Changes.** The diff of what is uncommitted in the project or in the agent's worktree, file by file, with a button to ask the agent to commit.
- **Images and files.** Paste, drag or attach screenshots to the message; from the phone, photos. Any other file too, with the paperclip, by dragging it or by pasting it: Markdown, text, CSV, JSON, code, PDF, Word and anything else. Each file is saved in `~/.puente/uploads` and the agent gets its path so it can read it with its own tools (Claude Code opens PDFs directly). Text files of up to 100 KB also go in full inside the message, and a `.docx` contributes its text, without formatting, so the agent does not have to open anything. For other formats (Excel, PowerPoint, a zip) the agent uses its own commands, and in "Ask permission" it will ask you before running them. Up to 8 files per message, 20 MB each and 30 MB in total. In the conversation they remain as chips you can download; Puente never opens an attached file in its own page. The Hermes chat still accepts only images.
- **Commands and skills.** Type `/` and pick from the list of Claude Code commands.
- **Search** with `⌘K`: jump to any agent, start a new one in a project, or switch workspace.
- **Recent.** When you add a project, the folders where you have already used Claude Code come first.
- **Find a folder by name.** In "Add project", the "Search" tab finds the project when all you remember is what it is called: by the folder's name, by the name of the repository it was cloned from (`owner/name`), or by the name of a folder inside it, in which case it offers the repository that contains it. It shows each one's branch, and one click adds it. It searches your home folder and the places where the projects already in Puente live, up to six levels deep and two inside each repository, without entering `node_modules`, hidden folders or system folders; it does not walk other disks, which is what "Browse" is for. It only reads folder names and, for each repository, its branch and its origin: no project file. What it finds is kept for two minutes, so a folder you just created may take that long to show up.
- **New project.** From "Add project", create a folder that does not exist yet, initialize it as a git repository and open an agent in it, from the phone too.
- **Clone from GitHub.** In "Add project", the "GitHub" tab lists the repositories of your account, most recent first, and brings the one you choose to the machine: it clones it into the folder you indicate and opens an agent in it, from the phone too. Those already cloned on the machine say so, and one click adds that folder instead of making another copy. For someone else's repository, type `owner/name` or paste its address. It uses the GitHub program (`gh`) with the session the machine already has (`gh auth login`); Puente stores no token. The list is kept for one minute and brings up to 400 repositories from your account, without those of organizations, which you clone by typing them. A clone that fails leaves nothing half done, and one that runs past fifteen minutes is canceled.
- **Memory.** One page for what your agents know before the first message, in three parts. *Instructions*: write how you want your agents to work, for every project or for one; Puente gives it to each agent with its next message, whichever engine it runs on (Claude Code, Codex or Antigravity), again whenever you change it, and after a conversation is compacted. *Files*: the files each engine reads on its own (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, in your home folder and in the project) and the notes Claude Code keeps about a project, opened and saved where they are; a file that changed while you were editing is not overwritten. *Skills*: the skills on the machine and which engines have each one. Connecting a skill to an engine puts a link to it in that engine's skills folder, so there is one copy to edit (kept in `~/.agents/skills`); taking it away never deletes it. Skills can be written here or brought from a GitHub repository (`owner/name`, or the address of one skill), using the machine's `gh` session. Nothing is deleted for good: what you remove goes to `~/.puente/trash`. Skills that come inside a Claude Code plugin are not listed.
- **Machine.** The state of the computer where Puente runs, a real terminal and its files, from the browser or the phone. Details are below.
- **Other agents.** If the machine has Hermes or Grok Bot, they appear next to the Claude Code agents with their status. What you can do with each one is described below.
- **AI Micro.** A macropad (a clone of the Codex Micro) with one key per project that lights up according to what its agents are doing, and keys, a knob and a joystick to approve, deny, interrupt, switch agent or change effort. It is off by default; how to turn it on is in `docs/micro.md`.
- **MCP.** Other agents on the machine can send work to your agents, without being able to approve anything for you. Details are below.
- **Access from your tailnet** with one button: it turns on Tailscale Serve and shows the address and a QR code.
- Open the project in your editor, the terminal or the folder (when you are on the same machine).
- Notifications when an agent finishes or needs you, light and dark themes, and a layout for phones; on the phone it can be added to the home screen.

## Requirements

- Node 20 or later
- To send messages to an agent, set up at least one provider on that machine. See [Agent accounts](#agent-accounts).
- Tailscale, if you are going to open it from other devices

## Desktop app

```bash
npm install
npm run dist -- --publish never
```

This leaves `Puente.app` in `release/mac-arm64/` (on Windows and Linux, that platform's installer). Drag it to Applications.

To check what a package contains before distributing it, run `node docs/release/distribution/check-artifact.mjs` with the path to the package's `app` folder (on macOS, `Puente.app/Contents/Resources/app`).

The app carries the server inside. When you close the window it stays alive in the menu bar, so the agents keep working and your tailnet address keeps answering; it really quits with "Quit Puente". From the menu-bar menu or the tailnet panel you can make it open at login.

The app is not signed with an Apple certificate. On the machine where you build it, it opens without warnings; if you copy it to another Mac, macOS will ask you to confirm it in Settings, or build it there.

To try it without packaging:

```bash
npm run app
```

## Server only

If you would rather not use the app, for example on a headless server:

```bash
npm install
npm run build
npm start
```

Open `http://localhost:4517`. The app and the server use the same port and the same data, so run one or the other.

## Opening it on your tailnet

Puente listens only on `127.0.0.1`. The recommended way to expose it is Tailscale Serve, which gives it HTTPS and makes it visible only inside your tailnet. In the interface it is behind the antenna button in the sidebar: "Turn on access" sets it up and gives you the address and the QR code. It does the same as this command:

```bash
tailscale serve --bg 4517
```

It ends up at `https://<machine-name>.<your-tailnet>.ts.net`. With HTTPS, notifications work too, including those on the phone.

If you prefer to listen directly on the network, it needs a token. Without `PUENTE_TOKEN`, Puente does not start on an address other machines can reach, and says why:

```bash
PUENTE_HOST=0.0.0.0 PUENTE_TOKEN=a-long-token npm start
```

and open `http://<tailscale-ip>:4517/?token=a-long-token` once on each device.

## On the phone

Puente works the same from the phone, with the changes that matter when you drive it with your thumb:

- **Bottom bar** with "Overview", "Office", "Agents", "Search" and "Machine". It does not appear inside a conversation: the message box goes there instead.
- **Swiping** from the left edge opens the list of projects and agents; swiping it to the left closes it.
- **Menus and confirmations rise from the bottom**, as sheets, with 48 px options. A dialog with a text box stays centered so it does not end up under the keyboard.
- **Touch**: small buttons respond over a 44 px area, whatever you press gives a little, and text boxes use 16 px so iOS does not zoom the screen.
- **Motion**: each screen enters with a short transition, the cards and the seats on the board arrive in a cascade, and anything new in a conversation slides up into place. With "Reduce motion" turned on in the system, all of that is switched off.

## The office

"Office", in the sidebar and in the phone's bottom bar, shows the workspace's agents on a 3D floor. Every project with agents is a room with its own color, its rug, its window and a sign with its name. Each agent has its desk and is the same character as its avatar (shape, color, face, hat, glasses, headphones and bow tie; hair is not drawn in 3D). Its name follows it and shrinks to a dot in the color of its status when it would cover another agent's face.

What each one is doing can be seen without reading anything:

| Status | What it looks like |
| --- | --- |
| Working | Seated, typing; it types faster the more it writes, and code symbols float out |
| Thinking | Leaning back, hand on its chin, looking up, with "…" |
| Needs you | Standing next to its desk, turned toward you, looking worried, hand raised and an amber "?" |
| Done | Turned toward you, happy, showing a green check mark |
| Stopped | Slumped over the desk, with a red "!" |
| Idle | Not doing any work, and it shows: depending on its temperament it sleeps, looks at its phone, spins in its chair, stretches, peeks at its neighbor's screen, goes for water, or gets up to chat with another agent in the same room |

The temperament (sleepy, sociable, restless, curious, calm or distracted) comes from the agent and does not change, like its face. The monitor on each desk shows the same thing (code scrolling while working, dots while thinking, an amber alert, a check mark or a cross) and its lamp is on while the agent is active, so they can be told apart from a distance too.

- **One tap** on an agent opens a bubble with the latest: what it is asking if it is waiting for you, what it is doing if it is working, its error, its summary or the last thing it said. The bubble does not mark the agent as seen.
- On hover the agent turns and waves; the plants and the water cooler also respond to a tap.
- **Another tap** on the same agent (or the button in the bubble) opens its conversation.
- **Nothing is approved from the office.** A permission is answered in the conversation or in the Overview inbox, where what it asks for is shown in full.
- **Moving around**: dragging pans, the wheel or a pinch zooms, right-click or two fingers rotate. "Center" shows the whole floor again.
- With "Reduce motion" turned on, nobody wanders or bounces: everyone stays in the pose of their status.
- Only this machine's agents that are not archived appear. Those on other machines, Hermes and Grok Bot are not in the office.

It is drawn with [Three.js](https://threejs.org). The code is loaded when the view opens. The characters are built from the shapes of `bot-avatars` (`web/src/office/plush.ts`) and the floor is in `web/src/office/world.ts`.

## Several agents in one project: the channel

Claude Code, Codex and Antigravity can share a project folder or work in separate Git worktrees. They coordinate through the project's **channel**.

For example, ask Codex to claim `src/checkout.ts`, Claude Code to work on login, and Antigravity to run tests. Check the paths on the Board. If Claude Code tries a direct edit on the claimed checkout file, Puente refuses it and names Codex as the holder. Once Codex releases the file, Claude Code can edit it.

- **Claim and release.** Before changing files, an agent announces what it is going to do and which paths it touches (a file, a folder or a pattern such as `src/auth/**`). If another agent already holds something that overlaps, Puente rejects the claim and tells it who has it. When it is done, it releases it.
- **Edit blocking.** Puente checks direct edits before they run when the engine supports the check. It can also stop a second agent in the same folder from editing a file during the first agent's turn. Check the **Not blocked** indicator on the Board. For example, the Codex check is off by default on Windows. A claim coordinates agents inside Puente and cannot guarantee conflict-free Git merges.
- **Notices.** Agents leave short notes in the channel when they change something others depend on, and you can write to all of them at once. Each agent sees what is new, and who has what, at the start of its next turn.
- **The board.** Every project with agents has its "Board" in the sidebar (also on the agent's "Board" button and in the project's "⋯" menu). At the top are the agents in play, each with its avatar, what it is doing right now and what it has claimed; the arcs between them show who talked to whom in the last few minutes, and a dotted line shows whom Puente stopped so it would not step on another. Below is everything they write to each other: notices, claims, releases and blocks. From there you write to all of them and release what an agent left claimed. Archiving or deleting an agent releases what it held.

Its limits, so that they are not taken for granted:

- **Commands are read, not understood.** A command that plainly writes to a held path is refused on the three engines: a redirection (`>`, `>>`), `tee`, `sed -i`, `rm`, `mv`, `cp`, `git checkout` / `git restore` of that path, `git reset --hard`, `git clean`, `git stash`, and a patch handed to `apply_patch` inside the command. Reading (`cat`, `grep`, `git diff`) is never refused. This is not a shell: a script, another program that writes (`node fix.js`, `python`), a variable, a `$(...)` substitution or `find -delete` gets past it, and a wildcard is refused only when files directly in its folder are held. Do not count on the block for what a command does.
- **Each engine is stopped by its own means, and Puente says when one cannot be.** Claude Code through a hook before each edit and each command. Codex through a hook Puente passes to the Codex it starts (see below). Antigravity because Puente keeps it in the mode that asks. If Puente cannot get an engine to ask first, the agent is marked "Not blocked" on its header and on the board, with the reason, and a change it makes to someone else's file is reported on the channel afterwards instead.
- **A check that fails is a no.** If the path cannot be worked out, the channel cannot be read or the hook cannot reach Puente, the edit is refused and the agent is told why.
- **Outside the project the channel has no say.** Claims are paths inside the project; an edit somewhere else is left to the engine's own permissions.
- **A damaged channel file is not an empty channel.** If a project's channel file cannot be read, Puente keeps it aside, recovers the claims from the copy of the save before when there is one, and tells you. Without a copy the claims are gone and nothing there is held until the agents claim again; the notice says so.
- Notices do not wake an idle agent: it reads them when you write to it.
- Claims do not expire on their own. If an agent did not release, you release it from the channel.
- Notices from other agents are information, not orders: each agent is told that only you direct its work. Through Puente's MCP nobody can write in the channel or release anything.

## Agent accounts

In Overview, choose **Connect an account**. If you already have projects, open **Agent accounts** at the foot of the sidebar. The panel checks the Codex and Antigravity sessions on the machine where Puente runs. From the desktop app you can open the provider's official sign-in. From the browser you can also copy the command to run it on the host machine. For Claude Code, **Sign in** (or **Sign in again** when the login has ended) runs `claude auth login` on the machine where Puente runs: open the page it gives, from any device, and paste the code it shows. When a conversation stops because the login ended, the same button appears under the error. Then add a project and select an engine in "With" before sending the first message.

| Engine | Account | Setup |
| --- | --- | --- |
| Codex | ChatGPT account with access to Codex | Install [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) and run `codex login`. |
| Antigravity | Google account with access to Antigravity | Install [Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli) and run `agy login`. |
| Claude Agent | Anthropic API, billed by usage | Install [Claude Code](https://code.claude.com/docs/en/setup) and set `ANTHROPIC_API_KEY` in the environment that starts Puente. [Agent SDK guide](https://code.claude.com/docs/en/agent-sdk/overview#get-started). |

The Codex and Antigravity tools keep their own credentials. The panel only receives the result of the check.

"Claude Agent" is what Puente calls the agents that run on Claude Code, by Anthropic. The desktop app does not bundle Claude Code: it uses the one installed on the machine, without modifying it, and the panel tells you if it is missing. When running from source, `npm install` downloads the copy that comes with the Agent SDK and Puente uses that one. Anthropic requires authorization to offer Claude.ai authentication or to route consumer subscriptions through the Agent SDK in a third-party product. [Anthropic's policy](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use).

**Choosing which one.** A new agent has the "With" selector in its message bar, to choose Claude Agent, Codex or Antigravity before the first message. Afterwards it stays there to **switch engines mid-conversation** (for example, when one's quota runs out): the conversation stays in the same agent, the new engine starts with no memory, and Puente passes it what was said and done along with your next message (if it is very long, the beginning and the most recent part, and the rest in a file it can read). You have to interrupt the agent before switching it. If you go back to an engine it has already used, it picks up its own session and only receives what happened in the meantime. Each provider applies usage according to the configured account. Several can be ticked: the agent works with one and, when you send the first message, Puente creates next to it one agent for each of the others and sends them the same message with its attachments. Each one keeps its own conversation, with the model and the mode you last used with that engine; if the agent is in a worktree, the others get one of their own. One can also be created directly from the "⋯" menu of the project or the agent, with "New Codex agent" or "New Antigravity agent".

**Seeing usage per engine.** The foot of the sidebar shows the tokens and the amount per engine. For Claude Code it uses the amount the SDK reports and shows the quota when it is available. For Codex and Antigravity it calculates an estimate at API prices. Consultations between engines appear in the conversation.

**Using both in one agent.** If you ask for it in the message, an agent hands work to the other engine:

- A Claude Code agent has the `codex` tool: it hands a task to Codex in the same folder. It goes through the permission card like any other tool, which shows the task, whether Codex will be able to edit files or only read, and with which model.
- You can tell it which Codex model to use and with how much effort, for example: "use Fable to plan and hand the implementation to Codex with Terra, high effort". The family name is enough ("terra", "astra"): Puente resolves it to the newest in that family. If you say nothing, Codex uses its default model. The model that orchestrates is the agent's, in its "Model" selector.
- A Codex agent has the `claude` tool: it asks Claude Code for a second opinion. Since Codex cannot ask you for permission, that consultation only reads files; it does not edit or run anything.

Neither knows the other's conversation: the agent writes what the other needs to know. Each consultation to Claude starts a separate session, so the first one loads all your Claude Code context and costs as much as a first turn.

A Codex agent is handled like the others (conversation, interrupt, history, notifications), with these differences, which come from Codex and not from Puente:

- **It does not ask before each action.** Driven this way, Codex cannot stop to ask you for permission. What it may do is set per agent with the "Mode" selector: "Read only", "Edit the project" (it edits and runs inside the folder, sandboxed and without network; it is the initial mode) or "Full access", which asks for confirmation and is never inherited.
- **It asks Puente before it changes a file.** Codex runs a hook before each tool when one is configured, and Puente passes its own to every Codex it starts, on that process's command line: nothing is written to `~/.codex` or to your repository. The hook asks the Puente on this machine whether the patch or the command touches a file another agent holds, and Codex is told no, with the reason, when it does. Every file a patch names counts (added, updated, deleted, moved to), and one held file refuses the whole patch. Codex skips, without saying so, a hook it was not told to trust, so before the first turn Puente asks Codex itself how it sees the hook and passes that one hook as trusted, by its key and hash. It does not use the switch that trusts every hook: a `.codex/hooks.json` that came with a cloned repository still does not run, and the hooks you trusted yourself still do. If the installed Codex does not list Puente's hook as trusted (another version, for example), the agent is marked "Not blocked". The same hook goes with a task a Claude Code agent hands to Codex with permission to edit, in the name of the agent that asked. **Not on Windows yet.** Checked with Codex 0.172.0 on Linux and macOS. On Windows the same hook is listed as trusted and still does not stop the change: the tests there saw a held file edited with the hook in place. So on Windows Puente does not pass the hook and marks every Codex agent "Not blocked": it is told what others hold, and a change it makes to someone else's file is reported on the channel afterwards. `PUENTE_CODEX_HOOK_WINDOWS=1` turns the hook on there, to try it.
- **Usage per turn.** Codex reports the tokens. The provider applies the usage to your ChatGPT plan or to the API account, depending on the authentication method. [Codex authentication](https://learn.chatgpt.com/docs/codex/auth).
- **Model.** It uses the one Codex has configured, or the one you choose in "Model". The list is the one Codex itself saved for your account the last time it was opened (`~/.codex/models_cache.json`); if that file is not there, what remains is the default model and "Another model" to type the name.

If you use Puente from the repository (`npm start`), it brings its own copy of Codex and all that is left is to sign in: `npx codex login`. The macOS desktop app does not include that copy, which weighs several hundred MB, and uses the Codex you already have installed.

### Antigravity agents (Gemini)

Puente uses Antigravity CLI (`agy`) on the host machine and talks to it over the Agent Client Protocol (`agy acp`). Authenticate with `agy login`. Quotas depend on your account, and access to models from third-party ACP clients is decided by Google. [ACP documentation](https://antigravity.google/docs/ide/extensions/acp/).

- **It asks before each action**, like Claude Code, and Puente answers for you according to the mode. Antigravity only lets anyone in before an edit in its own mode that asks; in its own "accept edits" and "automatic" modes it edits without asking, and a held file would be changed with nothing in the way. So Puente always runs the session in the mode that asks (or in "Plan") and the mode you choose decides what Puente answers, after checking for held files:
  - **Ask permission:** every edit and every command arrives as a card, with the diff or the command, and you allow or deny. Denying stops the turn.
  - **Accept edits:** edits inside the project go ahead; a command, or an edit outside the project, gets a card.
  - **Automatic:** the same as "Accept edits". This is stricter than Antigravity's own automatic mode, which also runs commands it judges safe: here every command gets a card.
  - **Bypass permissions:** everything goes ahead without a card, except a file another agent holds. It asks for confirmation when you turn it on, and a new agent never inherits it.
  - **Plan:** Antigravity's own planning mode, unchanged.
  In every mode, an edit that names no file gets a card, since there is nothing to check it against, and where a file is moved to and each file of a call that names several are checked too. Antigravity does not document the names of those arguments, so Puente recognises them by what they are called.
- **What Puente cannot stop.** The CLI's own permission rules can allow an action without asking anyone, Puente included. When an edit arrives that was never asked about, the agent is marked "Not blocked" and the change is reported on the channel afterwards. Antigravity documents hooks in `.agents/hooks.json` and `~/.gemini/config/hooks.json`; Puente does not write to those files of yours.
- **Models.** The selector shows what `agy models` returns. The provider checks availability when the turn starts. The "Effort" selector adjusts the reasoning level.
- **Usage per turn.** Antigravity reports tokens. Puente estimates the amount at Google's API prices. Quota and billing depend on the Antigravity account and configuration. [Antigravity plans](https://antigravity.google/docs/plans/).
- **It names its conversations** and continues the same one after Puente or the machine restarts.
- **Claiming files.** When the CLI says, on starting, that it takes MCP servers over HTTP, Puente gives the session its own, on this machine only, with the channel's four tools: `claim`, `release`, `channel_post` and `channel_read`. When it does not say so, none is passed, a note in the conversation says it, and the agent is still told what others hold at the start of each turn and is still stopped from changing a held file. This was tested against a stand-in for the CLI that speaks its protocol; whether the `agy` you have installed accepts the server has not been checked against a real one.
- **What it does not have yet:** handing work to another engine or receiving it, the "Compact" button, and being started from Puente's MCP.
- If the executable is not where Puente looks for it (`~/.local/bin/agy` or the `PATH`), point to it with `PUENTE_AGY_BIN`.

**Reference prices.** The estimates use the table in `server/prices.mjs`. To adjust a price or add a model, create `~/.puente/precios.json` with the same structure as `{ "gpt-6.2 astra": [8, 0.4, 40] }`. The values are dollars per million tokens of input, cached input and output, in that order. If a model is missing, Puente applies a mid-range price. Older agents may have incomplete records of Claude Code tokens.

## The machine

The "Machine" section in the sidebar treats the computer where Puente runs as a remote machine: it is meant for leaving it always on in a corner and driving it from another computer or from the phone.

- **Status.** CPU, memory, disk, uptime and the processes that use the most. The restart and sleep buttons ask for confirmation; a sleeping machine stops answering on the tailnet until someone wakes it.
- **Terminal.** A real terminal on the machine: PowerShell on Windows and your shell on macOS and Linux. Terminals live on the server, so they keep running even if you close the page or the connection drops, and when you come back you get what was on screen. On the phone there is a row with the keys its keyboard lacks (Esc, Tab, Ctrl C, arrows). It uses `@lydell/node-pty`, which ships prebuilt binaries; if it does not load on a machine, the tab says so and the rest of Puente keeps working.
- **Screen.** The machine's screen with mouse and keyboard, inside Puente. It is the real session that is open, not a new one, and disconnecting does not lock it. Puente captures nothing: it connects to a VNC server on the machine itself (UltraVNC installed as a service on Windows, "Screen Sharing" on macOS) and relays it over its own connection, so that server can stay closed to everything except the machine itself. Because it runs as a service, on Windows it also reaches the sign-in screen and the administrator prompts. There are buttons for Ctrl Alt Delete and, on the phone, for the keyboard and the keys it lacks. If no VNC server is listening, the tab explains what to turn on.
- **Files.** Browse the folders, download files, upload files (by dragging them or with the button) and create folders. Uploads are written to disk as they arrive and never overwrite a file that already exists: if the name is taken, it is saved as "name (2)".
- **Updating Puente.** In "Status", the "Puente" section says which version is installed and how many new changes there are on GitHub. "Update" does what you would do by hand: `git pull`, `npm install`, `npm run build` and restarting Puente, showing the output as it goes. If a step fails, it does not restart and Puente stays as it was. "Restart Puente" only restarts it. Restarting interrupts the agents that are working and closes the terminals, and it warns you first. It works when Puente runs from the repository (`npm start`, pm2, systemd); the desktop app is updated by installing a new version. What the new Puente says on startup is kept in `~/.puente/reinicio.log`.

### Using another machine from this one

Each machine runs its own Puente, with its agents, its terminal and its screen. If you have more than one on the tailnet (a Mac and a PC, for example), there is no need to open two windows: the machine's name, at the top of the sidebar, is a selector. It lists your other computers on the tailnet and, when you pick one, its Puente is shown inside the same window, with a bar at the top to go back. This machine's Puente stays loaded underneath, so its agents keep notifying you. The same list is in the "Machine" section and in search.

- Only computers of yours appear (same tailnet user), not phones or devices someone shared with you. A machine that is off, or on without Puente answering, appears but cannot be chosen, and says why.
- For a machine to appear, its Puente has to be open with "Access from your tailnet" turned on.
- There is nothing to configure and no passwords to copy: this machine only asks Tailscale which devices there are, and asks each one whether it answers as Puente. What you see of the other machine is served by that machine itself, at its tailnet address.
- If the other machine uses `PUENTE_TOKEN`, it cannot be shown inside another: open it at its own address.

## Other agents: Hermes and Grok Bot

Puente does not run these agents: it shows whether they are alive and offers what each one actually exposes. They only appear if they are installed on the machine.

**Hermes** (Hermes Agent, by Nous Research) has a command line and a local API server, so from Puente you can:

- See whether its gateway is running, and start, stop or restart it (`hermes gateway start|stop|restart`). Stopping and restarting ask for confirmation.
- Read the gateway's logs (`hermes logs -n 300 gateway`).
- Chat with it, with pasted or attached images if its API server is on. With its API server on, it is a single conversation that continues and the reply is written out as it arrives; the conversation is saved in `~/.puente/external` and looks the same from any device. Without the API server, each message is sent on its own with `hermes -z` and Hermes does not remember the earlier ones.

To turn on the API server, add this to Hermes's `.env` (`%LOCALAPPDATA%\hermes\.env` on Windows, `~/.hermes/.env` on macOS and Linux) and restart the gateway:

```
API_SERVER_ENABLED=true
API_SERVER_KEY=a-long-key-you-make-up
```

Puente reads the key and the port from that same file; there is no need to copy them. It only reads the `.env`: if you configured the API server in `config.yaml`, Puente does not see it. To know whether the gateway is running, Puente trusts its API to answer; without the API it goes by the text of `hermes gateway status`, whose format is not documented, and says "Unknown whether the gateway is running" when it cannot make sense of it.

A running gateway does not guarantee that Hermes can answer: if it has no model configured, it fails on every message and only its log says why. When a message fails, Puente reads the last lines of that log. If the cause is that there is no provider ("No LLM provider configured"), it says so in plain words in the chat, marks Hermes as "no model" in the sidebar and in the Overview, and in "Status" gives the step: run `hermes model` in a terminal on that machine, choose a provider and sign in or paste the key. A person does that; Puente neither sees nor stores those credentials. The notice goes away when Hermes answers a message or when its gateway is started or restarted from Puente. If it fails for some other reason, the chat shows the last error line of its log instead of the generic "something went wrong". Puente does not check Hermes's configuration in advance: it finds out when a message fails.

**Grok Bot** (xAI's desktop app) has no API, no command line and no webhooks. All it offers is a link that opens the app with a message already typed in the box, without sending it. That is why its card only lets you:

- See whether the app is open (by the process name, which xAI does not document).
- Open it on the machine.
- Leave a message typed for it, of up to 1,000 characters, for your main Bot or for the one you indicate by its ID. Sending it is done in the app; from afar, with "Machine → Screen".

## All your machines in one list

Each machine runs its own Puente with its own agents. To see them together, the Puente you have open asks those on your other tailnet computers for a summary of theirs and shows them in the same Overview, in the same groups (needs you, working, ready for review, idle), each with the label of the machine where it runs. In the sidebar they appear under "On \<machine>".

- Only the summary travels: title, project, status and cost. The conversation and the approvals stay on the agent's machine; tapping it opens that machine's Puente, already on that agent, inside the same window.
- An agent on another machine that needs you appears under "Needs you", but it is answered over there: approvals do not travel from one machine to another.
- If a machine is on and its agents do not appear, the Overview says why: its Puente predates this list (it has to be updated there) or it did not answer.
- Machines are discovered through the tailnet. For one that cannot be reached that way, name it at startup: `PUENTE_PEERS="name=http://address:4517"`.

## Agents that name their conversation and start helpers

Besides the channel, each agent (Claude Code or Codex) has four Puente tools:

| Tool | What it does |
| --- | --- |
| `set_title` | Names its conversation as soon as it understands the task, instead of keeping your first message. If you rename it, your name stays |
| `spawn_agent` | Starts another agent in the same project with a task, and leaves it on the board |
| `agent_message` | Writes to an agent it started itself |
| `agents_wait` | Waits for its own to finish and reads what they answered |

The limits are in the server, not in the agent's instructions:

- A helper cannot start helpers: a single level.
- An agent has at most 3 helpers working at once and 8 over its whole conversation; a project, at most 6 agents working at once.
- A helper never inherits the permission mode. A Claude Code one starts in "Ask permission"; you can change it yourself.
- When a Claude Code agent wants to start one, you see it on a card with the full task and you approve it or not. A Codex agent cannot show you cards, so it can only start Claude Code helpers, which ask you before acting.
- A Codex helper edits without asking, so it is only started when you have seen the request on a card.
- An agent only writes to the ones it started, and not while they are waiting for an answer from you. Nobody approves for you.
- Each helper is a normal agent: it has its conversation and its cost, it respects the channel and the file blocking, and you can interrupt it.

## MCP: letting other agents send work to yours

Puente includes an MCP server over HTTP so that Hermes or another agent on the same machine can use your agents. It is off by default; you turn it on with the plug button in the sidebar, which shows the address, the token and the configuration ready to copy.

Tools it offers:

| Tool | What it does |
| --- | --- |
| `list_projects` | Lists the projects |
| `list_agents` | Lists the agents with their status |
| `start_agent` | Starts a Claude Code agent in a project with its first instruction |
| `send_message` | Writes to an agent |
| `get_agent` | Reads its status, its last reply and what it has pending |

What it cannot do, on purpose: approve a permission, answer an agent's question, or change the permission mode. That is only done in the interface. Without that limit, a Telegram message to Hermes could end up approving commands on your machine. Specifically:

- The Claude Code agents it starts always begin in "Ask permission", without inheriting another agent's mode.
- It does not start Codex agents. Codex cannot ask for permission: it edits files and runs commands on its own, so only you create them, in the interface.
- While an agent is waiting for an approval or an answer from you, it does not accept messages over MCP.
- An agent in a mode that acts without asking ("Bypass permissions", "Automatic" in Claude Code, Codex with full access) takes no messages over MCP: nobody would approve what the message makes it do.
- Messages that start with `/` are rejected, because a Claude Code command can carry tools that are already approved.
- In the conversation, what arrived over MCP is marked "Written by another agent, via MCP", and the panel lists the recent calls (also in `~/.puente/mcp.log`).

The server lives at `/mcp` with its own token (`Authorization: Bearer …`, stored in `~/.puente/mcp.json`), because an MCP client is not a browser: it does not carry the cookie or send `Origin`. A request that does carry a foreign `Origin` is rejected.

**Hermes** connects by adding this to its `config.yaml` (open it with `hermes config edit`) and restarting its gateway:

```yaml
mcp_servers:
  puente:
    url: "http://127.0.0.1:4517/mcp"
    headers:
      Authorization: "Bearer <token>"
```

**Grok Bot** cannot be connected the same way. Its Bots run in xAI's cloud and, according to its documentation, cannot reach your machine or your tailnet: "Route traffic through this computer" only routes web traffic and does not open your private network to the Bot; the only thing documented for private networks is on the Enterprise plan. One untested path remains: with "Execution on this computer" set to "Always allow", the Bot runs commands on your PC, and from there it can call Puente with the command the panel shows.

## Notifications on the phone

Puente notifies you when an agent needs you (a permission, a question, a plan), when it finishes and when it stops with an error, even if you have Puente closed on that device. Tapping the notification opens that agent.

1. Open Puente on the phone at your tailnet's HTTPS address.
2. On iPhone and iPad, first add it to the home screen (Share → Add to Home Screen) and open it from that icon; Safari only allows notifications for apps installed that way. On Android the browser is enough.
3. Tap the bell in the sidebar and accept the permission. A test notification arrives right away.

Each device is turned on separately, and one that is showing Puente does not get a notification for what it already has on screen. The message travels encrypted from your machine to the device: the browser's notification service (Apple, Google or Mozilla) delivers it without being able to read it. The keys and the subscribed devices are stored in `~/.puente/push.json`.

## Keeping it always on

With pm2, which works the same on macOS, Linux and Windows:

```bash
npm install -g pm2
pm2 start server/index.mjs --name puente
pm2 save
pm2 startup
```

On Linux with systemd, a user service in `~/.config/systemd/user/puente.service`:

```ini
[Unit]
Description=Puente

[Service]
WorkingDirectory=%h/puente
ExecStart=/usr/bin/env node server/index.mjs
Restart=on-failure

[Install]
WantedBy=default.target
```

Run it as your usual user. The agents use the accounts you set up and that user's file permissions.

## Setting up a Windows PC as the host

Puente can live on a Windows PC that stays on all the time, and be driven from another computer or from the phone. This gets it ready. **Nothing in this section has been run on Windows yet**: the script passed a syntax check, not a real test, so run it first with `-DryRun`.

**1. Install what the script does not install.** Node.js 20 or newer, Git and Tailscale (signed in and with HTTPS enabled on the tailnet). Set up a provider on the PC as described in [Agent accounts](#agent-accounts).

**2. Put Puente on the PC.** Clone the repository and, inside it:

```powershell
npm install
npm run dist     # leaves the app's installer in release\
```

Install the app with that installer. If you would rather not install it, `npm run build` is enough: the script makes Puente run as a server.

**3. Run the script** in a PowerShell console opened as administrator, as the user who is going to use the PC:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1 -DryRun   # says what it would do
powershell -ExecutionPolicy Bypass -File scripts\setup-windows.ps1           # does it
```

Each step first checks the state of the machine and only changes what is missing, so it can be repeated. At the end it lists what is left to sort out by hand.

| Step | What it sets up |
| --- | --- |
| Power | The PC does not sleep or hibernate while plugged in, and does not ask for a password on wake |
| Windows session | No screen saver, no dynamic lock; it warns if a policy locks on inactivity, if Windows does not sign in on its own and if there is no monitor |
| Puente | A "Puente" scheduled task that opens it at sign-in, without administrator privileges, and restarts it if it goes down |
| Tailscale | Unattended mode (it stays connected with nobody signed in) and `tailscale serve --bg 4517` |
| Claude Code | Only checks that it is signed in |
| Remote screen | Installs UltraVNC with winget, registers it as a service, limits it to connections from the PC itself, sets a random password and saves it in Puente; it also blocks port 5900 in the firewall |
| Hermes | Turns on its API server with a new key, registers and restarts its gateway, and installs its screen control |

Options: `-NoScreen`, `-NoHermes`, `-Port`, `-Path`, and `-ConnectHermes`, which turns on Puente's MCP and adds the connection to Hermes's `config.yaml` (if that file already has `mcp_servers`, it does not touch it and tells you what to paste). The earlier Spanish option names (`-Simular`, `-SinPantalla`, `-SinHermes`, `-Puerto`, `-Ruta`, `-ConectarHermes`) still work as aliases.

**4. What has to be done by hand.**

- **Having Windows sign in on its own.** Without this, after a restart (an update, for example) the PC stays at the sign-in screen and Puente does not start. It is set up with [Sysinternals Autologon](https://learn.microsoft.com/sysinternals/downloads/autologon), which asks for your password and stores it encrypted; the script does not touch it. Until it is in place, the "Screen" tab lets you sign in remotely, because UltraVNC runs as a service.
- **If the PC has no monitor.** Windows does not draw the desktop without a display, and both the remote screen and the agents' screen control see black. The simplest fix is a dummy HDMI plug. The alternative is a virtual display; UltraVNC ships one (`winvnc.exe -installdriver`), which we have not tested.
- **Powering on by itself after a power cut.** It is a BIOS option, usually "Restore on AC power loss".
- **Hermes's screen control.** The script installs it (`hermes computer-use install`), but enabling it for all its sessions means adding `computer_use` to its toolsets, with `hermes tools` or `hermes config edit`. Two limits of Hermes, according to its documentation: it cannot handle administrator windows unless it runs as administrator itself, and that toolset is not available through its API server, which is how Puente talks to it. To ask it for something that uses the screen, talk to it over Telegram.
- **Grok Bot.** For it to run commands on the PC, in its app: Settings → Computer → Your computer → "Execution on this computer" → "Always allow". Having it control the screen of your own PC is not documented.

## Language

The interface is available in English and Spanish. The first time, it follows the browser's language; you can change it with the language button in the sidebar, next to the theme button, and the choice is kept in that browser. What the server itself says (errors, notifications, notes to agents) follows the language of the interface that connected last, or can be fixed with the environment variable `PUENTE_LANG` (`en` or `es`).

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PUENTE_PORT` | `4517` | Port |
| `PUENTE_HOST` | `127.0.0.1` | Interface it listens on |
| `PUENTE_TOKEN` | empty | Access token. Required when `PUENTE_HOST` is not loopback: without it Puente does not start. Also a second lock if you share your tailnet |
| `PUENTE_ALLOWED_HOSTS` | empty | Extra host names Puente answers to, separated by commas, exactly as written (for a reverse proxy of your own, for example) |
| `PUENTE_HOME` | `~/.puente` | Where it keeps its state |
| `PUENTE_IDLE_MINUTES` | `30` | Minutes without use before an agent's process is shut down |
| `PUENTE_CLAUDE_BIN` | found automatically | Path to the `claude` executable (Claude Code) if it is not in its usual place |
| `PUENTE_CODEX_BIN` | found automatically | Path to the `codex` executable if it is not in its usual place |
| `PUENTE_HERMES_BIN` | found automatically | Path to the `hermes` executable if it is not in its usual place |
| `PUENTE_AGY_BIN` | found automatically | Path to the `agy` executable (Antigravity CLI) if it is not in its usual place |
| `PUENTE_DRY_RUN` | empty | With `1`, restarting, sleeping and opening links do everything except actually run: they are only noted in the server's output. For testing without consequences |
| `PUENTE_VNC_PORT` | `5900` | Port of this machine's VNC server for the "Screen" tab |
| `PUENTE_UPLOAD_MAX_MB` | `8192` | Maximum size of a file uploaded from "Machine" |
| `PUENTE_PUSH_CONTACT` | `mailto:notifications@example.com` | Contact sent to the notification services; set a `mailto:` of your own if one of them requires it |
| `PUENTE_LANG` | empty | Fixes the language of what the server says, `en` or `es`; when empty, it follows the interface that connected last |

## How it works

The desktop app (`electron/`) is a window onto the same server. The server (`server/`) uses the Claude Agent SDK, which starts one Claude Code process per agent with your usual configuration: `CLAUDE.md`, skills, hooks, MCP servers and permission rules. The interface (`web/`) talks to the server over a WebSocket.

Puente keeps in `~/.puente` the list of workspaces, projects and agents, a copy of each conversation in order to display it, and each project's log (`history/`). The real sessions still live in `~/.claude`, so nothing is lost if you delete an agent from Puente. An unused agent shuts down its process and resumes on its own when you write to it. The folder is created for your user only (mode 700, its files 600, on macOS and Linux), and one left open by an earlier version is narrowed on start; the worktrees inside it are checkouts of your repositories and keep their own modes. Every save of `state.json` and of a channel keeps the version it replaces as `.bak`. If one of those files is there and cannot be read, it is never taken for an empty one: Puente keeps the original as `<name>.corrupt-<date>`, uses the `.bak` when it is good, and tells you in Overview what happened.

The cost shown is the one Claude Code reports for the session. On a subscription plan it is the equivalent at API prices, not a separate charge.

## Security

Whoever opens Puente can run commands on that machine as your user: through the agents and, directly, with the terminal and the files in "Machine". That is why:

- **The names it answers to.** Only `localhost`, the machine's own name, the exact name and the addresses Tailscale gives this machine, and the hosts you list in `PUENTE_ALLOWED_HOSTS`. Not any name that ends in `.ts.net`: that is every tailnet there is. Puente asks Tailscale who this machine is and asks again when a name that could be its own is not recognised, so starting Puente before Tailscale needs no restart; until Tailscale has answered, tailnet names are refused.
- **The pages it takes orders from.** Only the page it served itself: on the console's socket, on the screen's socket and on every request that changes something, the page's origin has to be the same host and port the request was addressed to. A page on someone else's tailnet, or another web app on another port of this same machine, is refused. In development the page comes from Vite on port 5173, and that one origin is allowed only when the server was started by `npm run dev`.
- **Listening beyond this machine needs a token.** With `PUENTE_HOST` set to anything but loopback and no `PUENTE_TOKEN`, Puente does not start.
- **A malformed request is answered, not obeyed and not fatal.** A request line that is not a URL, a path that is not valid encoding or a body that is not JSON gets a 400, and the server keeps running.
- **Its folder is yours alone.** `~/.puente` holds your conversations, the MCP token and, if you saved it, the screen's password: it is readable by your user only.
- Do not publish it to the internet. Tailscale Funnel is not for this.
- Any device on your tailnet that can reach this machine can open Puente. If you share the tailnet with other people, restrict access with Tailscale ACLs or set `PUENTE_TOKEN`.
- Puente only lets itself be shown inside another page if that page is another Puente on your same tailnet or the desktop app of whoever is looking at it. An arbitrary page cannot frame it to steal your clicks.
- The "Screen" tab only connects to the VNC server on the machine itself, never to another address. If you save its password so that you do not have to type it on each device, it is kept in `~/.puente/screen.json`; an account's user name and password (what macOS asks for) are never saved.
- Restarting and sleeping the machine only run after a confirmation that carries the machine's name.
- The "Bypass permissions" mode asks for confirmation and is never inherited by new agents.
- **A folder's own configuration waits for your yes.** A repository can bring hooks and MCP servers that run programs the moment an agent starts, before any permission card. When you add or clone a folder, Puente asks whether you trust it. Until you do, Claude Code starts without the folder's `CLAUDE.md`, settings, hooks and MCP servers, and Antigravity, which cannot leave them out, does not start. Codex does not run the hooks of a folder it does not trust. Folders you create in Puente, and those you already had before Puente asked, count as trusted. Trust is given only in the interface.
- Trusting a folder is about what it runs by itself. An agent still reads its files, and a file can try to talk it into something: with code you do not know, keep the agent in "Ask permission" and read what you approve.
- **Images in an answer are links.** Loading one from another server would hand that server whatever its address carries, so the page only loads images from Puente itself.

## Development

```bash
npm run dev
```

Starts the server with reload and Vite at `http://localhost:5173`. `npm run icons` redraws the icons from the brand mark.

Texts in the code are written in English with `t('…')` and their Spanish lives in `web/src/i18n/es/` and `server/i18n/`; `npm run i18n` checks that every text has its Spanish and that no Spanish is written directly in the code. `npm test` runs the tests. `npm run test:coverage` measures the modules that guard access, saved state and held files (`server/access.mjs`, `safefile.mjs`, `store.mjs`, `channel.mjs`, `guard.mjs`, `codex-guard.mjs`) and the AI Micro, and fails below 80% of lines or 75% of branches; `npm run test:mutation` changes that code a piece at a time and fails if fewer than 70% of the changes are caught. Each scenario in `docs/*.feature` has a test with the same name in `test/`. The tests need no account: Codex runs against a local stand-in for its model, and Antigravity is stood in for by a program that speaks its protocol (`test/helpers/`). `npm run test:fast` runs only what needs no server, in about a second. The same checks run on GitHub Actions on macOS, Linux and Windows (`.github/workflows/ci.yml`).

## Credits

- Interface design following [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), CC BY 4.0.
- Welcome illustration built with the [Stageshow](https://github.com/benjitaylor/skills/tree/main/stageshow) kit by Benji Taylor, MIT. The kit is copied into `web/src/stageshow` with its license.
- Effects from [Libraries.dev](https://libraries.dev) by Jakub Antalik, MIT. Each library is used in one place only, and all of them follow Puente's theme and the reduced-motion preference:

  | Library | Where it is in Puente |
  | --- | --- |
  | `thinking-orbs` | The "thinking" and loading orb, across the whole app; each agent's takes the color of its face |
  | `border-beam` | The breathing border on the card of a permission or a question that is waiting for you, and the line that runs around the Hermes box while it answers |
  | `voice-glow` | The glow at the foot of the message box rises with the text. While the agent thinks or uses a tool, Puente concentrates the glow into a beam that sweeps from side to side. Codex uses the library's pixel style |
  | `metal-fx` | The metal ring on the send button when there is something to send; it gives under the cursor |
  | `liquid-gooey` | The liquid marker on the tabs (Machine, Hermes, history, add project) |
  | `bot-avatars` | Each agent's face, and those of Hermes and Grok Bot |
  | `img-fx` | The mosaic while the remote screen connects |
  | `voice-ring` | The ring while another machine's Puente opens |
  | `distortion-waves` | The wave that reveals the other machine's Puente when it finishes loading |

  The wrappers are in `web/src/fx.tsx`. Puente does not use the microphone: `voice-glow` and `voice-ring` move with the agent's activity, not with a voice.

- **Each agent's face** is drawn at random when the agent is created and never changes: shape (18), color, eyes or mouth, plush or plastic, hair length and curl, hat (beret, beanie, party cone or crown), glasses, headphones and bow tie, with its color. Within a project, repeating a shape is avoided while free ones remain. What the agent is doing shows in how it moves: it bounces while it works, bounces more often if it is waiting for you, falls asleep if it stopped with an error; and a mark next to the face says whether it is asking you something (`?`), whether it failed (`!`) or whether it finished (`✓`). The draw is in `server/avatars.mjs`. Agents that did not have one of these faces get one the first time this version starts.

- [Third-party notices](THIRD_PARTY_NOTICES.md).

## License

Puente's code is published under the [MIT license](LICENSE). Third-party components keep their own: the summary is in the [third-party notices](THIRD_PARTY_NOTICES.md) and, at build time, `dist/THIRD_PARTY_LICENSES.txt` gathers the license text of every package that goes into the app.

Puente is an independent project. It is not affiliated with Anthropic, OpenAI or Google, nor endorsed by them. Claude and Claude Code are trademarks of Anthropic; Codex and ChatGPT, of OpenAI; Antigravity and Gemini, of Google. Each person uses those services with their own account and under each provider's terms.

## Cloud-synced folders

If a project lives in a folder that iCloud, Dropbox or similar services sync and leave "online only", git and development tools can take minutes to read files. Puente does not hang because of that: its git queries have a time limit and do not pile up, but the project will appear without a branch or a change count. To work smoothly, keep your repos in a folder that is not synced.
