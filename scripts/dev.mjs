// Runs the server (restarting on changes) and Vite side by side.
import { spawn } from 'node:child_process';

const run = (cmd, args, env = {}) => spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });
// In development the page is served by Vite, on its own port: the server is told that this one origin is its console too.
const procs = [run('node', ['--watch-path=server', 'server/index.mjs'], { PUENTE_DEV_ORIGIN: 'http://localhost:5173' }), run('npx', ['vite', '--strictPort'])];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', stop));
