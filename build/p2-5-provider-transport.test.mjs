import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const source = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
const providers = { dbx: 'Dropbox', od: 'OneDrive' };
const urls = {
  dbx: 'https://api.dropboxapi.com/2/files/get_metadata',
  od: 'https://graph.microsoft.com/v1.0/me/drive/special/approot:/fixture.json:?$select=eTag,lastModifiedDateTime',
};
const date = '2026-12-25T00:00:00Z';
const ok = {
  dbx: { '.tag': 'file', rev: 'dbx-r', server_modified: date },
  od: { eTag: 'od-r', lastModifiedDateTime: date },
};
const response = (status, body, after) => new Response(JSON.stringify(body), {
  status, headers: after === undefined ? {} : { 'Retry-After': after },
});

function fixture(replies, changeSharedDelay) {
  let time = 1000;
  const U = {}, calls = [], delays = [], remaining = {};
  for (const id of Object.keys(providers)) remaining[id] = [...(replies[id] || [])];
  const vm = createContext({
    window: { Ultima: U }, URL,
    Date: { now: () => time },
    setTimeout(resolve, ms) { delays.push(ms); time += ms; queueMicrotask(resolve); },
    async fetch(url, init) {
      const id = Object.keys(urls).find(key => urls[key] === url);
      assert.ok(id, 'fetch must match a synthetic fixture endpoint');
      calls.push([id, init.headers.Authorization]);
      assert.ok(remaining[id].length, 'fixture must supply each response');
      const next = remaining[id].shift();
      if (next instanceof Error) throw next;
      return next;
    },
  });
  const evaluate = name => runInContext(source(name), vm, { filename: name + '.js' });
  evaluate('remotes');
  if (changeSharedDelay) U.remoteTransport.retryAfter = changeSharedDelay;
  for (const [id, key] of [['dbx', 'dbxAuth'], ['od', 'odAuth']]) {
    U[key] = { token: async force => `${id}-${force ? 'renewed' : 'initial'}` };
  }
  evaluate('file-size-policy');
  evaluate('dropbox');
  evaluate('onedrive');
  return { calls, delays, read: id => U.session.get(id).api.meta('/fixture.json') };
}

for (const [id, provider] of Object.entries(providers)) {
  test(`${provider}: retries once with a fresh token on 401; metadata shape is unchanged`, async () => {
    const f = fixture({ [id]: [response(401, {}), response(200, ok[id])] });
    const result = await f.read(id);
    assert.equal(result.rev, `${id}-r`);
    assert.equal(result.modified, date);
    assert.deepEqual(f.calls, [[id, `Bearer ${id}-initial`], [id, `Bearer ${id}-renewed`]]);
    assert.deepEqual(f.delays, []);
    const denied = fixture({ [id]: [response(401, {}), response(401, {})] });
    await assert.rejects(denied.read(id), { kind: 'auth', message: `${provider} sign-in expired` });
    assert.equal(denied.calls.length, 2);
  });

  test(`${provider}: keeps default, explicit, and refused retry waits`, async () => {
    for (const [header, delay] of [[undefined, 5000], ['2', 2000], ['0', 5000], ['60', 60000]]) {
      const f = fixture({ [id]: [response(429, {}, header), response(200, ok[id])] });
      await f.read(id);
      assert.deepEqual(f.delays, [delay]);
      assert.deepEqual(f.calls, [[id, `Bearer ${id}-initial`], [id, `Bearer ${id}-renewed`]]);
    }
    const refused = fixture({ [id]: [response(429, {}, '61')] });
    await assert.rejects(refused.read(id), { kind: 'limit', message: `${provider} asked to slow down` });
    assert.equal(refused.calls.length, 1);
    assert.deepEqual(refused.delays, []);
    const exhausted = fixture({ [id]: Array.from({ length: 4 }, () => response(429, {}, '1')) });
    await assert.rejects(exhausted.read(id), { kind: 'limit', message: `${provider} asked to slow down` });
    assert.equal(exhausted.calls.length, 4);
    assert.deepEqual(exhausted.delays, [1000, 1000, 1000, 1000]);
  });

  test(`${provider}: preserves permission and network errors`, async () => {
    const scope = id === 'dbx' ? response(401, 'missing_scope') : response(403, {});
    const denied = fixture({ [id]: [scope] });
    await assert.rejects(denied.read(id), { kind: 'scope', message: `The ${provider} app has no permission for files` });
    assert.equal(denied.calls.length, 1);
    const offline = fixture({ [id]: [new Error('fixture offline')] });
    await assert.rejects(offline.read(id), { kind: 'network', message: 'No connection' });
    assert.equal(offline.calls.length, 1);
  });
}

test('provider-specific 409 write throttle and 503 throttle keep separate policies', async () => {
  const f = fixture({
    dbx: [response(409, 'too_many_write_operations'), response(200, ok.dbx), response(503, {}, '2')],
    od: [response(503, {}, '3'), response(200, ok.od), response(409, 'too_many_write_operations')],
  });
  await f.read('dbx');
  await f.read('od');
  assert.deepEqual(f.delays, [1000, 3000]);
  await assert.rejects(f.read('dbx'), { kind: 'server', message: 'Dropbox error 503' });
  await assert.rejects(f.read('od'), { kind: 'conflict' });
  assert.deepEqual(f.delays, [1000, 3000]);
});

test('one test-only Retry-After reader change reaches both real adapters', async () => {
  const delaysRead = [];
  const f = fixture({
    dbx: [response(429, {}, '4'), response(200, ok.dbx)],
    od: [response(429, {}, '4'), response(200, ok.od)],
  }, r => { delaysRead.push(r.headers.get('Retry-After')); return 7; });
  await f.read('dbx');
  await f.read('od');
  assert.deepEqual(delaysRead, ['4', '4']);
  assert.deepEqual(f.delays, [7000, 7000]);
});
