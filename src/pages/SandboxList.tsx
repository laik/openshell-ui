import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Autocomplete,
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
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha, styled } from '@mui/material/styles';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import StopRoundedIcon from '@mui/icons-material/StopRounded';
import PauseRoundedIcon from '@mui/icons-material/PauseRounded';
import BoltRoundedIcon from '@mui/icons-material/BoltRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { stringify as yamlStringify } from 'yaml';

import { api, type CreateSandboxBody } from '../api/client';
import { useAsync, useNow } from '../hooks';
import { useShell } from '../Shell';
import { MONO } from '../theme';
import { allowedActions, failureHint, isLive, phaseStyle } from '../lib/phases';
import { fullTime, relativeTime } from '../lib/format';
import { cliFor } from '../lib/cli';
import {
  CommandPreview,
  ConfirmDialog,
  EmptyState,
  ErrorNote,
  HintTip,
  IconAction,
  LoadingBlock,
  Mono,
  PageHeader,
  Panel,
  PhaseChip,
} from '../components/ui';

const THIN = 3;
const Track = styled('span')(({ theme }) => ({
  height: THIN,
  display: 'block',
  marginTop: 5,
  borderRadius: 99,
  overflow: 'hidden',
  background: alpha(theme.palette.text.primary, 0.12),
}));

const FILTERS = ['all', 'live', 'stopped', 'failed'] as const;
type Filter = (typeof FILTERS)[number];

