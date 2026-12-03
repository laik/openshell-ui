import { useMemo, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import KeyRoundedIcon from '@mui/icons-material/KeyRounded';

import { api, type SecretBody } from '../api/client';
import { useAsync } from '../hooks';
import { useShell } from '../Shell';
import { MONO } from '../theme';
import { cliFor } from '../lib/cli';
import { fullTime } from '../lib/format';
import {
  ConfirmDialog,
  EmptyState,
  ErrorNote,
  HintTip,
  LoadingBlock,
  Mono,
  PageHeader,
  Panel,
} from '../components/ui';
import type { WorkspaceSecret } from '../api/types';

type Source = 'keep' | 'value' | 'env' | 'vault';

interface Draft {
  name: string;
  source: Source;
  value: string;
  valueEnv: string;
  vaultRef: string;
  endpoints: string;
  description: string;
  labels: string;
}

const EMPTY: Draft = {
  name: '',
  source: 'value',
  value: '',
  valueEnv: '',
  vaultRef: '',
  endpoints: '',
  description: '',
  labels: '',
};

function parseLabels(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    const eq = t.indexOf('=');
    if (eq > 0) out[t.slice(0, eq)] = t.slice(eq + 1);
  }
  return out;
}

/** The body the dialog will send — shared by submit and the live command preview. */
function draftBody(d: Draft, creating: boolean): SecretBody {
  const body: SecretBody = {
    description: d.description,
    labels: parseLabels(d.labels),
  };
  if (creating) {
    body.name = d.name;
    body.allowedEndpoints = d.endpoints.split('\n').map((s) => s.trim()).filter(Boolean);
  }
  if (d.source !== 'keep') {
    body.source = d.source;
    if (d.source === 'value') body.value = d.value;
    if (d.source === 'env') body.valueEnv = d.valueEnv.trim();
    if (d.source === 'vault') body.vaultRef = d.vaultRef.trim();
  }
  return body;
}

