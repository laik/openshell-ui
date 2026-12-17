import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.OPENSHELL_UI_WEB_ORIGIN = 'https://web.example';
process.env.OPENSHELL_UI_WEB_HOST = 'default--opencode-web.openshell.localhost:8080';
process.env.OPENSHELL_UI_WEB_SANDBOX = 'opencode-web';
process.env.OPENSHELL_UI_WEB_WORKSPACE = 'default';
const { publicLinks, proxyHeaders } = await import('../server/webService.ts');

test('only link the configured protected service', () => {
  const service = {
    sandbox: 'opencode-web', workspace: 'default', service: '', target_port: 4097,
    authorization_mode: 'bearer_passthrough', gateway_url: 'https://default--opencode-web.openshell.localhost:8080/',
  };
  const variants = [{ workspace: 'other' }, { sandbox: 'other' }, { service: 'named' },
    { target_port: 4096 }, { authorization_mode: 'strip' }, { gateway_url: 'https://other/' }];
  const result = publicLinks({ services: [service, ...variants.map(v => ({ ...service, ...v }))] });
  assert.equal(result.services[0].public_url, 'https://web.example/');
  assert.ok(result.services.slice(1).every(s => !s.public_url));
});

test('replace browser credentials and drop spoofed identity headers', () => {
  const headers = proxyHeaders({ headers: {
    host: 'browser', authorization: 'Bearer incoming', cookie: 'session=private',
    'x-forwarded-user': 'admin', 'x-opencode-directory': '/sandbox', accept: 'text/event-stream',
  } }, 'gateway', 'capability');
  assert.deepEqual(headers, {
    host: 'gateway', authorization: 'Bearer capability', 'x-opencode-directory': '/sandbox', accept: 'text/event-stream',
  });
});
