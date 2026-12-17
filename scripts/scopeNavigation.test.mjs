import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scopeChange } from '../src/lib/scopeNavigation.ts';

const old = { gateway: 'alpha', workspace: 'data' };
test('workspace switch drops sandbox detail, tab and cross-workspace override', () => {
  const url = new URL('https://console.test/sandboxes/old?ws=other&tab=terminal');
  assert.deepEqual(scopeChange(old, 'workspace', 'team', url.pathname), {
    gateway: 'alpha', workspace: 'team', path: '/sandboxes',
  });
});
test('gateway switch also clears the previous workspace, including CLI active', () => {
  for (const gateway of ['beta', '']) {
    assert.deepEqual(scopeChange(old, 'gateway', gateway, '/sandboxes/old'), {
      gateway, workspace: 'default', path: '/sandboxes',
    });
  }
});
test('preserve top-level pages and ignore unchanged selections', () => {
  assert.equal(scopeChange(old, 'workspace', 'data', '/sandboxes/old'), null);
  assert.equal(scopeChange(old, 'gateway', 'alpha', '/sandboxes/old'), null);
  for (const path of ['/network', '/gateways', '/sandboxes', '/']) {
    assert.equal(scopeChange(old, 'workspace', 'new', path).path, path);
  }
});
