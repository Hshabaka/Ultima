import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { legacyRoute } from './fixtures/legacy-runtime.mjs';

const modules = ['remotes', 'onedrive-auth', 'file-size-policy', 'onedrive', 'cloudfiles'].map(name => ({
  name, source: readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8')
}));
const profiles = [
  { tid: 'fixture-tenant', oid: 'fixture-profile-a', name: 'Example A', email: 'a@example.test' },
  { sub: 'fixture-profile-b', name: 'Example B', preferred_username: 'b@example.test' }
];
const accessToken = 'fixture-access';
const appFolder = '/v1.0/me/drive/special/approot';

function storage(entries = []) {
  const values = new Map(entries);
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
}

function fixture(profile, { access = accessToken, allowed = true } = {}) {
  const window = { Ultima: { generationRuntime:legacyRoute, devices: { requireAdmission: async () => {}, permit() {}, dispatchGuard() { return Object.assign(async () => {}, {assertScope() {}}); } } } }, graph = [];
  const idToken = `fixture.${Buffer.from(JSON.stringify(profile)).toString('base64url')}.fixture`;
  const context = {
    window, location: { origin: 'https://ultima.test', pathname: '/', search: '?code=fixture-code&state=fixture-state' },
    history: { replaceState() {} }, localStorage: storage(),
    sessionStorage: storage([['ultima.od.pkce', JSON.stringify({ v: 'fixture-verifier', s: 'fixture-state' })]]),
    URL, URLSearchParams, AbortSignal, Headers, TextEncoder, atob,
    async fetch(value, opts) {
      const url = new URL(value);
      if (url.href === 'https://login.microsoftonline.com/common/oauth2/v2.0/token') {
        assert.equal(opts.body.get('grant_type'), 'authorization_code');
        return Response.json({ access_token: access, id_token: idToken });
      }
      assert.equal(url.origin, 'https://graph.microsoft.com');
      const headers = new Headers(opts.headers);
      graph.push({ url: url.href, method: opts.method || 'GET', bearer: headers.get('Authorization') });
      if (!allowed) return Response.json({ error: { code: 'accessDenied' } }, { status: 403 });
      if (url.pathname === appFolder) return Response.json({ id: 'fixture-root' });
      if (url.pathname === '/v1.0/me/drive/items/fixture-root:/Cloud%20files:') return Response.json({}, { status: 404 });
      assert.ok(url.pathname.startsWith(`${appFolder}:/note.json:`));
      return Response.json({ eTag: 'fixture-rev' });
    }
  };
  for (const { name, source } of modules) runInNewContext(source, context, { filename: `${name}.js` });
  return { U: window.Ultima, graph };
}

async function requests(U) {
  assert.equal((await U.od.meta('/note.json')).rev, 'fixture-rev');
  assert.equal((await U.od.upload('/note.json', '{}', 'previous-rev')).rev, 'fixture-rev');
  assert.equal((await U.cloudFiles.list('od')).length, 0);
}

test('D04: OneDrive account labels can vary without changing Graph credentials or targets', async () => {
  const [first, second] = profiles.map(profile => fixture(profile));
  for (const { U, graph } of [first, second]) {
    assert.equal(await U.session.finishLogin(), 'ok');
    await requests(U);
    assert.equal(graph.length, 4);
    assert.ok(graph.every(r => r.bearer === `Bearer ${accessToken}`));
  }
  assert.equal(first.U.session.account('od').name, 'Example A');
  assert.equal(second.U.session.account('od').name, 'Example B');
  assert.equal(first.U.odAuth.identity().id, 'fixture-tenant:fixture-profile-a');
  assert.equal(second.U.odAuth.identity().id, 'sub:fixture-profile-b');
  assert.deepEqual(first.graph, second.graph);
});

test('D04: a displayed OneDrive identity cannot substitute for an absent access token', async () => {
  const { U, graph } = fixture(profiles[0], { access: null });
  assert.equal(await U.session.finishLogin(), 'ok');
  assert.equal(U.session.account('od').name, 'Example A');
  assert.equal(U.odAuth.fresh(), false);
  await assert.rejects(U.od.meta('/note.json'), { kind: 'auth' });
  await assert.rejects(U.od.upload('/note.json', '{}', 'previous-rev'), { kind: 'auth' });
  await assert.rejects(U.cloudFiles.list('od'), { kind: 'auth' });
  assert.deepEqual(graph, []);
});

test('D04: a displayed OneDrive identity cannot override a Graph permission refusal', async () => {
  const { U, graph } = fixture(profiles[0], { allowed: false });
  assert.equal(await U.session.finishLogin(), 'ok');
  assert.equal(U.session.account('od').name, 'Example A');
  await assert.rejects(U.od.meta('/note.json'), { kind: 'scope' });
  await assert.rejects(U.od.upload('/note.json', '{}', 'previous-rev'), { kind: 'scope' });
  await assert.rejects(U.cloudFiles.list('od'), { kind: 'scope' });
  assert.deepEqual(graph.map(r => r.method), ['GET', 'PUT', 'GET']);
  assert.ok(graph.every(r => r.bearer === `Bearer ${accessToken}`));
});
