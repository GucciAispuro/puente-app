# Third-party notices

Puente's own code is published under the [MIT licence](LICENSE). This file documents
the external components. The exact versions of the dependencies are in
[package-lock.json](package-lock.json), and the build generates
`dist/THIRD_PARTY_LICENSES.txt` with the licence text of every package that goes into
the web bundle or that the server loads.

Puente 1.0 runs on your machine. Each agent uses its own provider account.
The MIT licence for Puente does not include model access or usage credits.

| Component | Licence or terms |
| --- | --- |
| Stageshow, Benji Taylor | MIT. [Licence](web/src/stageshow/LICENSE) · [The kit's notices](web/src/stageshow/NOTICE.md) |
| unslop visual reference, Damir Sokolovsky | CC BY 4.0. [Project and attribution](https://github.com/heydamir/unslop) |
| Libraries.dev, Jakub Antalik | MIT for the npm dependencies `bot-avatars` (the agents' avatars), `thinking-orbs`, `border-beam`, `voice-glow`, `metal-fx`, `liquid-gooey`, `img-fx`, `voice-ring` and `distortion-waves`. Puente uses the published packages and includes no Libraries Pro content. [Libraries.dev MIT licence](https://libraries.dev/terms#open-source-license) |
| noVNC | MPL-2.0. Version 1.7.0 is used unmodified in the screen client. Its exact source code and notices are in the [noVNC 1.7.0 distribution](https://github.com/novnc/noVNC/tree/v1.7.0) and in the [published package](https://www.npmjs.com/package/@novnc/novnc/v/1.7.0). |
| Geist and Geist Mono, Vercel | SIL Open Font License 1.1. [Geist's licence](https://github.com/vercel/geist-font/blob/main/OFL.txt) |
| Chakra Petch, The Chakra Petch Project Authors | SIL Open Font License 1.1. The 600 weight is included for the app's name. [Licence](web/src/fonts/OFL.txt) |
| React, Three.js and Electron | MIT. Electron also includes Chromium and its notices in `LICENSES.chromium.html`. |
| Codex SDK and `@openai/codex` | Apache-2.0. [Codex's licence](https://github.com/openai/codex/blob/main/LICENSE). Notice from its [NOTICE](https://github.com/openai/codex/blob/main/NOTICE) file: OpenAI Codex, Copyright 2025 OpenAI; it includes code derived from Ratatui, under the MIT licence, Copyright (c) 2016-2022 Florian Dehau and Copyright (c) 2023-2025 The Ratatui Developers. On macOS the installer leaves the Codex executable out and uses the one the person has installed. |
| Claude Agent SDK | Not open source: © Anthropic PBC, with use subject to its [terms](https://code.claude.com/docs/en/legal-and-compliance). It is an npm dependency; this repository does not contain its code. The installer includes the SDK library and leaves the Claude Code executable out: Puente uses, unmodified, the one the person has installed. [Official package](https://github.com/anthropics/claude-agent-sdk-typescript) |
| Google Antigravity | Puente talks over ACP to the person's local installation. Google keeps the terms of its CLI and of the account. [Antigravity's terms](https://antigravity.google/terms/) |

Provider names identify integrations with their products. Puente is not affiliated with
Anthropic, OpenAI or Google, nor endorsed by them.
