import { useMemo, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  LinearProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import TerminalRoundedIcon from '@mui/icons-material/TerminalRounded';
import BoltRoundedIcon from '@mui/icons-material/BoltRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { useNavigate } from 'react-router-dom';
import { stringify as yamlStringify } from 'yaml';

import { api } from '../api/client';
import { useAsync, useNow } from '../hooks';
import { useShell } from '../Shell';
import { MONO } from '../theme';
import { failureHint, isLive, phaseStyle } from '../lib/phases';
import { cliFor } from '../lib/cli';
import { fullTime, relativeTime } from '../lib/format';
import {
  Busy,
  CodeBlock,
  ConfirmDialog,
  EmptyState,
  ErrorNote,
  HintTip,
  LoadingBlock,
  Mono,
  Panel,
  PhaseChip,
  SectionLabel,
  SpectrumBar,
} from '../components/ui';
import type { Context, Sandbox } from '../api/types';
import type { Scope } from '../api/client';

function Metric({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string | number;
  sub?: string;
  color?: string;
}) {
  return (
    <Box>
      <Typography
        sx={{
          fontSize: 10.5,
          letterSpacing: '0.075em',
          textTransform: 'uppercase',
          color: 'text.secondary',
          fontWeight: 650,
        }}
      >
        {label}
      </Typography>
      <Typography
        sx={{
          fontSize: 29,
          fontWeight: 690,
          letterSpacing: '-0.026em',
          lineHeight: 1.15,
          color: color ?? 'text.primary',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </Typography>
      {sub ? (
        <Typography sx={{ fontSize: 11.5, color: 'text.secondary', lineHeight: 1.5 }}>{sub}</Typography>
      ) : null}
    </Box>
  );
}

export default function Overview() {
  const navigate = useNavigate();
  const { scope, toast } = useShell();
  const now = useNow(5000);

  const ctx = useAsync<Context>(() => api.context(scope), {
    intervalMs: 20000,
    deps: [scope.gateway, scope.workspace],
  });
  const fleet = useAsync(() => api.sandboxes(scope), { deps: [scope.gateway, scope.workspace], intervalMs: 4000 });
  const services = useAsync(() => api.services(scope), { deps: [scope.gateway, scope.workspace] });
  const forwards = useAsync(() => api.forwards(scope), { deps: [scope.gateway, scope.workspace] });

  const sandboxes = fleet.data?.sandboxes ?? [];

  const byPhase = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sandboxes) map.set(String(s.phase), (map.get(String(s.phase)) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [sandboxes]);

  const attention = useMemo(
    () =>
      sandboxes
        .filter((s) => !isLive(s) && s.phase !== 'Completed')
        .map((s) => ({ sandbox: s, hint: failureHint(s) }))
        .filter((a) => a.hint)
        .slice(0, 4),
    [sandboxes],
  );

  const recent = useMemo(
    () =>
      [...sandboxes]
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
        .slice(0, 6),
    [sandboxes],
  );

  const liveCount = sandboxes.filter(isLive).length;
  const gateway = ctx.data?.status;

  // The read this page is built on, taken from the same builder the console uses
  // for its command hints so the two can never disagree.
  const cliHint = cliFor.sandbox.list(scope);

  return (
    <Grid container spacing={2.5}>
      <Grid size={{ xs: 12 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 0.5, alignItems: { md: 'center' }, justifyContent: 'space-between' }}>
          <Box>
            <Typography sx={{ fontSize: 11, color: 'text.secondary', fontFamily: MONO }}>
              gateway · {gateway?.gateway ?? '—'} · {gateway?.server ?? '—'}
            </Typography>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
              <Typography variant="h1">Console</Typography>
              {gateway?.status === 'connected' ? (
                <Box
                  sx={{
                    px: 1,
                    py: 0.35,
                    borderRadius: 1.5,
                    bgcolor: 'rgba(53,210,154,0.12)',
                    border: '1px solid rgba(53,210,154,0.35)',
                    color: 'success.main',
                    fontFamily: MONO,
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                >
                  connected
                </Box>
              ) : (
                <Box
                  sx={{
                    px: 1,
                    py: 0.35,
                    borderRadius: 1.5,
                    bgcolor: 'rgba(255,95,109,0.12)',
                    border: '1px solid rgba(255,95,109,0.35)',
                    color: 'error.main',
                    fontFamily: MONO,
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                >
                  offline
                </Box>
              )}
            </Stack>
          </Box>
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" color="inherit" startIcon={<TerminalRoundedIcon />} onClick={() => navigate('/network')}>
              services
            </Button>
            <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => navigate('/sandboxes?new=1')}>
              new sandbox
            </Button>
          </Stack>
        </Stack>
      </Grid>

      {ctx.data?.compat && !ctx.data.compat.supported ? (
        <Grid size={{ xs: 12 }}>
          <Panel sx={{ borderColor: 'warning.main', bgcolor: 'rgba(242,165,60,0.06)' }}>
            <Typography sx={{ fontSize: 12.5, fontFamily: MONO, color: 'warning.main' }}>
              gateway {ctx.data.compat.gateway_line}.x is outside the supported {ctx.data.compat.console_line}.x
              release line — the API may differ and some operations can fail
            </Typography>
          </Panel>
        </Grid>
      ) : null}

      <Grid size={{ xs: 12, md: 7 }}>
        <Panel sx={{ height: '100%' }}>
          <SectionLabel
            right={
              fleet.refreshing ? (
                <Typography sx={{ fontSize: 10.5, color: 'text.secondary', fontFamily: MONO }}>
                  refreshing…
                </Typography>
              ) : (
                <Typography sx={{ fontSize: 10.5, color: 'text.secondary', fontFamily: MONO }}>
                  polled every 4s
                </Typography>
              )
            }
          >
            fleet
          </SectionLabel>

          {fleet.loading ? (
            <LoadingBlock rows={4} />
          ) : fleet.error ? (
            <ErrorNote message={fleet.error} onRetry={fleet.reload} hint={cliHint} />
          ) : (
            <>
              <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <Metric label="sandboxes" value={sandboxes.length} />
                </Grid>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <Metric label="live" value={liveCount} color={phaseStyle('Ready').color} />
                </Grid>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <Metric label="services" value={services.data?.services?.length ?? 0} />
                </Grid>
                <Grid size={{ xs: 6, sm: 3 }}>
                  <Metric label="forwards" value={forwards.data?.length ?? 0} />
                </Grid>
              </Grid>

              <SpectrumBar
                segments={byPhase.map(([phase, count]) => ({
                  value: count,
                  color: phaseStyle(phase).color,
                  label: phase,
                }))}
              />
              <Stack direction="row" spacing={1.5} sx={{ mt: 1.25, gap: 1, flexWrap: "wrap" }}>
                {byPhase.map(([phase, count]) => (
                  <Stack key={phase} direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
                    <Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: phaseStyle(phase).color }} />
                    <Mono dim sx={{ fontSize: 11.5 }}>
                      {phase.toLowerCase()} · {count}
                    </Mono>
                  </Stack>
                ))}
              </Stack>

              <Divider sx={{ my: 2 }} />

              {recent.length === 0 ? (
                <EmptyState
                  title="no sandboxes in this scope"
                  hint="Create one from the console, or with `openshell sandbox create --name dev --detach`."
                  action={
                    <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => navigate('/sandboxes?new=1')}>
                      create the first sandbox
                    </Button>
                  }
                />
              ) : (
                <Stack spacing={1}>
                  {recent.map((s: Sandbox) => {
                    const hint = failureHint(s);
                    return (
                      <Box
                        key={s.id}
                        onClick={() => navigate(`/sandboxes/${s.name}`)}
                        sx={{
                          cursor: 'pointer',
                          p: 1.25,
                          borderRadius: 2,
                          border: '1px solid',
                          borderColor: 'divider',
                          '&:hover': { borderColor: 'primary.main', bgcolor: 'rgba(118,185,0,0.06)' },
                        }}
                      >
                        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                          <Mono sx={{ fontWeight: 600, fontSize: 13.5 }}>{s.name}</Mono>
                          <PhaseChip phase={s.phase} />
                          {s.exit_code ? (
                            <Mono dim sx={{ fontSize: 11 }}>exit {s.exit_code}</Mono>
                          ) : null}
                          <Box sx={{ flex: 1 }} />
                          <Mono dim sx={{ fontSize: 11 }}>
                            {relativeTime(s.created_at, now)}
                          </Mono>
                          <ArrowForwardRoundedIcon sx={{ fontSize: 16, color: 'action.disabled' }} />
                        </Stack>
                        {hint ? (
                          <Typography sx={{ mt: 0.5, fontSize: 11.5, color: 'warning.main', fontFamily: MONO }}>
                            {hint}
                          </Typography>
                        ) : null}
                      </Box>
                    );
                  })}
                </Stack>
              )}
            </>
          )}
        </Panel>
      </Grid>

      <Grid size={{ xs: 12, md: 5 }}>
        <Stack spacing={2.5}>
          <Panel>
            <SectionLabel>gateway</SectionLabel>
            {ctx.loading ? (
              <Busy label="reading gateway status…" />
            ) : ctx.error ? (
              <ErrorNote
                message={ctx.error}
                onRetry={ctx.reload}
                hint="the console bridge shells out to the local openshell CLI — start it with `npm run dev:server`"
              />
            ) : (
              <Stack spacing={1.25}>
                {gateway?.error ? (
                  <ErrorNote
                    message={gateway.error}
                    onRetry={ctx.reload}
                    hint="choose another gateway in the header, or start this gateway and refresh"
                  />
                ) : null}
                <Row label="endpoint" value={gateway?.server ?? '—'} />
                <Row label="server version" value={gateway?.version ?? '—'} />
                <Row label="cli" value={ctx.data?.cli_version ?? '—'} />
                <Row label="auth" value={gateway?.authentication?.provider ?? '—'} />
                <Row label="principal" value={ctx.data?.whoami?.subject ?? '—'} />
                <Row label="roles" value={(ctx.data?.whoami?.roles ?? []).join(', ') || '—'} />
                <Row label="binary" value={ctx.data?.binary ?? '—'} />
                <Divider sx={{ my: 0.5 }} />
                <CodeBlock value={cliHint} maxHeight={110} title="openshell command" />
              </Stack>
            )}
          </Panel>

          <Panel>
            <SectionLabel
              right={
                <Button size="small" color="inherit" onClick={() => navigate('/gateways')}>
                  manage
                </Button>
              }
            >
              registered gateways
            </SectionLabel>
            <Stack spacing={0.75}>
              {(ctx.data?.gateways ?? []).map((g) => (
                <Box
                  key={g.name}
                  sx={{
                    p: 1,
                    borderRadius: 2,
                    border: '1px solid',
                    borderColor: g.active ? 'primary.main' : 'divider',
                    bgcolor: g.active ? 'rgba(118,185,0,0.08)' : 'transparent',
                  }}
                >
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    <Mono sx={{ fontWeight: 600 }}>{g.name}</Mono>
                    <Box sx={{ flex: 1 }} />
                    <Mono dim sx={{ fontSize: 11 }}>{g.endpoint}</Mono>
                    <Mono dim sx={{ fontSize: 10.5 }}>{g.auth}</Mono>
                  </Stack>
                </Box>
              ))}
            </Stack>
          </Panel>

          <GlobalSettingsPanel scope={scope} toast={toast} />
          <GlobalPolicyPanel scope={scope} toast={toast} />

          <Panel>
            <SectionLabel>needs attention</SectionLabel>
            {attention.length === 0 ? (
              <Stack direction="row" spacing={1} sx={{ py: 1, alignItems: "center" }}>
                <BoltRoundedIcon sx={{ color: 'success.main', fontSize: 18 }} />
                <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>
                  nothing failed — every sandbox is either ready or finished cleanly
                </Typography>
              </Stack>
            ) : (
              <Stack spacing={1}>
                {attention.map(({ sandbox, hint }) => (
                  <Box
                    key={sandbox.id}
                    onClick={() => navigate(`/sandboxes/${sandbox.name}`)}
                    sx={{
                      cursor: 'pointer',
                      p: 1.25,
                      borderRadius: 2,
                      border: '1px solid',
                      borderColor: 'error.main',
                      bgcolor: 'rgba(255,95,109,0.06)',
                    }}
                  >
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                      <Mono sx={{ fontWeight: 600 }}>{sandbox.name}</Mono>
                      <PhaseChip phase={sandbox.phase} />
                    </Stack>
                    <Typography sx={{ mt: 0.5, fontSize: 11.5, color: 'text.secondary', fontFamily: MONO }}>
                      {hint}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            )}
          </Panel>

          <Panel>
            <SectionLabel>last refresh</SectionLabel>
            <Stack spacing={0.75}>
              <LinearProgress variant="determinate" value={100} color="primary" />
              <Mono dim sx={{ fontSize: 11.5 }}>
                fleet {fleet.lastFetch ? new Date(fleet.lastFetch).toLocaleTimeString() : '—'} ·{' '}
                {fullTime(gateway ? new Date().toISOString() : null)}
              </Mono>
            </Stack>
          </Panel>
        </Stack>
      </Grid>
    </Grid>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: "baseline" }}>
      <Typography sx={{ fontSize: 10.5, color: 'text.secondary', fontFamily: MONO, width: 110, flexShrink: 0 }}>
        {label}
      </Typography>
      <Mono sx={{ fontSize: 12.5, wordBreak: 'break-all' }}>{value}</Mono>
    </Stack>
  );
}

type ToastFn = (t: string, o?: { kind?: 'ok' | 'err' | 'info'; detail?: string }) => void;

/** Gateway-global settings: `settings get/set/delete --global`. */
function GlobalSettingsPanel({ scope, toast }: { scope: Scope; toast: ToastFn }) {
  const settings = useAsync(() => api.globalSettings(scope), { deps: [scope.gateway] });
  const [edit, setEdit] = useState<{ key: string; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deleteKey, setDeleteKey] = useState<string | null>(null);
  const entries = Object.entries(settings.data?.settings ?? {});

  const save = async () => {
    if (!edit) return;
    setBusy(true);
    setError('');
    try {
      await api.setGlobalSetting(edit.key.trim(), edit.value.trim(), scope);
      toast(`global setting · ${edit.key.trim()}`);
      setEdit(null);
      settings.reload();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <Panel>
      <SectionLabel
        right={
          <Stack direction="row" spacing={0.5}>
            <HintTip title="set a gateway-global setting" command={cliFor.global.settingsSet('<key>', '<value>', scope)}>
              <Button size="small" color="inherit" onClick={() => setEdit({ key: '', value: '' })}>
                set
              </Button>
            </HintTip>
            <IconButton size="small" onClick={settings.reload}>
              <RefreshRoundedIcon fontSize="small" />
            </IconButton>
          </Stack>
        }
      >
        gateway settings · global
      </SectionLabel>
      {settings.loading ? <LoadingBlock rows={2} /> : null}
      {settings.error ? <ErrorNote message={settings.error} onRetry={settings.reload} /> : null}
      <Stack spacing={0.5}>
        {entries.map(([key, value]) => (
          <Stack key={key} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Mono sx={{ fontSize: 11.5, flex: 1, minWidth: 0, wordBreak: 'break-all' }}>{key}</Mono>
            <Mono dim={value === '<unset>'} sx={{ fontSize: 11.5 }}>
              {value}
            </Mono>
            <HintTip title="edit this setting" command={cliFor.global.settingsSet(key, '<value>', scope)}>
              <IconButton size="small" onClick={() => setEdit({ key, value: value === '<unset>' ? '' : value })}>
                <EditRoundedIcon sx={{ fontSize: 15 }} />
              </IconButton>
            </HintTip>
            <HintTip title="delete this setting" command={cliFor.global.settingsDelete(key, scope)}>
              <IconButton size="small" color="error" onClick={() => setDeleteKey(key)}>
                <DeleteOutlineRoundedIcon sx={{ fontSize: 15 }} />
              </IconButton>
            </HintTip>
          </Stack>
        ))}
      </Stack>

      <Dialog open={Boolean(edit)} onClose={() => setEdit(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 16 }}>global setting</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <TextField
              label="key"
              size="small"
              value={edit?.key ?? ''}
              onChange={(e) => setEdit((s) => (s ? { ...s, key: e.target.value } : s))}
              helperText="lowercase letters, digits, underscores"
              fullWidth
            />
            <TextField
              label="value"
              size="small"
              value={edit?.value ?? ''}
              onChange={(e) => setEdit((s) => (s ? { ...s, value: e.target.value } : s))}
              fullWidth
            />
            {error ? <ErrorNote message={error} /> : null}
            <Mono dim sx={{ fontSize: 11 }}>
              {cliFor.global.settingsSet(edit?.key || '<key>', edit?.value || '<value>', scope)}
            </Mono>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEdit(null)}>cancel</Button>
          <Button
            variant="contained"
            disabled={busy || !/^[a-z][a-z0-9_]{0,63}$/.test(edit?.key.trim() ?? '') || !edit?.value.trim()}
            onClick={save}
          >
            {busy ? 'saving…' : 'save'}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteKey)}
        title={`delete global setting ${deleteKey ?? ''}`}
        body={<Typography sx={{ fontSize: 13 }}>The key falls back to its default for every sandbox.</Typography>}
        confirmLabel="delete setting"
        danger
        command={deleteKey ? cliFor.global.settingsDelete(deleteKey, scope) : undefined}
        onCancel={() => setDeleteKey(null)}
        onConfirm={async () => {
          if (!deleteKey) return;
          try {
            await api.deleteGlobalSetting(deleteKey, scope);
            toast(`global setting deleted · ${deleteKey}`);
            settings.reload();
          } catch (err) {
            toast('delete failed', { kind: 'err', detail: (err as Error).message });
          }
          setDeleteKey(null);
        }}
      />
    </Panel>
  );
}

/** Gateway-global policy lock: `policy get/set/list/delete --global`. */
function GlobalPolicyPanel({ scope, toast }: { scope: Scope; toast: ToastFn }) {
  const policy = useAsync(() => api.globalPolicy(scope), { deps: [scope.gateway] });
  const history = useAsync(() => api.globalPolicyHistory(scope), { deps: [scope.gateway] });
  const [yaml, setYaml] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmUnlock, setConfirmUnlock] = useState(false);
  // After unlock the CLI still returns the last revision, marked superseded.
  const locked = policy.data?.status === 'loaded';

  const apply = async () => {
    if (yaml === null) return;
    setBusy(true);
    setError('');
    try {
      await api.setGlobalPolicy(yaml, scope);
      toast('global policy applied');
      setYaml(null);
      policy.reload();
      history.reload();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <Panel>
      <SectionLabel
        right={
          <Stack direction="row" spacing={0.5}>
            <HintTip title="set the gateway-global policy" command={cliFor.global.policySet(scope)}>
              <Button size="small" color="inherit" onClick={() => setYaml(locked ? yamlStringify(policy.data) : 'version: 1\n')}>
                set
              </Button>
            </HintTip>
            {locked ? (
              <HintTip title="remove the global policy lock" command={cliFor.global.policyDelete(scope)}>
                <Button size="small" color="error" onClick={() => setConfirmUnlock(true)}>
                  unlock
                </Button>
              </HintTip>
            ) : null}
          </Stack>
        }
      >
        global policy
      </SectionLabel>
      {policy.loading ? <LoadingBlock rows={2} /> : null}
      {policy.error ? <ErrorNote message={policy.error} onRetry={policy.reload} /> : null}
      {locked ? (
        <Stack spacing={1}>
          <Mono dim sx={{ fontSize: 11 }}>
            locked · applies to every sandbox · {history.data?.revisions?.length ?? 0} revision(s)
          </Mono>
          <CodeBlock value={yamlStringify(policy.data)} maxHeight={180} title="effective global policy" />
        </Stack>
      ) : (
        <Typography sx={{ fontSize: 12, color: 'text.secondary', lineHeight: 1.6 }}>
          no global policy — each sandbox controls its own. Setting one locks policy control at the gateway.
        </Typography>
      )}

      <Dialog open={yaml !== null} onClose={() => setYaml(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontSize: 16 }}>set global policy</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5}>
            <TextField
              multiline
              minRows={12}
              maxRows={24}
              value={yaml ?? ''}
              onChange={(e) => setYaml(e.target.value)}
              slotProps={{ input: { sx: { fontFamily: MONO, fontSize: 12 } } }}
              fullWidth
            />
            {error ? <ErrorNote message={error} /> : null}
            <Mono dim sx={{ fontSize: 11 }}>{cliFor.global.policySet(scope)}</Mono>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setYaml(null)}>cancel</Button>
          <Button variant="contained" disabled={busy || !yaml?.trim()} onClick={apply}>
            {busy ? 'applying…' : 'apply globally'}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={confirmUnlock}
        title="remove the global policy lock"
        body={
          <Typography sx={{ fontSize: 13 }}>
            Sandboxes regain control of their own policy. The stored global revisions are deleted.
          </Typography>
        }
        confirmLabel="remove lock"
        danger
        command={cliFor.global.policyDelete(scope)}
        onCancel={() => setConfirmUnlock(false)}
        onConfirm={async () => {
          try {
            await api.deleteGlobalPolicy(scope);
            toast('global policy lock removed');
            policy.reload();
            history.reload();
          } catch (err) {
            toast('unlock failed', { kind: 'err', detail: (err as Error).message });
          }
          setConfirmUnlock(false);
        }}
      />
    </Panel>
  );
}
