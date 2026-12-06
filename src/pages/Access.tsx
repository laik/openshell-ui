import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  MenuItem,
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
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import PersonRoundedIcon from '@mui/icons-material/PersonRounded';
import GroupsRoundedIcon from '@mui/icons-material/GroupsRounded';
import DnsRoundedIcon from '@mui/icons-material/DnsRounded';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import BadgeRoundedIcon from '@mui/icons-material/BadgeRounded';
import { useNavigate } from 'react-router-dom';

import { api, type Scope } from '../api/client';
import { useAsync } from '../hooks';
import { useShell } from '../Shell';
import { cliFor } from '../lib/cli';
import { MONO } from '../theme';
import {
  ConfirmDialog,
  ErrorNote,
  HintTip,
  LoadingBlock,
  Mono,
  PageHeader,
  Panel,
  PhaseChip,
  SectionLabel,
} from '../components/ui';

export default function Access() {
  const { scope, gateway, workspace, toast } = useShell();
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [membersFor, setMembersFor] = useState<string | null>(null);
  const [deleteWorkspace, setDeleteWorkspace] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();
  const ctx = useAsync(() => api.context(scope), { intervalMs: 30000, deps: [scope.gateway, scope.workspace] });
  const workspaces = useAsync(() => api.workspaces(scope), { deps: [scope.gateway, scope.workspace] });

  const whoami = ctx.data?.whoami;
  const status = ctx.data?.status;

  // My membership per workspace: the member list is admin-readable, so a plain
  // user still learns their own role. Subject falls back to the console session
  // until the gateway principal is known.
  const [myRoles, setMyRoles] = useState<Record<string, string>>({});
  const wsList = workspaces.data?.workspaces ?? [];
  useEffect(() => {
    let live = true;
    const subject = whoami?.subject;
    if (!subject || wsList.length === 0) {
      setMyRoles({});
      return;
    }
    (async () => {
      const roles: Record<string, string> = {};
      await Promise.all(
        wsList.map(async (w) => {
          try {
            const r = await api.workspaceMembers(w.name, scope);
            const me = (r.members ?? []).find((m) => m.subject === subject);
            if (me) roles[w.name] = me.role;
          } catch {
            /* not readable — the badge simply stays off */
          }
        }),
      );
      if (live) setMyRoles(roles);
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whoami?.subject, wsList.map((w) => w.name).join(','), scope.gateway, scope.workspace]);

  const selected = ctx.data?.gateways?.find((g) => g.name === (gateway || ctx.data?.gateways?.find((x) => x.active)?.name));

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="Identity"
        description="Who you are, which gateway answers this console, and the workspaces you can reach."
      />

      <SessionPanel />

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 5 }}>
          <Panel sx={{ height: '100%' }}>
            <SectionLabel
              right={
                <IconButton size="small" onClick={ctx.reload}>
                  <RefreshRoundedIcon fontSize="small" />
                </IconButton>
              }
            >
              principal
            </SectionLabel>
            {ctx.loading ? <LoadingBlock rows={4} /> : null}
            {ctx.error ? <ErrorNote message={ctx.error} onRetry={ctx.reload} /> : null}
            {whoami ? (
              <Stack spacing={1.25}>
                <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                  <Box
                    sx={{
                      width: 44,
                      height: 44,
                      borderRadius: 0.5,
                      display: 'grid',
                      placeItems: 'center',
                      bgcolor: '#76b900',
                      color: '#000000',
                    }}
                  >
                    <PersonRoundedIcon />
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 660, lineHeight: 1.25, fontSize: 15 }}>
                      {whoami.display_name}
                    </Typography>
                    <Mono dim sx={{ fontSize: 11.5 }}>{whoami.identity_provider}</Mono>
                  </Box>
                </Stack>
                <Divider />
                <KV label="subject" value={whoami.subject} />
                <KV label="roles" value={(whoami.roles ?? []).join(', ') || '—'} />
                <KV label="scopes" value={(whoami.scopes ?? []).join(', ') || 'none'} />
              </Stack>
            ) : null}
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, md: 7 }}>
          <Panel sx={{ height: '100%' }}>
            <SectionLabel
              right={
                <Button
                  size="small"
                  endIcon={<ArrowForwardRoundedIcon />}
                  onClick={() => navigate('/gateways')}
                >
                  manage gateways
                </Button>
              }
            >
              gateway session
            </SectionLabel>
            <Stack spacing={1.5}>
              <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <PhaseChip phase={status?.status === 'connected' ? 'Ready' : 'Failed'} />
                <Mono sx={{ fontWeight: 640, fontSize: 14 }}>{selected?.name ?? status?.gateway ?? 'no gateway'}</Mono>
                <Chip
                  label={status?.authentication?.provider ?? 'unknown auth'}
                  size="small"
                  variant="outlined"
                  sx={{ fontFamily: MONO, fontSize: 10.5 }}
                />
                {selected?.is_remote ? (
                  <Chip label="remote" size="small" variant="outlined" sx={{ fontFamily: MONO, fontSize: 10.5 }} />
                ) : null}
              </Stack>
              {status?.error ? <ErrorNote message={status.error} onRetry={ctx.reload} /> : null}
              {ctx.data?.compat && !ctx.data.compat.supported ? (
                <ErrorNote
                  message={`gateway ${ctx.data.compat.gateway_line}.x is outside the supported ${ctx.data.compat.console_line}.x line — some operations may fail`}
                />
              ) : null}
              <Box
                sx={{
                  p: 1.5,
                  borderRadius: 2,
                  border: '1px solid',
                  borderColor: 'divider',
                  bgcolor: 'action.hover',
                }}
              >
                <KV label="server" value={String(status?.server ?? '—')} />
                <Box sx={{ height: 8 }} />
                <KV label="gateway" value={String(status?.gateway ?? selected?.endpoint ?? '—')} />
                <Box sx={{ height: 8 }} />
                <KV label="version" value={`${status?.version ?? '—'} · cli ${ctx.data?.cli_version ?? '?'}`} />
                <Box sx={{ height: 8 }} />
                <KV label="binary" value={ctx.data?.binary ?? '—'} />
              </Box>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <Button size="small" startIcon={<DnsRoundedIcon />} onClick={() => navigate('/gateways')}>
                  gateways
                </Button>
                <Button size="small" startIcon={<TuneRoundedIcon />} onClick={() => navigate('/profiles')}>
                  profiles
                </Button>
                <Typography sx={{ fontSize: 11, color: 'text.secondary', fontFamily: MONO }}>
                  scope: {gateway || 'CLI active'} · {workspace}
                </Typography>
              </Stack>
            </Stack>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12 }}>
          <Panel>
            <SectionLabel
              right={
                <Stack direction="row" spacing={0.5}>
                  <HintTip title="create a workspace" command={cliFor.workspaces.create('<name>', scope)}>
                    <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => setCreatingWorkspace(true)}>
                      new workspace
                    </Button>
                  </HintTip>
                  <IconButton size="small" onClick={workspaces.reload}>
                    <RefreshRoundedIcon fontSize="small" />
                  </IconButton>
                </Stack>
              }
            >
              workspaces
            </SectionLabel>
            {workspaces.loading ? <LoadingBlock rows={2} /> : null}
            {workspaces.error ? <Mono sx={{ color: 'error.main' }}>{workspaces.error}</Mono> : null}
            <Grid container spacing={1.25}>
              {(workspaces.data?.workspaces ?? []).map((w) => {
                const current = w.name === (scope.workspace ?? 'default');
                return (
                  <Grid key={w.name} size={{ xs: 12, sm: 6, md: 4 }}>
                    <Box
                      sx={{
                        p: 1.4,
                        borderRadius: 2,
                        border: '1px solid',
                        borderColor: current ? 'primary.main' : 'divider',
                        bgcolor: current ? 'rgba(118,185,0,0.07)' : 'transparent',
                      }}
                    >
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <GroupsRoundedIcon sx={{ fontSize: 17, color: current ? 'primary.main' : 'text.secondary' }} />
                        <Mono sx={{ fontWeight: 640 }}>{w.name}</Mono>
                        <Chip label={w.status} size="small" variant="outlined" sx={{ fontFamily: MONO }} />
                        {myRoles[w.name] ? (
                          <Chip
                            label={`you: ${myRoles[w.name]}`}
                            size="small"
                            color="primary"
                            variant="outlined"
                            icon={<BadgeRoundedIcon sx={{ fontSize: '13px !important' }} />}
                            sx={{ fontFamily: MONO, fontSize: 10 }}
                          />
                        ) : null}
                        <Box sx={{ flex: 1 }} />
                        <Mono dim sx={{ fontSize: 10.5 }}>
                          {w.id.slice(0, 8)}
                        </Mono>
                        <HintTip title="list workspace members" command={cliFor.workspaces.members(w.name, scope)}>
                          <Button size="small" onClick={() => setMembersFor(w.name)}>
                            members
                          </Button>
                        </HintTip>
                        <HintTip title="delete this workspace" command={cliFor.workspaces.remove(w.name, scope)}>
                          <IconButton size="small" color="error" onClick={() => setDeleteWorkspace(w.name)}>
                            <DeleteOutlineRoundedIcon fontSize="small" />
                          </IconButton>
                        </HintTip>
                      </Stack>
                    </Box>
                  </Grid>
                );
              })}
            </Grid>
            <Typography sx={{ mt: 1.5, fontSize: 12, color: 'text.secondary', lineHeight: 1.6 }}>
              Switch scope from the header — every page re-reads against the selected gateway and workspace.
              Member roles (<Mono>admin</Mono> / <Mono>user</Mono>) are enforced by the gateway per workspace.
            </Typography>
          </Panel>
        </Grid>
      </Grid>

      <CreateWorkspaceDialog
        open={creatingWorkspace}
        scope={scope}
        onClose={() => setCreatingWorkspace(false)}
        onCreated={() => {
          workspaces.reload();
          ctx.reload();
        }}
      />
      {membersFor ? (
        <MembersDialog workspace={membersFor} scope={scope} onClose={() => setMembersFor(null)} />
      ) : null}
      <ConfirmDialog
        open={Boolean(deleteWorkspace)}
        title={`delete workspace ${deleteWorkspace ?? ''}`}
        body={
          <Typography sx={{ fontSize: 13 }}>
            The workspace and its membership are removed. Sandboxes inside it must be deleted first.
          </Typography>
        }
        confirmLabel={deleting ? 'deleting…' : 'delete workspace'}
        danger
        command={deleteWorkspace ? cliFor.workspaces.remove(deleteWorkspace, scope) : undefined}
        onCancel={() => setDeleteWorkspace(null)}
        onConfirm={async () => {
          if (!deleteWorkspace) return;
          setDeleting(true);
          try {
            await api.deleteWorkspace(deleteWorkspace, scope);
            toast(`workspace deleted · ${deleteWorkspace}`);
            setDeleteWorkspace(null);
            workspaces.reload();
            ctx.reload();
          } catch (err) {
            toast('delete failed', { kind: 'err', detail: (err as Error).message });
          }
          setDeleting(false);
        }}
      />
    </Stack>
  );
}

