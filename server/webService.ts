import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import type { IncomingMessage, ServerResponse, OutgoingHttpHeaders } from 'node:http';
import type { Duplex } from 'node:stream';
import { ensureFresh, logout, oidcCallback, oidcStart, parseCookies, peekOidcFlowOrigin, sessionUser, TLS, type Session } from './auth.ts';
import { gatewayIssuer, bindIdentity } from './identity.ts';
import { runCli } from './cli.ts';

const origin = process.env.OPENSHELL_UI_WEB_ORIGIN;
const host = process.env.OPENSHELL_UI_WEB_HOST;
const sandbox = process.env.OPENSHELL_UI_WEB_SANDBOX;
const workspace = process.env.OPENSHELL_UI_WEB_WORKSPACE || 'default';
const port = '4097';
const callback = '/_auth/callback';
const webCookie = '__Host-os_web';
const sessions = new Map<string, { session: Session; until: number }>();

export function protectedApp(name: string | undefined, ws?: string) {
  return Boolean(origin && name === sandbox && (ws || 'default') === workspace);
}

export function publicLinks<T>(result: T): T {
  const list = (result as { services?: Record<string, unknown>[] } | null)?.services;
  for (const svc of list ?? []) {
    if (protectedApp(String(svc.sandbox), String(svc.workspace)) && !svc.service &&
        String(svc.target_port) === port && svc.authorization_mode === 'bearer_passthrough' &&
        svc.gateway_url === 'https://' + host + '/') svc.public_url = origin + '/';
  }
  return result;
}

function cookie(name: string, value: string, age: number) {
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
}

async function authorized(req: IncomingMessage) {
  const id = parseCookies(req.headers.cookie)[webCookie];
  const item = sessions.get(id);
  if (!item) return;
  try {
    if (Date.now() < item.until) {
      await ensureFresh(item.session);
      if (item.session.issuer === gatewayIssuer && sessionUser(item.session).admin) return item.session;
    }
  } catch { /* reauthenticate */ }
  sessions.delete(id);
}

// Do not forward browser cookies, bearer credentials or forwarded identity headers.
export function proxyHeaders(req: IncomingMessage, serviceHost: string, token: string, upgrade = false) {
  const headers: OutgoingHttpHeaders = { host: serviceHost, authorization: 'Bearer ' + token };
  for (const [name, value] of Object.entries(req.headers)) {
    if (/^(accept(-language|-encoding)?|content-(type|length)|if-(none-match|modified-since)|range|last-event-id|user-agent|x-opencode-[\w-]+|sec-websocket-(key|version|protocol|extensions))$/.test(name)) headers[name] = value;
  }
  if (upgrade) Object.assign(headers, { connection: 'Upgrade', upgrade: 'websocket' });
  return headers;
}

function safeHeaders(headers: IncomingMessage['headers']) {
  const result = { ...headers };
  for (const name of Object.keys(result)) {
    if (/^(set-cookie|access-control-.*|connection|transfer-encoding|keep-alive|upgrade|clear-site-data)$/.test(name)) delete result[name];
  }
  result['x-frame-options'] = 'DENY';
  result['cache-control'] = 'private, no-store';
  return result;
}

