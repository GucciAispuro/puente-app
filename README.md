# Puente

[Leer en español](docs/README.es.md)

**A self-hosted console for your coding agents: run Claude Code, Codex and Antigravity side by side on your own machine, and drive them from any device on your tailnet.**

<!-- TODO: add a screenshot or short GIF of the console here (docs/screenshot.png). Use a demo workspace with no personal data. -->

## What it does

- **Three engines, one console.** Claude Code (through the Claude Agent SDK), Codex (through the Codex SDK) and Antigravity (through the Agent Client Protocol) all live behind the same chat, permission cards, history and usage dashboard.
- **Switch an agent's engine mid-conversation.** Ran out of quota on one provider? Pick another engine in the composer and the conversation continues in the same agent: Puente hands the new engine a summary of what was said and done. Going back to an engine resumes its own session.
- **Many agents on one repo, without collisions.** Each project has a channel where agents claim the files they are about to touch. Puente rejects overlapping claims and blocks Claude Code edits to files another agent holds. Agents can also spawn helpers (with server-enforced limits) or run in their own git worktrees.
- **Permissions in the UI.** Every edit or command that needs approval shows up as a card with its diff or command: allow, always allow, or reject with a note. Questions and plans are answered the same way.
- **Self-hosted and tailnet-only.** The server listens on `127.0.0.1`; you expose it to your own devices with Tailscale Serve. Nothing goes through a third-party relay.
- **Phone-friendly.** A mobile layout built for thumbs, installable as a PWA, with encrypted Web Push notifications when an agent needs you, finishes or stops.
- **Multi-machine fleet overview.** Run Puente on several computers and see every machine's agents in one overview. Opening one shows that machine's own Puente in a frame.
- **The machine itself.** CPU, memory and processes, a real terminal that survives disconnects, a file browser with uploads, and the live screen over VNC (proxied through Puente to a VNC server on the same machine).
- **3D office.** The same agents as characters in a Three.js office, one room per project; you can tell who is working, thinking, waiting or stuck at a glance.
- **MCP server.** Other agents on the machine can start your agents and send them work over MCP, but can never approve anything on your behalf.
- **Even Realities glasses endpoint.** An OpenAI-compatible `/v1/chat/completions` endpoint, behind its own Bearer token and off by default, so you can talk to a Puente agent from the glasses.
- **Usage dashboard** with tokens and cost per model, project and agent.

## Quick start

```bash
git clone https://github.com/GucciAispuro/puente-app.git
cd puente-app
npm install
npm run build
npm start
```

Open `http://localhost:4517`. To reach it from your phone and other computers, publish it on your tailnet (also available as a button in the sidebar):

```bash
tailscale serve --bg 4517
```

It is then served over HTTPS at `https://<machine>.<your-tailnet>.ts.net`. HTTPS is also what makes push notifications work on phones.

### Desktop app

```bash
npm install
npm run dist
```

This produces the installer for your platform in `release/` (macOS, Windows NSIS or Linux AppImage). The app embeds the server and keeps running in the menu bar or tray after you close the window, so agents keep working. It is not code-signed. Use `npm run app` to try it without packaging. Run either the app or `npm start`, not both: they share the port and the data.

### Development

```bash
npm run dev        # server with reload + Vite on http://localhost:5173
npm run typecheck  # tsc --noEmit
npm test           # boots the server and checks the origin protection
```

## Requirements

- **Node.js 20+**
- At least one agent provider configured on the host machine:

