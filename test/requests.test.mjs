// docs/requests.feature, against a real Puente.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ROOT, send, startPuente, upgrade } from './helpers/puente.mjs';

let puente;
before(async () => {
  puente = await startPuente();
});
after(() => puente?.stop());

const healthy = async (p, headers = {}) => {
  assert.equal(p.alive(), true, `Puente stopped:\n${p.output()}`);
  assert.equal((await send(p.port, { path: '/api/health', headers })).status, 200);
};
const sameSite = (p) => ({ Origin: `http://127.0.0.1:${p.port}` });

test('A path that is not valid percent-encoding gets 400', async () => {
  assert.equal((await send(puente.port, { path: '/%' })).status, 400);
  assert.equal((await send(puente.port, { path: '/assets/%E0%A4%A' })).status, 400);
  await healthy(puente);
});

test('A request line that is not a URL gets 400', async () => {
  assert.equal((await send(puente.port, { path: '//' })).status, 400);
  await healthy(puente);
});

test('A body that is not JSON gets 400', async () => {
  const r = await send(puente.port, { method: 'POST', path: '/api/machine/power', body: '{broken', headers: { 'Content-Type': 'application/json', ...sameSite(puente) } });
  assert.equal(r.status, 400);
  await healthy(puente);
});

test('Malformed requests get an error with a token set, before and after giving it', async () => {
  const p = await startPuente({ env: { PUENTE_TOKEN: 'a-long-token-for-the-test' } });
  const cookie = { Cookie: 'puente_token=a-long-token-for-the-test' };
  try {
    for (const target of ['/%', '//']) {
      const without = (await send(p.port, { path: target })).status;
      assert.ok(without === 400 || without === 401, `${target} without the token: ${without}`);
      assert.equal((await send(p.port, { path: target, headers: cookie })).status, 400);
    }
    // A cookie that is not valid percent-encoding is a wrong token, not a crash.
    assert.equal((await send(p.port, { path: '/api/health', headers: { Cookie: 'puente_token=%' } })).status, 401);
    await healthy(p, cookie);
  } finally {
    await p.stop();
  }
});

test('A malformed path on a socket request is refused', async () => {
  const origin = `http://127.0.0.1:${puente.port}`;
  for (const target of ['//', '/%', '/ws/%', '/elsewhere']) assert.notEqual(await upgrade(puente.port, { path: target, origin }).catch(() => 0), 101, target);
  await healthy(puente);
});

test("A path cannot reach a folder that merely starts like the interface's", { skip: fs.existsSync(path.join(ROOT, 'dist', 'index.html')) ? false : 'the interface is not built' }, async () => {
  const sibling = path.join(ROOT, 'dist-neighbour-test');
  await fsp.mkdir(sibling, { recursive: true });
  await fsp.writeFile(path.join(sibling, 'secret.txt'), 'not the interface');
  try {
    for (const target of ['/../dist-neighbour-test/secret.txt', '/%2e%2e/dist-neighbour-test/secret.txt', '/..%2fdist-neighbour-test/secret.txt']) {
      const r = await send(puente.port, { path: target });
      assert.doesNotMatch(r.body, /not the interface/, target);
    }
  } finally {
    await fsp.rm(sibling, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('The saved screen password is not in the answer to a GET', async () => {
  const origin = sameSite(puente);
  const json = { 'Content-Type': 'application/json' };
  assert.equal((await send(puente.port, { method: 'POST', path: '/api/screen/password', body: JSON.stringify({ password: 'vnc-secret' }), headers: { ...json, ...origin } })).status, 200);
  const seen = await send(puente.port, { path: '/api/screen' });
  assert.equal(seen.status, 200);
  assert.equal(JSON.parse(seen.body).saved, true);
  assert.doesNotMatch(seen.raw, /vnc-secret/);
  // Not to a page from somewhere else, nor to a request that names no page at all.
  assert.equal((await send(puente.port, { method: 'POST', path: '/api/screen/credentials', body: '{}', headers: json })).status, 403);
  assert.equal((await send(puente.port, { method: 'POST', path: '/api/screen/credentials', body: '{}', headers: { ...json, Origin: 'http://localhost:3000' } })).status, 403);
  assert.equal((await send(puente.port, { path: '/api/screen/credentials' })).body.includes('vnc-secret'), false);
  const given = await send(puente.port, { method: 'POST', path: '/api/screen/credentials', body: '{}', headers: { ...json, ...origin } });
  assert.deepEqual(JSON.parse(given.body), { password: 'vnc-secret' });
  // Forgetting it is said the same way.
  await send(puente.port, { method: 'POST', path: '/api/screen/password', body: JSON.stringify({ password: '' }), headers: { ...json, ...origin } });
  assert.equal(JSON.parse((await send(puente.port, { path: '/api/screen' })).body).saved, false);
});

test('The access token does not stay in the address', async () => {
  const p = await startPuente({ env: { PUENTE_TOKEN: 'a-long-token-for-the-test' } });
  try {
    const r = await send(p.port, { path: '/?token=a-long-token-for-the-test&agent=abc' });
    assert.equal(r.status, 302);
    assert.match(r.raw, /set-cookie: puente_token=a-long-token-for-the-test; Path=\/; HttpOnly; SameSite=Strict/i);
    const location = /location: ([^\r\n]+)/i.exec(r.raw)?.[1];
    assert.doesNotMatch(location, /token/);
    assert.match(r.raw, /cache-control: no-store/i);
    assert.match(r.raw, /referrer-policy: no-referrer/i);
    // A wrong token sets nothing.
    const wrong = await send(p.port, { path: '/?token=wrong' });
    assert.equal(wrong.status, 401);
    assert.doesNotMatch(wrong.raw, /set-cookie/i);
  } finally {
    await p.stop();
  }
});
