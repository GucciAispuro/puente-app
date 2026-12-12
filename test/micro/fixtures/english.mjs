// Imported first by the tests whose code under test produces translated text
// (server/i18n.mjs reads both variables when it loads): the language is fixed to
// English, and Puente's state goes to a throwaway folder instead of ~/.puente.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.PUENTE_LANG = 'en';
process.env.PUENTE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'puente-test-'));
