#!/usr/bin/env node
// A stand-in for `claude auth status` and `claude auth login`. It keeps what it
// knows in the folder FAKE_CLAUDE_DIR: `signed` exists once a sign-in ended
// well, `runs` grows by one line per `auth login`.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.FAKE_CLAUDE_DIR;
const mode = process.env.FAKE_CLAUDE || 'code';
const [, , group, verb] = process.argv;
const signed = path.join(dir, 'signed');

if (group === 'auth' && verb === 'status') {
  const loggedIn = fs.existsSync(signed);
  console.log(JSON.stringify({ loggedIn, authMethod: loggedIn ? 'claude.ai' : 'none', loginExpiresAt: (loggedIn && process.env.FAKE_CLAUDE_ENDS) || null }, null, 2));
  process.exit(loggedIn ? 0 : 1);
}

if (group === 'auth' && verb === 'login') {
  fs.appendFileSync(path.join(dir, 'runs'), `${process.pid}\n`);
  const n = fs.readFileSync(path.join(dir, 'runs'), 'utf8').trim().split('\n').length;
  process.stdout.write(`Opening browser to sign in…\nIf the browser didn't open, visit:\nhttps://claude.ai/oauth/authorize?fake=${n}\nPaste code here if prompted > `);
  if (mode === 'browser') {
    setTimeout(() => {
      fs.writeFileSync(signed, '');
      process.exit(0);
    }, 150);
  } else {
    let typed = '';
    process.stdin.on('data', (d) => {
      typed += d;
      if (!typed.includes('\n')) return;
      if (typed.trim() === 'good#code') {
        fs.writeFileSync(signed, '');
        console.log('Login successful.');
        process.exit(0);
      }
      console.log("Couldn't log in: That code wasn't accepted. It may be incomplete, expired, already used, or from an earlier sign-in attempt.");
      process.exit(1);
    });
  }
} else if (group !== 'auth') {
  process.exit(2);
}
