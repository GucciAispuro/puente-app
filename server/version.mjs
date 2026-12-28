import { createRequire } from 'node:module';

// The desktop package and the standalone server ship the same manifest.
export const VERSION = createRequire(import.meta.url)('../package.json').version;
