// npm unpacks node-pty's prebuilt macOS spawn-helper without its executable bit.
if (process.platform === 'darwin') {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.dirname(require.resolve('node-pty/package.json'));
  const helper = path.join(dir, 'prebuilds', 'darwin-' + process.arch, 'spawn-helper');
  if (fs.existsSync(helper)) fs.chmodSync(helper, 0o755);
}