export default function SandboxList() {
  const navigate = useNavigate();
  const { scope, toast } = useShell();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [allWs, setAllWs] = useState(false);
  const [creating, setCreating] = useState(params.get('new') === '1');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const now = useNow(2000);

  const state = useAsync(() => api.sandboxes(scope, allWs), {
    deps: [scope.gateway, scope.workspace, allWs],
    intervalMs: 4000,
  });
  const templates = useAsync(() => api.templates(scope), { deps: [scope.gateway, scope.workspace] });
  const providers = useAsync(() => api.providers(scope), { deps: [scope.gateway, scope.workspace] });

  const rows = useMemo(() => {
    const all = state.data?.sandboxes ?? [];
    const q = query.trim().toLowerCase();
    return all
      .filter((s) => {
        if (q && !s.name.toLowerCase().includes(q) && !s.id.toLowerCase().includes(q)) return false;
        if (filter === 'live') return isLive(s);
        if (filter === 'stopped') return s.phase === 'Stopped' || s.phase === 'Suspended';
        if (filter === 'failed') return s.phase === 'Failed' || s.phase === 'Error' || Boolean(failureHint(s));
        return true;
      })
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  }, [state.data, query, filter]);

  const runAction = async (name: string, action: 'start' | 'stop' | 'suspend' | 'resume' | 'delete') => {
    setPending(`${name}:${action}`);
    try {
      if (action === 'delete') await api.deleteSandbox(name, scope);
      else await api.sandboxAction(name, action, scope);
      toast(`${action} · ${name}`);
      state.reload();
    } catch (err) {
      toast(`${action} failed`, { kind: 'err', detail: (err as Error).message });
    } finally {
      setPending(null);
    }
  };

  useEffect(() => {
    if (!creating && params.get('new') === '1') {
      params.delete('new');
      setParams(params, { replace: true });
    }
  }, [creating, params, setParams]);

  return (
    <Stack spacing={2.5}>
      <PageHeader
        title="Sandboxes"
        eyebrow={
          <Typography sx={{ fontSize: 11.5, color: 'text.secondary', fontFamily: MONO }}>
            {state.data ? `${rows.length} shown of ${state.data.sandboxes.length}` : 'reading fleet…'} ·{' '}
            {scope.gateway ?? 'active gateway'} / {scope.workspace ?? 'default'}
          </Typography>
        }
        actions={
          <>
            <TextField
              placeholder="filter by name"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              sx={{ width: { xs: '100%', sm: 230 } }}
              slotProps={{
                input: {
                  startAdornment: (
                    <SearchRoundedIcon sx={{ fontSize: 16, color: 'text.secondary', mr: 0.75 }} />
                  ),
                },
              }}
            />
            <HintTip title="refresh the sandbox list" command={cliFor.sandbox.list(scope)}>
              <IconButton onClick={state.reload} sx={{ border: '1px solid', borderColor: 'divider' }}>
                <RefreshRoundedIcon />
              </IconButton>
            </HintTip>
            <HintTip title="new sandbox">
              <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setCreating(true)}>
                new
              </Button>
            </HintTip>
          </>
        }
      />

      <Panel dense sx={{ py: 1.25 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={filter}
            onChange={(_, v) => v && setFilter(v as Filter)}
          >
            {FILTERS.map((f) => (
              <ToggleButton key={f} value={f} sx={{ textTransform: 'capitalize', fontSize: 12.5 }}>
                {f}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <HintTip title="list sandboxes across every workspace" command={cliFor.sandbox.list(scope, true)}>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
              <Switch size="small" checked={allWs} onChange={(_, v) => setAllWs(v)} />
              <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>all workspaces</Typography>
            </Stack>
          </HintTip>
          {state.refreshing ? (
            <Mono dim sx={{ fontSize: 11 }}>
              refreshing…
            </Mono>
          ) : (
            <Mono dim sx={{ fontSize: 11 }}>
              last read {state.lastFetch ? new Date(state.lastFetch).toLocaleTimeString() : '—'}
            </Mono>
          )}
        </Stack>
      </Panel>

      <Panel sx={{ p: 0, overflow: 'hidden' }}>
        {state.loading ? (
          <Box sx={{ p: 2.25 }}>
            <LoadingBlock rows={5} />
          </Box>
        ) : state.error ? (
          <Box sx={{ p: 2.25 }}>
            <ErrorNote
              message={state.error}
              onRetry={state.reload}
              hint="openshell sandbox list -o json — check the gateway is running with `openshell status`"
            />
          </Box>
        ) : rows.length === 0 ? (
          <EmptyState
            title={query || filter !== 'all' ? 'no sandbox matches this filter' : 'no sandboxes yet'}
            hint={
              query || filter !== 'all'
                ? 'clear the filter to see the whole fleet'
                : 'sandboxes are isolated workloads with kernel-enforced file and network policy'
            }
            action={
              <HintTip title="create sandbox">
                <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setCreating(true)}>
                  create sandbox
                </Button>
              </HintTip>
            }
          />
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>name</TableCell>
                  <TableCell>phase</TableCell>
                  <TableCell>provisioning</TableCell>
                  <TableCell>created</TableCell>
                  <TableCell>workspace</TableCell>
                  <TableCell align="right">actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((s) => {
                  const acts = allowedActions(s);
                  const hint = failureHint(s);
                  const step = s.provisioning?.phase ?? '';
                  return (
                    <TableRow
                      key={s.id}
                      hover
                      onClick={() => navigate(`/sandboxes/${s.name}${allWs ? `?ws=${encodeURIComponent(s.workspace)}` : ''}`)}
                      sx={{ cursor: 'pointer' }}
                    >
                      <TableCell>
                        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                          <Mono sx={{ fontWeight: 620, fontSize: 13.5 }}>{s.name}</Mono>
                          {s.created_from_workload_template ? (
                            <Chip
                              label={
                                typeof s.created_from_workload_template === 'string'
                                  ? s.created_from_workload_template
                                  : s.created_from_workload_template.name
                              }
                              size="small"
                              variant="outlined"
                              sx={{ fontFamily: MONO, fontSize: 10 }}
                            />
                          ) : null}
                        </Stack>
                        {hint ? (
                          <Typography sx={{ fontSize: 11, color: 'warning.main', fontFamily: MONO, mt: 0.3 }}>
                            {hint}
                          </Typography>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <PhaseChip phase={s.phase} />
                      </TableCell>
                      <TableCell>
                        <Stack spacing={0.25} sx={{ minWidth: 150 }}>
                          <Mono dim sx={{ fontSize: 11.5 }}>
                            {step || '—'}
                            {s.provisioning?.driver_operation_pending ? ' · pending' : ''}
                          </Mono>
                          <Track>
                            <Box
                              component="span"
                              sx={{
                                display: 'block',
                                height: THIN,
                                borderRadius: 99,
                                width: isLive(s) || step === 'ready' ? '100%' : '28%',
                                background: `linear-gradient(90deg, ${phaseStyle(s.phase).color}, ${phaseStyle(s.phase).color}66)`,
                              }}
                            />
                          </Track>
                        </Stack>
                      </TableCell>
                      <TableCell>
                        <Tooltip title={fullTime(s.created_at)}>
                          <Mono dim sx={{ fontSize: 12 }}>
                            {relativeTime(s.created_at, now)}
                          </Mono>
                        </Tooltip>
                      </TableCell>
                      <TableCell>
                        <Mono dim sx={{ fontSize: 12 }}>{s.workspace}</Mono>
                      </TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={0.5} sx={{ justifyContent: "flex-end" }}>
                          {acts.exec ? (
                            <IconAction
                              title="open terminal"
                              color="primary"
                              onClick={() => {
                                navigate(`/sandboxes/${s.name}?tab=terminal${allWs ? `&ws=${encodeURIComponent(s.workspace)}` : ''}`);
                              }}
                            >
                              <OpenInNewRoundedIcon fontSize="small" />
                            </IconAction>
                          ) : null}
                          {acts.start ? (
                            <IconAction
                              title="start (preserves workspace)"
                              command={cliFor.sandbox.action(s.name, 'start', scope)}
                              color="success"
                              disabled={pending === `${s.name}:start`}
                              onClick={() => runAction(s.name, 'start')}
                            >
                              <PlayArrowRoundedIcon fontSize="small" />
                            </IconAction>
                          ) : null}
                          {acts.resume ? (
                            <IconAction
                              title="resume from memory state"
                              command={cliFor.sandbox.action(s.name, 'resume', scope)}
                              color="success"
                              disabled={pending === `${s.name}:resume`}
                              onClick={() => runAction(s.name, 'resume')}
                            >
                              <BoltRoundedIcon fontSize="small" />
                            </IconAction>
                          ) : null}
                          {acts.suspend ? (
                            <IconAction
                              title="suspend (retain memory)"
                              command={cliFor.sandbox.action(s.name, 'suspend', scope)}
                              color="warning"
                              disabled={pending === `${s.name}:suspend`}
                              onClick={() => runAction(s.name, 'suspend')}
                            >
                              <PauseRoundedIcon fontSize="small" />
                            </IconAction>
                          ) : null}
                          {acts.stop ? (
                            <IconAction
                              title="stop (preserve workspace)"
                              command={cliFor.sandbox.action(s.name, 'stop', scope)}
                              color="warning"
                              disabled={pending === `${s.name}:stop`}
                              onClick={() => runAction(s.name, 'stop')}
                            >
                              <StopRoundedIcon fontSize="small" />
                            </IconAction>
                          ) : null}
                          <IconAction
                            title="delete sandbox"
                            command={cliFor.sandbox.remove(s.name, scope)}
                            color="error"
                            disabled={pending === `${s.name}:delete`}
                            onClick={() => setConfirmDelete(s.name)}
                          >
                            <DeleteOutlineRoundedIcon fontSize="small" />
                          </IconAction>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Panel>

      <CreateSandboxDialog
        open={creating}
        onClose={() => setCreating(false)}
        templates={templates.data?.templates ?? []}
        providerNames={(providers.data?.providers ?? []).map((p) => p.name)}
        sandboxOptions={(state.data?.sandboxes ?? []).map((s) => ({ name: s.name, workspace: s.workspace }))}
        scope={scope}
        onCreated={(name) => {
          state.reload();
          if (name) navigate(`/sandboxes/${name}`);
        }}
        toast={toast}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={`delete ${confirmDelete}?`}
        body="The sandbox and its workspace are removed. This cannot be undone from the console."
        confirmLabel="delete"
        danger
        command={confirmDelete ? cliFor.sandbox.remove(confirmDelete, scope) : null}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          const name = confirmDelete!;
          setConfirmDelete(null);
          runAction(name, 'delete');
        }}
      />
    </Stack>
  );
}

/** The create form, shared by `createBody` so the preview and submit cannot drift. */
type CreateForm = {
  name: string;
  mode: 'image' | 'template';
  from: string;
  template: string;
  command: string;
  cpu: string;
  memory: string;
  gpu: boolean;
  providers: string[];
  env: string;
  policy: string;
  expose: string;
  detach: boolean;
};

const EMPTY_FORM: CreateForm = {
  name: '',
  mode: 'image',
  from: '',
  template: '',
  command: '',
  cpu: '',
  memory: '',
  gpu: false,
  providers: [],
  env: '',
  policy: '',
  expose: '',
  detach: true,
};

/** Optional --expose port: a single number in 1..65535. Empty means not set. */
function validExpose(port: string): boolean {
  if (!/^\d+$/.test(port)) return false;
  const n = Number(port);
  return n >= 1 && n <= 65535;
}

/** The exact `POST /api/sandboxes` body this dialog sends — used by submit and by the preview. */
function createBody(form: CreateForm): CreateSandboxBody {
  const body: CreateSandboxBody = {
    name: form.name.trim() || undefined,
    command: form.command.trim() || undefined,
    cpu: form.cpu.trim() || undefined,
    memory: form.memory.trim() || undefined,
    gpu: form.gpu || undefined,
    detach: form.detach || !form.command.trim(),
  };
  if (form.mode === 'image' && form.from.trim()) body.from = form.from.trim();
  if (form.mode === 'template') body.template = form.template;
  if (form.providers.length) body.providers = form.providers;
  if (form.policy.trim()) body.policy = form.policy;
  const env = Object.fromEntries(
    form.env
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.indexOf('=');
        return i < 0 ? [l, ''] : [l.slice(0, i), l.slice(i + 1)];
      }),
  );
  if (Object.keys(env).length) body.env = env;
  if (validExpose(form.expose.trim())) body.expose = [form.expose.trim()];
  return body;
}

function CreateSandboxDialog({
  open,
  onClose,
  templates,
  providerNames,
  sandboxOptions,
  scope,
  onCreated,
  toast,
}: {
  open: boolean;
  onClose: () => void;
  templates: Array<{ name: string; image?: string; resources?: { cpu?: string; memory?: string; gpu?: number } }>;
  providerNames: string[];
  sandboxOptions: Array<{ name: string; workspace: string }>;
  scope: { gateway?: string; workspace?: string };
  onCreated: (name: string | null) => void;
  toast: (t: string, o?: { kind?: 'ok' | 'err' | 'info'; detail?: string }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [destination, setDestination] = useState('/sandbox');
  const [confirmDefaults, setConfirmDefaults] = useState(false);
  const policyFileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<CreateForm>(EMPTY_FORM);

  // Fresh form on every open: leftovers from the last create (a provider chip,
  // pasted policy) must not silently ride into a new sandbox.
  useEffect(() => {
    if (open) {
      setForm(EMPTY_FORM);
      setFiles([]);
      setDestination('/sandbox');
      setConfirmDefaults(false);
    }
  }, [open]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  // Load an existing sandbox's live policy into the editor as a starting point.
  // The source may sit in another workspace (all-workspaces list), so read it
  // with its own workspace, not the header scope.
  const copyPolicyFrom = async (src: { name: string; workspace: string }) => {
    try {
      const detail = await api.sandbox(src.name, { ...scope, workspace: src.workspace });
      // `policy get --full` wraps the document ({hash, active_version, policy: …});
      // only the inner document is a valid --policy / policy set payload.
      const doc = (detail.policy as { policy?: unknown } | null)?.policy ?? detail.policy;
      if (!doc) throw new Error(`${src.name} has no policy`);
      set('policy', yamlStringify(doc));
      toast(`policy loaded from ${src.name}`);
    } catch (err) {
      toast('could not load policy', { kind: 'err', detail: (err as Error).message });
    }
  };

  const selectedTemplate = templates.find((t) => t.name === form.template);

  // Nothing filled in: creating would use every gateway default, so show them
  // for confirmation instead of silently spawning a sandbox.
  const allDefaults = files.length === 0 &&
    !form.name.trim() &&
    !form.from.trim() &&
    !form.template &&
    !form.command.trim() &&
    !form.cpu.trim() &&
    !form.memory.trim() &&
    !form.gpu &&
    form.providers.length === 0 &&
    !form.env.trim() &&
    !form.policy.trim() &&
    !form.expose.trim();
  const defaultRows: Array<[string, string]> = [
    ['name', 'auto-generated by the gateway'],
    ['image', 'gateway default image'],
    ['cpu / memory / gpu', 'driver defaults (not set)'],
    ['main process', 'none — detached keep-alive (--detach)'],
    ['policy', 'built-in default-deny'],
    ['providers / env', 'none'],
    ['scope', `${scope.gateway ?? 'active gateway'} / ${scope.workspace ?? 'default workspace'}`],
  ];

  // The body the create call will send, and the command it maps to — rebuilt
  // from the current form so the preview follows every keystroke.
  const invalidName = !!form.name.trim() && !/^[a-z0-9]([-a-z0-9]{0,17}[a-z0-9])?$/.test(form.name.trim());
  const invalidExpose = !!form.expose.trim() && !validExpose(form.expose.trim());
  const bytes = files.reduce((n, file) => n + file.size, 0);
  const uploadError = !files.length ? '' :
    form.command.trim() ? 'Clear the main process and run the command with sandbox exec after upload.' :
    bytes > 32 * 1024 * 1024 || files.length > 32 ? 'Choose up to 32 files totaling 32 MiB.' :
    new Set(files.map(f => f.name)).size !== files.length ? 'Remove duplicate file names.' :
    files.some(f => !/^[\p{L}\p{N}_.@ +()-]{1,128}$/u.test(f.name)) ? 'Rename files with unsupported characters.' :
    !/^\/(?:[\w.@-]+\/)*[\w.@-]*$/.test(destination) || destination.split('/').includes('..') ? 'Use an absolute directory without .. or spaces.' : '';
  const body = useMemo(() => ({
    ...createBody(form),
    upload: files.length ? { files, destination } : undefined,
  }), [form, files, destination]);
  const preview = useMemo(
    () =>
      cliFor.sandbox.create(
        body,
        scope,
        // The selected template's own resources: passing them is what makes the
        // derived-template detour show up when cpu / memory / gpu differ.
        form.mode === 'template' ? (selectedTemplate?.resources ?? null) : null,
      ),
    [body, scope, form.mode, selectedTemplate],
  );

  const submit = async () => {
    setBusy(true);
    try {
      const created = await api.createSandbox(body, scope);
      toast(`created ${(created as { name?: string })?.name ?? 'sandbox'}`);
      onCreated((created as { name?: string })?.name ?? (form.name.trim() || null));
      onClose();
    } catch (err) {
      toast('create failed', { kind: 'err', detail: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ pb: 0.5 }}>New sandbox</DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', lineHeight: 1.55, mb: 2 }}>
          Workspace <Mono>{scope.workspace ?? 'default'}</Mono> · Gateway <Mono>{scope.gateway ?? 'active'}</Mono>
        </Typography>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField
              fullWidth
              label="name"
              placeholder="auto-generated when empty"
              value={form.name}
              error={invalidName}
              helperText={invalidName ? 'Use 1–19 lowercase letters, digits or internal hyphens.' : undefined}
              onChange={(e) => set('name', e.target.value)}
              slotProps={{ htmlInput: { style: { fontFamily: MONO } } }}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <ToggleButtonGroup exclusive size="small" value={form.mode} onChange={(_, v) => v && set('mode', v)}>
              <ToggleButton value="image">image</ToggleButton>
              <ToggleButton value="template">template</ToggleButton>
            </ToggleButtonGroup>
          </Grid>
          {form.mode === 'image' ? (
            <Grid size={{ xs: 12 }}>
              <TextField
                fullWidth
                label="--from"
                placeholder="nvcr.io/nvidia/base/ubuntu:24.04"
                value={form.from}
                onChange={(e) => set('from', e.target.value)}
                helperText="empty uses the gateway default image"
                slotProps={{ htmlInput: { style: { fontFamily: MONO } } }}
              />
            </Grid>
          ) : (
            <Grid size={{ xs: 12 }}>
              <TextField
                select
                fullWidth
                label="--template"
                value={form.template}
                onChange={(e) => {
                  const name = e.target.value;
                  set('template', name);
                  const t = templates.find((x) => x.name === name);
                  set('cpu', t?.resources?.cpu ?? '');
                  set('memory', t?.resources?.memory ?? '');
                }}
                helperText={templates.length ? '' : 'no templates registered in this scope'}
              >
                {templates.map((t) => (
                  <MenuItem key={t.name} value={t.name}>
                    {t.name} {t.image ? `· ${t.image}` : ''}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
          )}
          <Grid size={{ xs: 12 }}>
            <TextField
              fullWidth
              label="main process (after --)"
              placeholder="sleep 3600   ·   python -m http.server 8000"
              value={form.command}
              onChange={(e) => set('command', e.target.value)}
              helperText="empty starts a detached keep-alive sandbox"
              slotProps={{ htmlInput: { style: { fontFamily: MONO } } }}
            />
          </Grid>
          <Grid size={{ xs: 12 }}>
            <Stack spacing={1.25} sx={{ p: 1.75, border: '1px dashed', borderColor: 'divider', borderRadius: 2 }}
              onDragOver={e => e.preventDefault()}
              onDrop={e => {
                e.preventDefault();
                if (!busy) setFiles([...files, ...Array.from(e.dataTransfer.files)]);
              }}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
                <Button component="label" variant="outlined" disabled={busy} startIcon={<UploadFileRoundedIcon />}>
                  Add files
                  <input hidden type="file" multiple onChange={e => {
                    setFiles([...files, ...Array.from(e.target.files ?? [])]);
                    e.target.value = '';
                  }} />
                </Button>
                <Typography variant="body2" color="text.secondary">
                  {files.length ? `${files.length} selected · ${(bytes / 1048576).toFixed(2)} MiB` : 'Drop files here · up to 32 files / 32 MiB'}
                </Typography>
              </Stack>
              {files.length > 0 && <>
                <Stack direction="row" useFlexGap sx={{ gap: 0.75, flexWrap: 'wrap' }}>
                  {files.map((file, i) => <Chip size="small" key={i} label={file.name} disabled={busy}
                    onDelete={() => setFiles(files.filter((_, j) => i !== j))} />)}
                </Stack>
                <TextField label="Destination directory" value={destination} disabled={busy}
                  onChange={e => setDestination(e.target.value)} error={!!uploadError}
                  helperText={uploadError || 'All selected files are uploaded when the sandbox is ready. Git exclusions do not apply.'} />
              </>}
            </Stack>
          </Grid>
          <Grid size={{ xs: 6, sm: 4 }}>
            <TextField
              fullWidth
              label="--cpu"
              placeholder="1"
              value={form.cpu}
              onChange={(e) => set('cpu', e.target.value)}
              helperText={form.mode === 'template' ? `baseline ${selectedTemplate?.resources?.cpu ?? '—'}` : ' '}
              slotProps={{ htmlInput: { style: { fontFamily: MONO } } }}
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 4 }}>
            <TextField
              fullWidth
              label="--memory"
              placeholder="512Mi"
              value={form.memory}
              onChange={(e) => set('memory', e.target.value)}
              helperText={form.mode === 'template' ? `baseline ${selectedTemplate?.resources?.memory ?? '—'}` : ' '}
              slotProps={{ htmlInput: { style: { fontFamily: MONO } } }}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <TextField
              fullWidth
              label="--expose"
              placeholder="port, e.g. 8080"
              value={form.expose}
              error={invalidExpose}
              helperText={invalidExpose
                ? 'Enter a port number between 1 and 65535.'
                : form.expose.trim() && validExpose(form.expose.trim())
                  ? 'the exposed service is reachable directly and does not inherit console login'
                  : 'optional; a single port, 1–65535'}
              onChange={(e) => set('expose', e.target.value)}
              slotProps={{ htmlInput: { style: { fontFamily: MONO } } }}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <Stack direction="row" spacing={1} sx={{ pl: 0.5, alignItems: "center" }}>
              <Switch checked={form.gpu} onChange={(e) => set('gpu', e.target.checked)} />
              <Typography sx={{ fontSize: 13 }}>
                {form.mode === 'template' && selectedTemplate?.resources?.gpu != null
                  ? `--gpu (template: ${selectedTemplate.resources.gpu})`
                  : '--gpu (driver default)'}
              </Typography>
            </Stack>
          </Grid>
          {form.mode === 'template' ? (
            <Grid size={{ xs: 12 }}>
              <Typography sx={{ fontSize: 11.5, color: 'text.secondary', lineHeight: 1.6 }}>
                The CLI forbids <Mono>--template</Mono> together with resource flags. Leaving the baseline unchanged
                creates straight from the template; changing cpu / memory / gpu creates a one-off derived template
                (a full copy with your resources), creates from it, then removes it. The sandbox keeps an{' '}
                <Mono>openshell.io/template-source</Mono> label pointing at the original.
              </Typography>
            </Grid>
          ) : null}
          <Grid size={{ xs: 12 }}>
            <Autocomplete
              multiple
              fullWidth
              disabled={providerNames.length === 0}
              options={providerNames}
              value={form.providers}
              onChange={(_, value) => set('providers', value.map(String))}
              renderValue={(value, getItemProps) =>
                (value as string[]).map((option, index) => (
                  <Chip
                    {...getItemProps({ index })}
                    key={option}
                    label={option}
                    size="small"
                    sx={{ fontFamily: MONO }}
                  />
                ))
              }
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="--provider"
                  placeholder={providerNames.length ? 'pick providers in this workspace' : 'none in this workspace'}
                  helperText={
                    providerNames.length
                      ? `workspace providers: ${providerNames.join(', ')} · credentials are injected as handles, never as raw values`
                      : 'create one on the Profiles page first; credentials are injected as handles, never as raw values'
                  }
                />
              )}
            />
          </Grid>
          <Grid size={{ xs: 12 }}>
            <TextField
              fullWidth
              multiline
              minRows={2}
              label="--env (KEY=VALUE per line)"
              value={form.env}
              onChange={(e) => set('env', e.target.value)}
              helperText="non-secret values only — use providers for API keys"
              slotProps={{ htmlInput: { style: { fontFamily: MONO, fontSize: 12.5 } } }}
            />
          </Grid>
          <Grid size={{ xs: 12 }}>
            <Stack spacing={1}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  ref={policyFileRef}
                  type="file"
                  accept=".yaml,.yml"
                  hidden
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    set('policy', await file.text());
                    e.target.value = '';
                  }}
                />
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  startIcon={<UploadFileRoundedIcon />}
                  onClick={() => policyFileRef.current?.click()}
                >
                  load policy file
                </Button>
                <TextField
                  select
                  size="small"
                  label="copy from sandbox"
                  value=""
                  disabled={sandboxOptions.length === 0}
                  onChange={(e) => {
                    const src = sandboxOptions[Number(e.target.value)];
                    if (src) copyPolicyFrom(src);
                  }}
                  sx={{ minWidth: 200 }}
                >
                  {sandboxOptions.map((s, i) => (
                    <MenuItem key={`${s.workspace}/${s.name}`} value={String(i)}>
                      {s.name} · {s.workspace}
                    </MenuItem>
                  ))}
                </TextField>
                <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>
                  empty = gateway default-deny policy
                </Typography>
              </Stack>
              <TextField
                fullWidth
                multiline
                minRows={3}
                maxRows={12}
                label="--policy (YAML, optional)"
                value={form.policy}
                onChange={(e) => set('policy', e.target.value)}
                placeholder={'version: 1\nnetwork_policies:\n  myrule:\n    endpoints:\n      - host: api.example.com\n        port: 443'}
                helperText="load a file or copy a sandbox policy, then edit — passed to sandbox create as --policy; version: 1 is required"
                slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: MONO, fontSize: 12 } } }}
              />
            </Stack>
          </Grid>
        </Grid>
        <Divider sx={{ my: 2 }} />
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Switch checked={form.detach} onChange={(e) => set('detach', e.target.checked)} />
          <Typography sx={{ fontSize: 13 }}>--detach (do not attach to the main process)</Typography>
        </Stack>
      </DialogContent>
      <CommandPreview command={preview} divider />
      <DialogActions sx={{ p: 2 }}>
        <Button color="inherit" disabled={busy} onClick={onClose}>
          cancel
        </Button>
        <Button
          variant="contained"
          onClick={() => (allDefaults ? setConfirmDefaults(true) : submit())}
          disabled={busy || invalidName || invalidExpose || !!uploadError || (form.mode === 'template' && !form.template)}
        >
          {busy ? (files.length ? 'Creating and uploading…' : 'Creating…') : files.length ? 'Create and upload' : 'Create sandbox'}
        </Button>
      </DialogActions>
    </Dialog>
    <ConfirmDialog
      open={confirmDefaults}
      title="create with all defaults?"
      body={
        <Stack spacing={0.75}>
          <Typography sx={{ fontSize: 13, color: 'text.secondary', mb: 0.5 }}>
            No parameters were filled in — the sandbox will be created with these defaults:
          </Typography>
          {defaultRows.map(([k, v]) => (
            <Stack key={k} direction="row" spacing={1.5} sx={{ alignItems: 'baseline' }}>
              <Mono dim sx={{ fontSize: 11.5, minWidth: 150, flexShrink: 0 }}>
                {k}
              </Mono>
              <Mono sx={{ fontSize: 11.5 }}>{v}</Mono>
            </Stack>
          ))}
        </Stack>
      }
      confirmLabel="create"
      command={preview}
      onCancel={() => setConfirmDefaults(false)}
      onConfirm={() => {
        setConfirmDefaults(false);
        submit();
      }}
    />
    </>
  );
}
