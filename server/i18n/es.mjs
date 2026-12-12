// Spanish, keyed by the English text in the code. One file per area.
import core from './es-core.mjs';
import engines from './es-engines.mjs';
import services from './es-services.mjs';
import micro from './es-micro.mjs';

export const es = { ...core, ...engines, ...services, ...micro };
