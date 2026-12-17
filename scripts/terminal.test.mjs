import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { WebSocket } from 'ws';

test('the terminal bridge gives both CLI modes a real, resizable TTY', {
  skip: process.platform === 'win32', timeout: 15000,
}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'os-tty-'));
  const cli = join(dir, 'openshell');
  writeFileSync(cli, `#!/bin/sh
test -t 0 && test -t 1 || exit 1
stty -echo
stty size
while read -r line; do
  [ "$line" = exit ] && exit 0
  stty size
done
`, { mode: 0o700 });

  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const server = spawn(process.execPath, ['server/index.ts'], {
    env: { PATH: process.env.PATH, HOME: dir, OPENSHELL_BIN: cli, OPENSHELL_UI_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => {
    server.kill();
    rmSync(dir, { recursive: true, force: true });
  });
  await once(server.stdout, 'data');
  for (const mode of ['shell', 'workload']) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/terminal?name=test&shell=/bin/sh&mode=${mode}&cols=149&rows=37`);
    t.after(() => ws.terminate());
    const send = payload => ws.send(JSON.stringify(payload));
    let output = '';
    const sizes = [];
    ws.on('message', raw => {
      const msg = JSON.parse(raw);
      if (msg.type !== 'data') return;
      output += msg.data;
      if (!output.includes('\n')) return;
      sizes.push(output.trim());
      output = '';
      if (sizes.length === 1) send({ type: 'resize', cols: 182, rows: 47 });
      if (sizes.length === 2) send({ type: 'resize', cols: '80', rows: -2 });
      if (sizes.length === 3) send({ type: 'resize', cols: 93, rows: 24 });
      send({ type: 'input', data: sizes.length === 4 ? 'exit\r' : 'size\r' });
    });
    await once(ws, 'close');
    assert.deepEqual(sizes, ['37 149', '47 182', '47 182', '24 93']);
  }
});
