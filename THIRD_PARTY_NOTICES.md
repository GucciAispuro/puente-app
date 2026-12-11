# Avisos de terceros

El código propio de Puente se publica bajo la [licencia MIT](LICENSE). Este archivo
documenta los componentes externos. Las versiones exactas de las dependencias están en
[package-lock.json](package-lock.json), y al compilar se genera
`dist/THIRD_PARTY_LICENSES.txt` con el texto de la licencia de cada paquete que va en el
bundle web o que carga el servidor.

| Componente | Licencia o condiciones |
| --- | --- |
| Stageshow, Benji Taylor | MIT. [Licencia](web/src/stageshow/LICENSE) · [Avisos del kit](web/src/stageshow/NOTICE.md) |
| Referencia visual unslop, Damir Sokolovsky | CC BY 4.0. [Proyecto y atribución](https://github.com/heydamir/unslop) |
| Libraries.dev, Jakub Antalik | MIT para las dependencias de npm `bot-avatars` (los avatares de los agentes), `thinking-orbs`, `border-beam`, `voice-glow`, `metal-fx`, `liquid-gooey`, `img-fx`, `voice-ring` y `distortion-waves`. Puente usa los paquetes publicados y no incluye contenido de Libraries Pro. [Licencia MIT de Libraries.dev](https://libraries.dev/terms#open-source-license) |
| noVNC | MPL-2.0. Se usa la versión 1.7.0 sin modificaciones en el cliente de pantalla. Su código fuente exacto y sus avisos están en la [distribución de noVNC 1.7.0](https://github.com/novnc/noVNC/tree/v1.7.0) y en el [paquete publicado](https://www.npmjs.com/package/@novnc/novnc/v/1.7.0). |
| Geist y Geist Mono, Vercel | SIL Open Font License 1.1. [Licencia de Geist](https://github.com/vercel/geist-font/blob/main/OFL.txt) |
| React, Three.js y Electron | MIT. Electron incluye además Chromium y sus avisos en `LICENSES.chromium.html`. |
| Codex SDK y `@openai/codex` | Apache-2.0. [Licencia de Codex](https://github.com/openai/codex/blob/main/LICENSE). Aviso de su archivo [NOTICE](https://github.com/openai/codex/blob/main/NOTICE): OpenAI Codex, Copyright 2025 OpenAI; incluye código derivado de Ratatui, con licencia MIT, Copyright (c) 2016-2022 Florian Dehau y Copyright (c) 2023-2025 The Ratatui Developers. En macOS el instalador deja fuera el ejecutable de Codex y usa el que la persona tiene instalado. |
| Claude Agent SDK | No es código abierto: © Anthropic PBC, con uso sujeto a sus [condiciones](https://code.claude.com/docs/en/legal-and-compliance). Es una dependencia de npm; este repositorio no contiene su código. El instalador incluye la librería del SDK y deja fuera el ejecutable de Claude Code: Puente usa, sin modificarlo, el que la persona tiene instalado. [Paquete oficial](https://github.com/anthropics/claude-agent-sdk-typescript) |
| Google Antigravity | Puente habla por ACP con la instalación local de la persona. Google mantiene las condiciones de su CLI y de la cuenta. [Condiciones de Antigravity](https://antigravity.google/terms/) |

Los nombres de proveedores identifican integraciones con sus productos. Puente no está
afiliado a Anthropic, OpenAI ni Google, ni cuenta con su respaldo.
