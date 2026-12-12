// Spanish, keyed by the English text in the code. One file per area in ./es.
import agent from './es/agent';
import chat from './es/chat';
import panels from './es/panels';
import shell from './es/shell';
import boards from './es/boards';
import scene from './es/scene';

export const es: Record<string, string> = { ...agent, ...chat, ...panels, ...shell, ...boards, ...scene };