export default function Secrets() {
  const { scope, toast } = useShell();
  const state = useAsync(() => api.secrets(scope), { deps: [scope.gateway, scope.workspace] });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const creating = draft !== null && editing === null;
  const preview = useMemo(
    () => (draft ? cliFor.secrets.write(draft.name || '<name>', draftBody(draft, creating), scope, creating) : ''),
    [draft, creating, scope],
  );

  const openCreate = () => {
    setError('');
    setEditing(null);
    setDraft({ ...EMPTY });
  };

  const openEdit = (s: WorkspaceSecret) => {
    setError('');
    setEditing(s.name);
    setDraft({
      ...EMPTY,
      name: s.name,
      source: 'keep',
      description: s.description ?? '',
      labels: Object.entries(s.labels ?? {}).map(([k, v]) => `${k}=${v}`).join('\n'),
      endpoints: (s.refresh_use?.allowed_endpoints ?? []).join('\n'),
    });
  };

  const submit = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      const body = draftBody(draft, creating);
      if (creating) await api.createSecret(body, scope);
      else await api.updateSecret(draft.name, body, scope);
      toast(`${creating ? 'secret created' : 'secret updated'} · ${draft.name}`);
      setDraft(null);
      setEditing(null);
      state.reload();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  const nameValid = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(draft?.name ?? '');
  const sourceValid =
    !draft ||
    draft.source === 'keep' ||
    (draft.source === 'value' && draft.value.length > 0) ||
    (draft.source === 'env' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(draft.valueEnv.trim())) ||
    (draft.source === 'vault' && /^vault:\/\/[A-Za-z0-9_-]+\/[A-Za-z0-9_./-]+(\?kv=[12])?#[A-Za-z0-9_.-]+$/.test(draft.vaultRef.trim()));
  const endpointsValid = (draft?.endpoints ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .every((u) => /^https?:\/\/[^\s]+$/.test(u));
  const canSubmit = Boolean(draft) && nameValid && sourceValid && endpointsValid && !busy;

  const rows = state.data?.secrets ?? [];

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="Secrets"
        description="Workspace credential material for provider refresh — stored values, env reads, or read-only Vault references. Values are never shown."
        actions={
          <>
            <HintTip title="re-read the secret list" command={cliFor.secrets.list(scope)}>
              <IconButton onClick={state.reload} sx={{ border: '1px solid', borderColor: 'divider' }}>
                <RefreshRoundedIcon />
              </IconButton>
            </HintTip>
            <HintTip title="create a workspace secret" command={cliFor.secrets.write('<name>', { source: 'value' }, scope, true)}>
              <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={openCreate}>
                new secret
              </Button>
            </HintTip>
          </>
        }
      />

      <Panel sx={{ p: 0, overflow: 'hidden' }}>
        {state.loading ? (
          <Box sx={{ p: 2.25 }}>
            <LoadingBlock rows={3} />
          </Box>
        ) : state.error ? (
          <Box sx={{ p: 2.25 }}>
            <ErrorNote message={state.error} onRetry={state.reload} hint={cliFor.secrets.list(scope)} />
          </Box>
        ) : rows.length === 0 ? (
          <EmptyState
            title="no secrets in this workspace"
            hint="Create one from a pasted value, an environment variable, or a read-only Vault reference (vault://mount/path#field)."
            action={
              <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={openCreate}>
                create the first secret
              </Button>
            }
          />
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>name</TableCell>
                <TableCell>description</TableCell>
                <TableCell>allowed endpoints</TableCell>
                <TableCell>labels</TableCell>
                <TableCell>value updated</TableCell>
                <TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.id} hover>
                  <TableCell>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <KeyRoundedIcon sx={{ fontSize: 15, color: 'primary.main' }} />
                      <Mono sx={{ fontWeight: 640 }}>{s.name}</Mono>
                    </Stack>
                  </TableCell>
                  <TableCell>
                    <Typography sx={{ fontSize: 12, color: 'text.secondary', maxWidth: 220 }} noWrap>
                      {s.description || '—'}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                      {(s.refresh_use?.allowed_endpoints ?? []).length === 0 ? (
                        <Mono dim sx={{ fontSize: 11 }}>reveal-only</Mono>
                      ) : (
                        (s.refresh_use?.allowed_endpoints ?? []).map((e) => (
                          <Chip key={e} label={e} size="small" variant="outlined" sx={{ fontFamily: MONO, fontSize: 10.5 }} />
                        ))
                      )}
                    </Stack>
                  </TableCell>
                  <TableCell>
                    <Mono dim sx={{ fontSize: 11 }}>
                      {Object.entries(s.labels ?? {}).map(([k, v]) => `${k}=${v}`).join(' ') || '—'}
                    </Mono>
                  </TableCell>
                  <TableCell>
                    <Mono dim sx={{ fontSize: 11 }}>{fullTime(s.value_updated_at)}</Mono>
                  </TableCell>
                  <TableCell align="right">
                    <HintTip title="update value, description or labels" command={cliFor.secrets.write(s.name, {}, scope, false)}>
                      <IconButton size="small" onClick={() => openEdit(s)}>
                        <EditRoundedIcon fontSize="small" />
                      </IconButton>
                    </HintTip>
                    <HintTip title="delete this secret" command={cliFor.secrets.remove(s.name, scope)}>
                      <IconButton size="small" color="error" onClick={() => setConfirm(s.name)}>
                        <DeleteOutlineRoundedIcon fontSize="small" />
                      </IconButton>
                    </HintTip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>

      <Dialog open={draft !== null} onClose={() => setDraft(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontSize: 16 }}>
          {creating ? 'new secret' : `update secret · ${draft?.name ?? ''}`}
        </DialogTitle>
        <DialogContent>
          {draft ? (
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              {creating ? (
                <TextField
                  label="name"
                  size="small"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value.trim() })}
                  helperText="DNS-1123 label: lowercase letters, digits, hyphens"
                  error={Boolean(draft.name) && !nameValid}
                  fullWidth
                />
              ) : null}

              <Stack spacing={1}>
                <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>
                  {creating ? 'value source' : 'replace value (optional)'}
                </Typography>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={draft.source}
                  onChange={(_, v: Source | null) => v && setDraft({ ...draft, source: v })}
                >
                  {creating ? null : <ToggleButton value="keep">keep</ToggleButton>}
                  <ToggleButton value="value">paste value</ToggleButton>
                  <ToggleButton value="env">env var</ToggleButton>
                  <ToggleButton value="vault">vault reference</ToggleButton>
                </ToggleButtonGroup>
                {draft.source === 'value' ? (
                  <TextField
                    label="value"
                    size="small"
                    type="password"
                    value={draft.value}
                    onChange={(e) => setDraft({ ...draft, value: e.target.value })}
                    helperText="stored exactly as typed; sent to the gateway, never displayed again"
                    fullWidth
                  />
                ) : null}
                {draft.source === 'env' ? (
                  <TextField
                    label="environment variable"
                    size="small"
                    value={draft.valueEnv}
                    onChange={(e) => setDraft({ ...draft, valueEnv: e.target.value })}
                    helperText="read from the bridge host's environment at creation time"
                    fullWidth
                  />
                ) : null}
                {draft.source === 'vault' ? (
                  <TextField
                    label="vault reference"
                    size="small"
                    value={draft.vaultRef}
                    onChange={(e) => setDraft({ ...draft, vaultRef: e.target.value })}
                    helperText="vault://<mount>/<path>[?kv=1|2]#<field> — resolved read-only at use time; rotation in Vault reaches providers on the next mint"
                    error={Boolean(draft.vaultRef) && !sourceValid}
                    fullWidth
                  />
                ) : null}
              </Stack>

              <TextField
                label="allowed token endpoints (one per line)"
                size="small"
                multiline
                minRows={2}
                value={draft.endpoints}
                onChange={(e) => setDraft({ ...draft, endpoints: e.target.value })}
                disabled={!creating}
                error={creating && !endpointsValid}
                helperText={
                  creating
                    ? 'full https:// URLs where provider refresh may send the value (http:// only for loopback). Leave empty for a reveal-only secret. Fixed after creation.'
                    : 'the endpoint allowlist cannot be changed after creation'
                }
                fullWidth
              />
              <TextField
                label="description"
                size="small"
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                fullWidth
              />
              <TextField
                label="labels (KEY=VALUE per line)"
                size="small"
                multiline
                minRows={2}
                value={draft.labels}
                onChange={(e) => setDraft({ ...draft, labels: e.target.value })}
                fullWidth
              />

              {error ? <ErrorNote message={error} /> : null}
              <Mono dim sx={{ fontSize: 11, wordBreak: 'break-all' }}>{preview}</Mono>
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDraft(null)}>cancel</Button>
          <Button variant="contained" disabled={!canSubmit} onClick={submit}>
            {busy ? 'saving…' : creating ? 'create' : 'update'}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirm)}
        title={`delete secret ${confirm ?? ''}`}
        body={
          <Typography sx={{ fontSize: 13 }}>
            Deletion fails while a provider refresh still references this secret.
          </Typography>
        }
        confirmLabel="delete secret"
        danger
        command={confirm ? cliFor.secrets.remove(confirm, scope) : undefined}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await api.deleteSecret(confirm, scope);
            toast(`secret deleted · ${confirm}`);
            state.reload();
          } catch (err) {
            toast('delete failed', { kind: 'err', detail: (err as Error).message });
          }
          setConfirm(null);
        }}
      />
    </Stack>
  );
}