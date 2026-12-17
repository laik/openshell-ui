export type Selection = { gateway: string; workspace: string };

// Resource names and query overrides (ws, tab, new) belong to the old scope.
export function scopeChange(current: Selection, field: keyof Selection, value: string, pathname: string) {
  if (current[field] === value) return null;
  const gateway = field === 'gateway' ? value : current.gateway;
  const workspace = field === 'gateway' ? 'default' : value;
  const path = /^\/sandboxes(?:\/|$)/i.test(pathname) ? '/sandboxes' : pathname;
  return { gateway, workspace, path };
}
