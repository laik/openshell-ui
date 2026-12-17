import { useState } from 'react';
import { Button, Chip, Link, Stack, Typography } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { api } from '../api/client';
import type { Scope } from '../api/client';
import type { ServiceEndpoint } from '../api/types';
import { MONO } from '../theme';
import { cliFor } from '../lib/cli';
import { CopyButton, HintTip } from './ui';

// Opens / copies / un-exposes a service link. public_url (Keycloak) wins over the
// plain url; deletes must target the workspace the service lives in, not the header scope.
export function ServiceLink({
  svc,
  scope,
  toast,
  onRemoved,
}: {
  svc: ServiceEndpoint;
  scope: Scope;
  toast: (title: string, opts?: { kind?: 'ok' | 'err' | 'info'; detail?: string }) => void;
  onRemoved?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const url = svc.public_url || svc.url;
  const svcScope: Scope = { ...scope, workspace: svc.workspace || scope.workspace };

  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteService(svc.sandbox, svc.service, svcScope);
      toast('service removed');
      onRemoved?.();
    } catch (err) {
      toast('delete failed', { kind: 'err', detail: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', mt: 0.75 }}>
      <Link href={url} target="_blank" rel="noreferrer" sx={{ fontFamily: MONO, fontSize: 12.5 }}>
        {url}
      </Link>
      {svc.public_url ? (
        <Chip label="Keycloak" size="small" variant="outlined" sx={{ fontFamily: MONO }} />
      ) : (
        <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>direct · no console login</Typography>
      )}
      <CopyButton value={url} label="copy" />
      <HintTip
        title={`stop exposing ${svc.service || '(unnamed)'} on ${svc.sandbox}`}
        command={cliFor.sandbox.deleteService(svc.sandbox, svc.service, svcScope)}
      >
        <Button
          size="small"
          color="error"
          startIcon={<DeleteOutlineRoundedIcon sx={{ fontSize: 15 }} />}
          onClick={remove}
          disabled={busy}
        >
          unexpose
        </Button>
      </HintTip>
    </Stack>
  );
}