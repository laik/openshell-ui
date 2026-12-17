import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { staged, withUploads } from '../server/uploads.ts';

async function multipart(names, destination = '/sandbox', options = {}) {
  const data = new FormData();
  data.set('options', JSON.stringify(options));
  data.set('destination', destination);
  for (const name of names) data.append('files', new Blob(['hello']), name);
  const res = new Response(data);
  const req = Readable.from([Buffer.from(await res.arrayBuffer())]);
  req.headers = Object.fromEntries(res.headers);
  return req;
}

test('only staged files reach create, with private permissions and cleanup on failure', async () => {
  const req = await multipart(['a.txt', '示例.txt'], '/sandbox/src', { upload: '/etc/passwd' });
  let root;
  await assert.rejects(withUploads(req, async options => {
    assert.equal(options[staged].length, 2);
    for (const spec of options[staged]) {
      const [local, remote] = spec.split(':');
      root = path.dirname(local);
      assert.equal(remote, '/sandbox/src/');
      assert.equal(fs.statSync(local).mode & 0o777, 0o600);
      assert.equal(fs.readFileSync(local, 'utf8'), 'hello');
    }
    throw new Error('CLI failed');
  }), /CLI failed/);
  assert.equal(fs.existsSync(root), false);
});

test('invalid file selections never start a sandbox', async () => {
  for (const args of [[[]], [['..']], [['a', 'a']], [['a'], '/a/../b'], [['a'], '/sandbox', { command: 'echo' }], [Array(33).fill('a')]]) {
    let started = false;
    await assert.rejects(withUploads(await multipart(...args), async () => { started = true; }));
    assert.equal(started, false);
  }
});

test('concurrent gateway requests never share tokens or expose refresh credentials', async () => {
  const issuer = 'https://issuer.invalid';
  process.env.OPENSHELL_UI_GATEWAY_ISSUER = issuer;
  process.env.GATEWAY_ENDPOINT = 'https://gateway.invalid';
  const { bindIdentity, cliEnvironment, gatewayName } = await import('../server/identity.ts');
  await Promise.all(['alice', 'bob'].map(async access_token => {
    await Promise.resolve();
    const connection = new EventEmitter();
    bindIdentity({ issuer, bundle: { access_token, refresh_token: 'private' } }, connection);
    await new Promise(resolve => setImmediate(resolve));
    const root = cliEnvironment().XDG_CONFIG_HOME;
    const file = path.join(root, 'openshell', 'gateways', gatewayName, 'oidc_token.json');
    const bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(bundle.access_token, access_token);
    assert.equal(bundle.refresh_token, '');
    connection.emit('close');
    assert.equal(fs.existsSync(root), false);
  }));
  assert.equal(cliEnvironment().XDG_CONFIG_HOME, undefined);
});

test('confidential PKCE validates gateway audience and shares concurrent refreshes', async t => {
  const crypto = await import('node:crypto');
  const os = await import('node:os');
  const issuer = 'https://issuer.invalid';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'console-test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.writeFileSync(path.join(tmp, 'secret'), 'sample');
  Object.assign(process.env, {
    OPENSHELL_UI_OIDC_CLIENT_SECRET_FILE: path.join(tmp, 'secret'),
    OPENSHELL_UI_OIDC_ISSUERS: issuer,
    OPENSHELL_UI_OIDC_CLIENT_ID: 'console',
    OPENSHELL_UI_OIDC_AUDIENCE: 'gateway',
  });
  const { oidcStart, oidcCallback, ensureFresh } = await import('../server/auth.ts');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  function jwt(claims) {
    const data = encode({ alg: 'RS256', kid: 'test' }) + '.' +
      encode({ iss: issuer, sub: 'one', exp: Math.floor(Date.now() / 1000) + 600, ...claims });
    return data + '.' + crypto.sign('sha256', Buffer.from(data), privateKey).toString('base64url');
  }
  let pending, exchanges = 0, audience = 'gateway';
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('openid-configuration')) return Response.json({
      issuer, authorization_endpoint: issuer + '/login', token_endpoint: issuer + '/token', jwks_uri: issuer + '/keys',
    });
    if (url.endsWith('/keys')) return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }] });
    const params = new URLSearchParams(init.body);
    assert.equal(params.get('client_secret'), 'sample');
    if (params.has('code')) {
      assert.equal(crypto.createHash('sha256').update(params.get('code_verifier')).digest('base64url'), pending.get('code_challenge'));
    } else assert.equal(params.get('refresh_token'), 'refresh');
    exchanges++;
    return Response.json({ id_token: jwt({ aud: 'console', nonce: pending.get('nonce') }),
      access_token: jwt({ aud: audience, azp: 'console' }), refresh_token: 'refresh', expires_in: 1 });
  });
  async function login() {
    const flow = await oidcStart(issuer, 'https://app.invalid/callback');
    pending = new URL(flow.url).searchParams;
    return oidcCallback('code', flow.state);
  }
  const session = await login();
  await Promise.all([ensureFresh(session), ensureFresh(session)]);
  assert.equal(exchanges, 2);
  audience = 'wrong';
  await assert.rejects(login(), /audience mismatch/);
});

test('vault refs reject traversal, dot and empty segments (C4 fix)', async () => {
  const { isVaultRef } = await import('../server/refs.ts');
  for (const ok of ['vault://kv/db#password', 'vault://kv/db?kv=2#password', 'vault://kv/a/b/c#password', 'vault://kv-v2/db_1#p']) {
    assert.equal(isVaultRef(ok), true, ok);
  }
  for (const bad of [
    'vault://kv/../etc#x',        // C4: traversal
    'vault://kv/./db#x',          // C4: dot segment
    'vault://kv//db#x',           // C4: empty segment
    'vault://kv/db/#x',           // C4: trailing empty segment
    'vault://kv/db',              // missing #field
    'vault://kv/db#p?kv=2',       // query after field (order-sensitive)
    'http://evil/x#y',            // wrong scheme
  ]) {
    assert.equal(isVaultRef(bad), false, bad);
  }
});

test('provider hcv: references follow the OCB contract (reference.go)', async () => {
  const { isHcvRef, checkHcvValues } = await import('../server/refs.ts');
  for (const ok of [
    'hcv:secret/data/default/opencode/llm#api_key',
    'hcv:secret/data/a#k',
    'hcv:kv-v2/team/data/ns/foo#token',   // multi-segment mount
    'hcv:secret/data/a.b-c/d#k_1',
  ]) {
    assert.equal(isHcvRef(ok), true, ok);
  }
  for (const bad of [
    'hcv:secret/opencode/llm#api_key',    // no /data/
    'hcv:secret/data/../etc#k',           // traversal
    'hcv:secret/data/a//b#k',             // empty segment
    'hcv:secret/data/a#k#j',              // two # (exactly one required)
    'hcv:secret/data/a#',                 // empty key
    'hcv:secret/data/a',                  // missing #key
    'secret/data/a#k',                    // missing hcv: prefix
    'hcv:secret/data/' + 'a'.repeat(4096) + '#k', // over 4096 chars
  ]) {
    assert.equal(isHcvRef(bad), false, bad);
  }
  // non-hcv values pass through unchanged (compatibility)
  checkHcvValues(['GITHUB_TOKEN=ghp_x', 'GITHUB_TOKEN', 'BASE_URL=https://x'], 'credential');
  assert.throws(() => checkHcvValues(['K=hcv:secret/no-data#k'], 'credential'), /hcv reference/);
  assert.throws(() => checkHcvValues(['K=hcv:secret/data/a//b#k'], 'credential'), /hcv reference/);
});
