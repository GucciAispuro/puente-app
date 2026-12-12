// The AI Micro's protocol (a Codex Micro clone, firmware "ai-micro-idf-nimble").
//
// The keyboard speaks JSON-RPC over a vendor HID channel (usage page 0xFF00,
// report 6). Each report carries: 0x02, the length, and up to 61 bytes of JSON.
// Over USB the output report is 63 bytes; over Bluetooth, 64 with the 6 in front.
//
// What this clone expects, checked with micro_probe.py:
// - Commands in the full form: {"method","params","id"}. It rejects the short form
//   {"m","p"} that FreeMicro uses with "Method not found".
// - Messages that end in "\n". It also accepts "\r\n".

const OPCODE = 0x02;
const REPORT_ID = 0x06;
const BODY = 63;
const CHUNK = 61;
const MAX_BUFFER = 8192;

/**
 * The only things Puente asks of the keyboard. The firmware also accepts commands
 * that restart it in bootloader mode (sys.bootloader) or write to its storage
 * (fs.*): those never leave from here.
 */
export const ALLOWED_METHODS = new Set(['device.status', 'sys.version', 'v.oai.thstatus']);

/** The JSON of a command, ready to be split into reports. */
export function encodeRequest(method, params, id) {
  if (!ALLOWED_METHODS.has(method)) throw new Error(`Command not allowed for the micro: ${method || '(empty)'}`);
  return Buffer.from(JSON.stringify({ method, params: params ?? {}, id }) + '\n', 'utf8');
}

/** Splits a message into the reports the keyboard expects for that transport. */
export function frame(payload, transport) {
  if (transport !== 'usb' && transport !== 'ble') throw new Error(`Unknown transport: ${transport}`);
  const out = [];
  for (let i = 0; i < payload.length; i += CHUNK) {
    const chunk = payload.subarray(i, i + CHUNK);
    const body = Buffer.alloc(BODY);
    body[0] = OPCODE;
    body[1] = chunk.length;
    chunk.copy(body, 2);
    out.push(transport === 'ble' ? Buffer.concat([Buffer.from([REPORT_ID]), body]) : body);
  }
  return out;
}

/** Builds whole messages from the reports that arrive from the keyboard. */
export class Decoder {
  #buf = '';

  /** Takes a report and returns the messages it completed. */
  feed(report) {
    const start = report[0] === REPORT_ID && report[1] === OPCODE ? 1 : 0;
    if (report.length < start + 2 || report[start] !== OPCODE) return [];
    const len = Math.min(report[start + 1], report.length - start - 2);
    const text = report.subarray(start + 2, start + 2 + len).toString('utf8');
    // The firmware starts every event with {"method": whatever was left half-read before it is lost.
    if (text.startsWith('{"method"')) this.#buf = '';
    this.#buf += text;
    if (this.#buf.length > MAX_BUFFER) this.#buf = this.#buf.slice(-MAX_BUFFER);
    const lines = this.#buf.split('\n');
    this.#buf = lines.pop();
    const out = [];
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '').trim();
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg && typeof msg === 'object' && !Array.isArray(msg)) out.push(msg);
      } catch {
        // A broken line does not stop the others.
      }
    }
    return out;
  }

  /** How many characters are waiting for an end of line. */
  pending() {
    return this.#buf.length;
  }
}
