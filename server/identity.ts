import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { Session } from './auth.ts';

const home = new AsyncLocalStorage<string>();
export const gatewayIssuer = process.env.OPENSHELL_UI_GATEWAY_ISSUER?.trim();
export const gatewayName = process.env.GATEWAY_NAME || 'openshell';
const endpoint = process.env.GATEWAY_ENDPOINT;
if (gatewayIssuer && (!endpoint?.startsWith('https://') || !/^[a-zA-Z0-9][\w.-]*$/.test(gatewayName))) {
  throw new Error('Managed OIDC requires an HTTPS gateway and valid GATEWAY_NAME');
}

export function cliEnvironment() {
  const root = home.getStore();
  return root ? { XDG_CONFIG_HOME: root, OPENSHELL_GATEWAY: gatewayName } : {};
}

// Called only after the awaited session check, in this request's async context.
// Separate registries also isolate concurrent requests during token rotation.
export function bindIdentity(session: Session, connection: { once(event: 'close', fn: () => void): unknown }) {
  if (!gatewayIssuer) return;
  if (session.issuer !== gatewayIssuer || !session.bundle.access_token) throw new Error('Gateway requires its configured OIDC issuer');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os-auth-'));
  const cleanup = () => fs.rmSync(root, { recursive: true, force: true });
  try {
    const base = path.join(root, 'openshell');
    const dir = path.join(base, 'gateways', gatewayName);
    fs.mkdirSync(path.join(dir, 'mtls'), { recursive: true, mode: 0o700 });
    const ca = process.env.OPENSHELL_UI_GATEWAY_CA;
    if (ca) fs.copyFileSync(ca, path.join(dir, 'mtls', 'ca.crt'));
    fs.writeFileSync(path.join(base, 'active_gateway'), gatewayName);
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({
      name: gatewayName, gateway_endpoint: endpoint, is_remote: true, gateway_port: 0,
      auth_mode: 'oidc', oidc_issuer: session.issuer, oidc_client_id: session.clientId,
    }));
    fs.writeFileSync(path.join(dir, 'oidc_token.json'), JSON.stringify({
      access_token: session.bundle.access_token, expires_at: session.bundle.expires_at,
      refresh_token: '', issuer: session.issuer, client_id: session.clientId,
    }), { mode: 0o600 });
    connection.once('close', cleanup);
    home.enterWith(root);
  } catch (err) {
    cleanup();
    throw err;
  }
}
