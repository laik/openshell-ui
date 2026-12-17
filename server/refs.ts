// Reference formats shared by workspace secrets (vault://) and provider
// credentials (hcv:, resolved by the openshell-credential-bridge).
// isHcvRef mirrors openshell-credential-bridge/internal/hcv/reference.go:
// the first "/data/" separates the (possibly multi-segment) mount from the
// logical path; every segment must be non-empty and not "." or "..".

const SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;

function segment(s: string): boolean {
  return s !== '' && s !== '.' && s !== '..' && SEGMENT_RE.test(s);
}

const VAULT_REF_RE = /^vault:\/\/([A-Za-z0-9_-]+)\/(.+?)(\?kv=[12])?#([A-Za-z0-9_.-]+)$/;

/** Workspace secret source: vault://<mount>/<path>[?kv=1|2]#<field>; no traversal or empty segments. */
export function isVaultRef(ref: string): boolean {
  const m = VAULT_REF_RE.exec(ref);
  return !!m && m[2].split('/').every(segment);
}

/** OCB credential reference: hcv:<mount>/data/<logical-path>#<key> with exactly one "#". */
export function isHcvRef(ref: string): boolean {
  if (ref.length > 4096 || !ref.startsWith('hcv:') || ref.split('#').length !== 2) return false;
  const [location, key] = ref.slice(4).split('#') as [string, string];
  const cut = location.indexOf('/data/');
  if (cut < 0 || !segment(key)) return false;
  const mount = location.slice(0, cut);
  const path = location.slice(cut + '/data/'.length);
  return mount.split('/').every(segment) && path.split('/').every(segment);
}

/**
 * Provider credential/config lines are KEY=VALUE or bare KEY. Values starting
 * with hcv: must parse as OCB references; every other value passes through
 * unchanged (backwards compatible).
 */
export function checkHcvValues(lines: unknown[], field: string): void {
  for (const line of lines ?? []) {
    const s = String(line);
    const eq = s.indexOf('=');
    const value = (eq >= 0 ? s.slice(eq + 1) : '').trim();
    if (value.startsWith('hcv:') && !isHcvRef(value)) {
      throw new Error(
        `invalid ${field} hcv reference: expected hcv:<mount>/data/<logical-path>#<key> (mount may have several segments)`,
      );
    }
  }
}