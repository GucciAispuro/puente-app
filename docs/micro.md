# AI Micro in Puente

The AI Micro is a clone of the Codex Micro (6 lit keys, 7 action keys, a knob and a
joystick). Puente uses it like this: one key per project, the light says what its agents are
doing, and the rest of the controls drive the agent you have on screen.

It only works on macOS and it is off by default.

## Installing it into the Puente in your Applications folder

```bash
cd puente
git pull
npm install
npm run install:mac
```

`npm run install:mac` builds the micro's helper, builds Puente.app, quits the Puente that is
open, replaces the one in Applications (the previous one is kept at
`~/.puente/Puente-anterior.app`) and opens it. Use it every time there are changes. It quits
Puente, so do it when no agent is in the middle of something.

## Turning it on

1. Build the helper (it needs Xcode's Command Line Tools: `xcode-select --install`):

   ```bash
   npm run micro:build
   ```

   It leaves `build/micro-helper`. `npm run dist` also builds it and puts it inside Puente.app.

2. Assign projects to the keys. Open a project's menu (the three dots in the sidebar) and
   under **AI Micro key** pick key 1 to 6. Key 1 is the top left one. That creates
   `~/.puente/micro.json` and turns the micro on. "Remove from its key" frees it.

   You can also write the file by hand. Without `slots`, the 6 keys take the pinned projects
   first and then the rest. Use the project's id, name or folder; `null` leaves a key empty:

   ```json
   {
     "enabled": true,
     "slots": ["Website", "Shop", "Puente", null, "Docs", "/Users/you/projects/app"],
     "longPressMs": 600,
     "teclas": { "ACT06": "interrupt", "ACT10": "dictate" }
   }
   ```

   `teclas` ("keys" in Spanish; the name of the setting is kept as it is) changes what each
   action key does. The options are: `interrupt`, `approve`, `reject`, `agent` (new agent),
   `worktree` (new agent on its own branch), `compact`, `compose`, `send` (send the message),
   `front`, `dictate`, `overview`, `changes` and `none` (does nothing). The pressed knob is
   called `ENC`. If you press a key that has no function, Puente's console says its name
   (`[micro] key X has no function`).

   Puente reads the file again when it changes: no restart needed.

3. Quit the ChatGPT app. It paints the same LEDs and would fight Puente over them.

4. The first time, macOS asks for two permissions for Puente in System Settings >
   Privacy & Security:
   - **Input Monitoring**, to read the keyboard. Without it nothing works.
   - **Accessibility**, so the microphone key can press fn for you. If dictating does
     nothing, check this one.

   Because Puente.app is not signed, macOS may drop those permissions when you rebuild it:
   if the keys stop responding after `npm run dist`, remove them and grant them again.

It works over a cable or over Bluetooth. Its messages show up in Puente's console with `[micro]`.

## What each control does

| Control | Action |
|---|---|
| Top keys (`AG00` to `AG05`) | Short press: opens the project on its most urgent agent and brings Puente to the front. Long press: new agent in that project. With no agents, it opens the project's board. |
| Each key's light | Breathing amber: it needs you. Red: error. Breathing blue: working. Green: finished and you have not seen it. Dim white: idle. Off: no agents, or an empty key. The most urgent agent wins. |
| Joystick | Up and down: previous and next agent of the same project. Left: the inbox. Right: the agent's changes. |
| Knob | Turn: raises or lowers the agent's effort and says so on screen. Press: sends the message, like Enter. |
| `ACT06` (lightning bolt) | Interrupt the agent. It only does something while the agent is working. |
| `ACT07` (check mark) | Approve the permission you are looking at. |
| `ACT08` (cross) | Deny the permission you are looking at. |
| `ACT09` (two arrows) | New agent in the same project. |
| `ACT10` (microphone) | Puts the cursor in the agent's message and is held like the fn key (the globe key): while you hold it down, the Mac sees fn held down. Dictate with Granola or with whatever you have on that key. |
| `ACT11` (pencil) | Put the cursor in the message box. |
| `ACT12` (gear) | Bring Puente to the front. |

"The agent" is the one the Puente window is showing. If the window is not visible, it is the
last one you opened with the micro.

## Without touching the Mac's keyboard

1. A top key: opens the project.
2. Joystick up or down: picks the agent.
3. Microphone held down: you dictate the message.
4. Knob pressed: you send it.
5. Check mark or cross: you answer the permissions it asks for.

## A sound when an agent finishes

In the sidebar, next to the notifications bell, the speaker button picks the sound: the
macOS one, none, or one of the sounds that come with the Mac (Glass, Hero, Ping, Submarine...).
Picking one plays it so you can hear it. It only works in the desktop app, with notifications
turned on.

## Safety rules

- Approve and deny only work if the Puente window is visible, it is showing the agent, and
  that agent has **a single** pending permission. With zero or two, nothing happens.
- The agent's questions (`AskUserQuestion`) are not answered with a key.
- The micro never gives "always allow".
- Only three commands go out to the keyboard: `device.status`, `sys.version` and
  `v.oai.thstatus`. The firmware also accepts commands that restart it in bootloader mode or
  write to its storage; Puente never sends them (`server/micro/protocol.mjs`).
- Only the desktop app follows the micro. A phone or a browser on the tailnet does not.

## This clone's protocol

Checked against the keyboard (firmware `0.1.60-ai-micro-idf-nimble`, protocol `codex-micro-hid`):

- Vendor HID channel (usage page `0xFF00`), report 6. Each report: `0x02`, the length, up to
  61 bytes of JSON. USB: 63 bytes. Bluetooth: 64, with the 6 in front.
- Commands in the full form: `{"method","params","id"}`. FreeMicro's short form
  (`{"m","p"}`) returns "Method not found".
- The keyboard's messages end in `\n`.
- Events: `v.oai.hid` with `k` (`AG00`..`AG05`, `ACT06`..`ACT12`, `ENC_CW`, `ENC_CC`) and `act`
  (1 down, 0 up, 2 turn); `v.oai.rad` with `a` (0 right, 0.25 down, 0.5 left, 0.75 up)
  and `d` (1 pushed, 0 released). The joystick is digital.
- Lights: `v.oai.thstatus` with `[{id, c, b, e, s}]`. It accepts the effect as text
  (`"solid"`, `"breath"`) or as a number. If the firmware ever asks for numbers, add
  `"efectos": "numbers"` to `micro.json` (`efectos` is "effects" in Spanish; the name of the
  setting is kept as it is).
- The status says it has a buzzer and a touch sensor; they are not used yet.

## Tests

```bash
npm test                 # everything
npm run test:coverage    # coverage of server/micro (thresholds: lines 80, branches 75)
npm run test:mutation    # mutation testing of server/micro (threshold 70)
```

The scenarios are in `docs/micro.feature`; each one has a test with the same name.
The Swift helper has no automated tests: all it does is pass reports along, and it is
tested with the keyboard connected.