| Engine | Account | Setup |
| --- | --- | --- |
| Claude Code | Anthropic API, pay-as-you-go | Install [Claude Code](https://code.claude.com/docs/en/setup) and set `ANTHROPIC_API_KEY` in the environment that starts Puente. |
| Codex | ChatGPT account with Codex access | Install the Codex CLI and run `codex login` (from source, `npx codex login` works). |
| Antigravity | Google account with Antigravity access | Install the Antigravity CLI and run `agy login`. |

**Why an API key for Claude?** Puente drives Claude Code through the Claude Agent SDK. Anthropic requires third-party products built on the SDK to authenticate with an API key unless they have explicit approval to offer Claude.ai login or route consumer subscriptions ([policy](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use)). Codex and Antigravity keep their own credentials; Puente only reads whether you are signed in.

- **Tailscale**, if you want to use it from other devices.
- Optional: a VNC server on the same machine for the screen tab (Screen Sharing on macOS, UltraVNC on Windows, x11vnc or wayvnc on Linux).

## Configuration

All settings are environment variables read when the server starts.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PUENTE_PORT` | `4517` | Port to listen on (`PORT` also works). |
| `PUENTE_HOST` | `127.0.0.1` | Interface to listen on. Leave it on loopback and use Tailscale Serve. |
| `PUENTE_TOKEN` | empty | Access token. When set, open `/?token=...` once per device to get a cookie. Recommended if you listen on anything other than loopback. |
| `PUENTE_ALLOWED_HOSTS` | empty | Extra `Host` names to accept, comma-separated. |
| `PUENTE_ALLOWED_ORIGINS` | empty | Extra origins (`https://host:port`) allowed to make state-changing requests and open WebSockets, comma-separated. By default only Puente's own page is allowed. |
| `PUENTE_PEERS` | empty | Machines the tailnet does not discover on its own, as `name=http://address:4517`, comma-separated. |
| `PUENTE_HOME` | `~/.puente` | Where state, transcripts and settings are stored. |
| `PUENTE_IDLE_MINUTES` | `30` | Idle minutes before an agent's process is shut down (it resumes when you write to it). |
| `PUENTE_CLAUDE_BIN` | auto | Path to the `claude` executable. |
| `PUENTE_CODEX_BIN` | auto | Path to the `codex` executable. |
| `PUENTE_AGY_BIN` | auto | Path to the `agy` (Antigravity CLI) executable. |
| `PUENTE_HERMES_BIN` | auto | Path to the `hermes` executable (optional Hermes Agent integration). |
| `PUENTE_VNC_PORT` | `5900` | Port of the local VNC server for the screen tab. |
| `PUENTE_UPLOAD_MAX_MB` | `8192` | Max size of a file uploaded from the file browser. |
| `PUENTE_PUSH_CONTACT` | `mailto:notifications@example.com` | Contact sent to Web Push services. |
| `PUENTE_DRY_RUN` | empty | With `1`, restart, sleep and open-on-host only log what they would do. |
| `ANTHROPIC_API_KEY` | empty | Required for Claude Code agents (see above). |

## Security

Anyone who can open Puente can run commands on the host as your user: through the agents, and directly through the terminal and file browser. Treat access to Puente as shell access.

- **There is no login by default.** Access control is the network: the server binds to `127.0.0.1` and you publish it only to your tailnet with Tailscale Serve. If you share your tailnet with other people, restrict who can reach the machine with Tailscale ACLs, or set `PUENTE_TOKEN`.
- **Never expose it to the internet.** Do not use Tailscale Funnel or a public reverse proxy for Puente.
- **Host check.** Requests are answered only for `localhost`, the machine's own names, tailnet addresses and names, and anything in `PUENTE_ALLOWED_HOSTS`. This blocks DNS-rebinding attacks.
- **Origin check.** State-changing API requests and every WebSocket (agents, terminal, screen) must come from Puente's own page: the `Origin` has to match the exact host and port the request was sent to (for example `localhost:4517`, `127.0.0.1:4517` or the machine's MagicDNS name served by Tailscale Serve). Another web app on `localhost:3000`, or another device's `*.ts.net` page, gets a 403. Add trusted extra origins with `PUENTE_ALLOWED_ORIGINS`. The fleet overview does not need this: the server polls the other machines itself, and each one opens in a frame at its own address.
- **Framing.** Pages may be framed only by Puente itself, the local desktop app and other Puentes on the same tailnet.
- **Token handling.** `/?token=...` sets an HttpOnly, SameSite=Strict cookie and redirects to the same page without the token, so it does not stay in history or leak through `Referer`.
- **Screen password.** A saved VNC password stays in `~/.puente/screen.json` (mode 600). The status endpoint only says whether one is saved. The page fetches it with a same-origin `POST` at the moment it connects. Account credentials, such as a macOS login, are never stored.
- **MCP and glasses endpoints** use their own Bearer tokens, are off until you enable them, and cannot approve permissions or answer agent questions.
- Restart and sleep require a confirmation containing the machine name, and the "no permissions" mode always asks first and is never inherited by new agents.

The full Spanish documentation in [docs/README.es.md](docs/README.es.md) covers every feature in detail: the project channel, crew limits, MCP tools, push setup, running as a service and Windows host preparation.

## License

[MIT](LICENSE). Third-party components keep their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). A build also writes `dist/THIRD_PARTY_LICENSES.txt`.

Puente is an independent project, not affiliated with or endorsed by Anthropic, OpenAI or Google. Claude and Claude Code are trademarks of Anthropic; Codex and ChatGPT of OpenAI; Antigravity and Gemini of Google. You use those services with your own accounts and under each provider's terms.
