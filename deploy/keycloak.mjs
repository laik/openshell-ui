// Render the OIDC variant from the shared Deployment, without an operator token.
import fs from 'node:fs';
import { parseAllDocuments, stringify } from 'yaml';

const [account, service, deploy] = parseAllDocuments(
  fs.readFileSync(new URL('./k8s/deployment.yaml', import.meta.url), 'utf8'),
).map(doc => doc.toJS());
const pod = deploy.spec.template.spec;
const container = pod.containers[0];
function required(name) {
  if (!process.env[name]) throw new Error('Missing ' + name);
  return process.env[name];
}
const issuer = required('ISSUER');
const origin = new URL(required('PUBLIC_URL'));
const port = Number(origin.port || 443);
if (origin.protocol !== 'https:') throw new Error('PUBLIC_URL must use HTTPS');
if (process.env.ISSUER_IP) pod.hostAliases = [{ ip: process.env.ISSUER_IP, hostnames: [new URL(issuer).hostname] }];
service.spec.ports = [{ name: 'https', port: 443, targetPort: 8787 }];
if (port !== 443) {
  service.spec.type = 'NodePort';
  service.spec.ports[0].nodePort = port;
}
container.image = required('IMAGE');
container.command = ['node', 'server/index.ts'];
container.env = Object.entries({
  OPENSHELL_UI_AUTH: 'oidc', OPENSHELL_UI_REQUIRE_AUTH: '1',
  OPENSHELL_UI_PUBLIC_URL: origin.origin, OPENSHELL_UI_LOCAL_URL: '',
  OPENSHELL_UI_OIDC_ISSUERS: 'Keycloak=' + issuer,
  OPENSHELL_UI_OIDC_CLIENT_ID: process.env.CLIENT_ID || 'openshell-console',
  OPENSHELL_UI_OIDC_CLIENT_SECRET_FILE: '/oidc/secret',
  OPENSHELL_UI_OIDC_AUDIENCE: process.env.AUDIENCE || 'openshell-cli',
  OPENSHELL_UI_ADMIN_ROLE: process.env.ADMIN_ROLE || 'openshell-admin',
  OPENSHELL_UI_GATEWAY_ISSUER: issuer, OPENSHELL_UI_GATEWAY_CA: '/gateway/ca.crt',
  OPENSHELL_UI_TLS_CERT: '/tls/tls.crt', OPENSHELL_UI_TLS_KEY: '/tls/tls.key',
  NODE_EXTRA_CA_CERTS: '/issuer/ca.crt', GATEWAY_ENDPOINT: required('GATEWAY_ENDPOINT'),
  OPENSHELL_UI_DEFAULT_WORKSPACE: process.env.DEFAULT_WORKSPACE || 'default',
  GATEWAY_NAME: process.env.GATEWAY_NAME || 'openshell',
}).map(([name, value]) => ({ name, value }));
pod.volumes = [
  { name: 'tmp', emptyDir: { medium: 'Memory', sizeLimit: '128Mi' } },
  { name: 'issuer', configMap: { name: 'oidc-issuer-ca' } },
  { name: 'gateway', configMap: { name: 'console-gateway-ca' } },
  { name: 'tls', secret: { secretName: 'openshell-console-tls' } },
  { name: 'oidc', secret: { secretName: 'openshell-console-oidc' } },
];
if (process.env.WEB_ORIGIN) {
  const web = new URL(process.env.WEB_ORIGIN);
  if (web.protocol !== 'https:' || !web.port || web.hostname === origin.hostname || !service.spec.ports[0].nodePort) {
    throw new Error('Use a separate TLS hostname and NodePort for WEB_ORIGIN');
  }
  service.spec.ports.push({ name: 'web', port: 8788, targetPort: 8788, nodePort: Number(web.port) });
  pod.volumes.push({ name: 'webguard', secret: { secretName: 'openshell-web-guard' } });
  const upstream = new URL(required('WEB_GATEWAY_URL'));
  container.env.push(...Object.entries({
    OPENSHELL_UI_WEB_ORIGIN: web.origin, OPENSHELL_UI_WEB_HOST: upstream.host,
    OPENSHELL_UI_WEB_SANDBOX: required('WEB_SANDBOX'), OPENSHELL_UI_WEB_WORKSPACE: required('WEB_WORKSPACE'),
    OPENSHELL_UI_WEB_TOKEN_FILE: '/webguard/token',
  }).map(([name, value]) => ({ name, value })));
}
container.volumeMounts = pod.volumes.map(({ name }) => ({ name, mountPath: '/' + name, readOnly: name !== 'tmp' }));
for (const probe of [container.livenessProbe, container.readinessProbe]) probe.httpGet.scheme = 'HTTPS';
console.log([account, service, deploy].map(obj => stringify(obj)).join('---\n'));