function CreateWorkspaceDialog({
  open,
  scope,
  onClose,
  onCreated,
}: {
  open: boolean;
  scope: Scope;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const valid = /^[a-z0-9]([-a-z0-9]{0,17}[a-z0-9])?$/.test(name);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      await api.createWorkspace(name, scope);
      onCreated();
      setName('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontSize: 16 }}>new workspace</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <TextField
            label="name"
            size="small"
            value={name}
            onChange={(e) => setName(e.target.value.trim())}
            helperText="DNS-1123 label: lowercase letters, digits, hyphens — max 19 chars"
            error={Boolean(name) && !valid}
            fullWidth
          />
          {error ? <ErrorNote message={error} /> : null}
          <HintTip title="command the bridge will run" command={cliFor.workspaces.create(name || '<name>', scope)}>
            <Mono dim sx={{ fontSize: 11 }}>
              {cliFor.workspaces.create(name || '<name>', scope)}
            </Mono>
          </HintTip>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>cancel</Button>
        <Button variant="contained" disabled={!valid || busy} onClick={create}>
          {busy ? 'creating…' : 'create'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function MembersDialog({ workspace, scope, onClose }: { workspace: string; scope: Scope; onClose: () => void }) {
  const members = useAsync(() => api.workspaceMembers(workspace, scope), {
    deps: [workspace, scope.gateway],
  });
  const [subject, setSubject] = useState('');
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removeSubject, setRemoveSubject] = useState<string | null>(null);

  const add = async () => {
    setBusy(true);
    setError('');
    try {
      await api.addWorkspaceMember(workspace, subject.trim(), role, scope);
      setSubject('');
      members.reload();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontSize: 16 }}>
        members · <Mono>{workspace}</Mono>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {members.loading ? <LoadingBlock rows={2} /> : null}
          {members.error ? <ErrorNote message={members.error} onRetry={members.reload} /> : null}
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>subject (OIDC)</TableCell>
                <TableCell>role</TableCell>
                <TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {(members.data?.members ?? []).map((m) => (
                <TableRow key={m.subject} hover>
                  <TableCell>
                    <Mono sx={{ fontSize: 12 }}>{m.subject}</Mono>
                  </TableCell>
                  <TableCell>
                    <Chip
                      label={m.role}
                      size="small"
                      color={m.role === 'admin' ? 'primary' : 'default'}
                      variant="outlined"
                      sx={{ fontFamily: MONO }}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <HintTip
                      title="remove this member"
                      command={cliFor.workspaces.removeMember(workspace, m.subject, scope)}
                    >
                      <IconButton size="small" color="error" onClick={() => setRemoveSubject(m.subject)}>
                        <DeleteOutlineRoundedIcon fontSize="small" />
                      </IconButton>
                    </HintTip>
                  </TableCell>
                </TableRow>
              ))}
              {(members.data?.members ?? []).length === 0 && !members.loading ? (
                <TableRow>
                  <TableCell colSpan={3}>
                    <Mono dim sx={{ fontSize: 12 }}>
                      no members — the gateway admin role still reaches this workspace
                    </Mono>
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>

          <Divider />
          <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
            <TextField
              label="OIDC subject"
              size="small"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              sx={{ flex: 1 }}
              helperText="the principal's `sub` claim (whoami shows yours)"
            />
            <TextField
              select
              label="role"
              size="small"
              value={role}
              onChange={(e) => setRole(e.target.value as 'user' | 'admin')}
              sx={{ width: 110 }}
            >
              <MenuItem value="user">user</MenuItem>
              <MenuItem value="admin">admin</MenuItem>
            </TextField>
            <HintTip
              title="command the bridge will run"
              command={cliFor.workspaces.addMember(workspace, subject || '<subject>', role, scope)}
            >
              <Button variant="contained" disabled={!subject.trim() || busy} onClick={add} sx={{ mt: 0.25 }}>
                {busy ? 'adding…' : 'add'}
              </Button>
            </HintTip>
          </Stack>
          {error ? <ErrorNote message={error} /> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>close</Button>
      </DialogActions>

      <ConfirmDialog
        open={Boolean(removeSubject)}
        title={`remove member ${removeSubject ?? ''}`}
        body={<Typography sx={{ fontSize: 13 }}>They lose access to this workspace immediately.</Typography>}
        confirmLabel="remove member"
        danger
        command={removeSubject ? cliFor.workspaces.removeMember(workspace, removeSubject, scope) : undefined}
        onCancel={() => setRemoveSubject(null)}
        onConfirm={async () => {
          if (!removeSubject) return;
          try {
            await api.removeWorkspaceMember(workspace, removeSubject, scope);
            setRemoveSubject(null);
            members.reload();
          } catch (err) {
            setError((err as Error).message);
            setRemoveSubject(null);
          }
        }}
      />
    </Dialog>
  );
}

/**
 * The console session (IdP sign-in), as opposed to the gateway principal below:
 * granted roles/groups arrive as claims after login; when several roles are
 * granted the operator chooses which one this session operates with.
 */
function SessionPanel() {
  const me = useAsync(() => api.authMe(), { deps: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const u = me.data?.user;
  if (!u) return null;

  const switchRole = async (role: string) => {
    setBusy(true);
    setError('');
    try {
      await api.authRole(role);
      window.dispatchEvent(new Event('openshell:session-changed'));
      me.reload();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <Panel>
      <SectionLabel>console session · post-login identity</SectionLabel>
      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Stack spacing={1}>
            <KV label="name" value={u.name} />
            <KV label="issuer" value={u.issuer} />
            <KV label="granted roles" value={u.roles.join(', ') || '—'} />
            <KV label="groups" value={u.groups.join(', ') || '— (provider emits none)'} />
          </Stack>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Stack spacing={1}>
            <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>
              operate as (session role)
            </Typography>
            {u.roles.length > 1 ? (
              <HintTip
                title="switch the role this console session operates with"
                command={cliFor.gateways.authRole()}
              >
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={u.activeRole}
                  disabled={busy}
                  onChange={(_e, v) => v && switchRole(v)}
                >
                  {u.roles.map((r) => (
                    <ToggleButton key={r} value={r} sx={{ fontFamily: MONO, fontSize: 12 }}>
                      {r}
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              </HintTip>
            ) : (
              <Chip size="small" label={u.activeRole ?? 'no role'} variant="outlined" sx={{ fontFamily: MONO, fontSize: 11, alignSelf: 'flex-start' }} />
            )}
            <Typography sx={{ fontSize: 11, color: 'text.secondary', lineHeight: 1.6 }}>
              Roles and groups are granted by your IdP at sign-in (realm roles / Entra app roles / group claims).
              Switching changes what this session may do; <Mono>admin</Mono> unlocks gateways, policies and deletions.
            </Typography>
            {error ? (
              <Typography role="alert" sx={{ fontSize: 12, color: 'error.main' }}>{error}</Typography>
            ) : null}
          </Stack>
        </Grid>
      </Grid>
    </Panel>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" spacing={2}>
      <Typography sx={{ width: 104, flexShrink: 0, fontSize: 11.5, color: 'text.secondary', lineHeight: 1.6 }}>
        {label}
      </Typography>
      <Mono sx={{ fontSize: 12.2, wordBreak: 'break-all' }}>{value}</Mono>
    </Stack>
  );
}