// Optional, isolated HTTPS origin for one explicitly configured OpenShell service.
export function startWebService(bind: string) {
  if (!origin) return;
  const app = new URL(origin);
  const gateway = new URL(process.env.GATEWAY_ENDPOINT!);
  const issuer = gatewayIssuer;
  if (!issuer || !sandbox || !host || app.protocol !== 'https:' || gateway.protocol !== 'https:' ||
      app.hostname === new URL(process.env.OPENSHELL_UI_PUBLIC_URL!).hostname) {
    throw new Error('Web service requires a separate HTTPS hostname, fixed gateway and OIDC');
  }
  const ca = fs.readFileSync(process.env.OPENSHELL_UI_GATEWAY_CA!);
  const token = fs.readFileSync(process.env.OPENSHELL_UI_WEB_TOKEN_FILE!, 'utf8').trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid service capability');
  const digest = crypto.createHash('sha256').update(token).digest('hex');
  const valid = (req: IncomingMessage) => req.headers.host === app.host &&
    (!req.headers.origin || req.headers.origin === origin) &&
    req.url?.startsWith('/') && !req.url.startsWith('//');
  const upstream = (req: IncomingMessage, upgrade = false) => https.request({
    hostname: gateway.hostname, port: gateway.port || 443, servername: gateway.hostname, ca,
    method: req.method, path: req.url, headers: proxyHeaders(req, host, token, upgrade),
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!valid(req)) return res.writeHead(403).end();
    const url = new URL(req.url!, app);
    if (url.pathname === callback) {
      const state = url.searchParams.get('state');
      if (!state || peekOidcFlowOrigin(state) !== origin || parseCookies(req.headers.cookie).__Host_os_flow !== state) {
        return res.writeHead(400).end('Invalid sign-in state');
      }
      const session = await oidcCallback(url.searchParams.get('code') || '', state);
      logout(session.id); // keep application sessions out of the console session store
      if (session.issuer !== issuer || !sessionUser(session).admin) return res.writeHead(403).end('OpenShell admin role required');
      const id = crypto.randomUUID();
      sessions.set(id, { session, until: Date.now() + 8 * 3600_000 });
      res.setHeader('Set-Cookie', [cookie(webCookie, id, 28800), cookie('__Host_os_flow', '', 0)]);
      return res.writeHead(302, { location: '/' }).end();
    }

    const session = await authorized(req);
    if (!session) {
      if (req.method !== 'GET' || (req.headers['sec-fetch-mode'] && req.headers['sec-fetch-mode'] !== 'navigate')) {
        return res.writeHead(401).end();
      }
      const flow = await oidcStart(issuer!, origin + callback);
      res.setHeader('Set-Cookie', cookie('__Host_os_flow', flow.state, 600));
      return res.writeHead(302, { location: flow.url }).end();
    }
    if (url.pathname === '/_auth/logout' && req.method === 'POST') {
      sessions.delete(parseCookies(req.headers.cookie)[webCookie]);
      res.setHeader('Set-Cookie', cookie(webCookie, '', 0));
      return res.writeHead(204).end();
    }
    if (req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-mode'] !== 'navigate') {
      return res.writeHead(403).end();
    }
    // The guard binary lives on the workspace volume. Restore it after a sandbox restart.
    if (req.method === 'GET' && url.pathname === '/') {
      bindIdentity(session, res);
      await runCli(['sandbox', 'exec', sandbox!, '--no-tty', '--', 'sh', '-c',
        'curl -s -o /dev/null --max-time 2 http://127.0.0.1:4097/ || { nohup /sandbox/web-guard ' +
        digest + ' </dev/null >/tmp/web-guard.log 2>&1 & sleep 1; }'], { workspace, timeoutMs: 15000 });
    }
    const out = upstream(req);
    res.on('close', () => out.destroy());
    out.on('response', reply => {
      res.writeHead(reply.statusCode || 502, safeHeaders(reply.headers));
      res.flushHeaders();
      reply.on('error', () => res.destroy()).pipe(res);
    });
    out.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end('Service unavailable'));
    req.pipe(out);
  }

  async function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (!valid(req) || req.headers.origin !== origin || req.headers.upgrade?.toLowerCase() !== 'websocket' ||
        !(await authorized(req))) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    const out = upstream(req, true);
    out.on('upgrade', (reply, peer, rest) => {
      socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n');
      for (const [key, value] of Object.entries(reply.headers)) {
        if (key.startsWith('sec-websocket-')) socket.write(key + ': ' + value + '\r\n');
      }
      socket.write('\r\n');
      if (head.length) peer.write(head);
      if (rest.length) socket.write(rest);
      socket.on('error', () => peer.destroy()).on('close', () => peer.destroy());
      peer.on('error', () => socket.destroy()).on('close', () => socket.destroy());
      socket.pipe(peer).pipe(socket);
    });
    out.on('response', r => { r.resume(); socket.destroy(); });
    out.on('error', () => socket.destroy());
    out.end();
  }
  setInterval(() => {
    for (const [id, entry] of sessions) if (entry.until <= Date.now()) sessions.delete(id);
  }, 60000).unref();
  const server = https.createServer({ cert: fs.readFileSync(TLS.cert), key: fs.readFileSync(TLS.key) },
    (req, res) => void handle(req, res).catch(() => res.headersSent ? res.destroy() : res.writeHead(502).end('Sign-in or service unavailable')));
  server.on('upgrade', (req, socket, head) => void upgrade(req, socket, head).catch(() => socket.destroy()));
  server.listen(8788, bind);
}
