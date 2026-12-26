'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import type { components } from '@mbms/api-client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';

interface Props {
  candidates: components['schemas']['CandidateDto'][];
  /** Tanggal hari ini di Jakarta, dari server. */
  today: string;
}

export function AddDelegationButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="contained" onClick={() => setOpen(true)}>
        Tunjuk pengganti
      </Button>
      {open && <DelegationDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function DelegationDialog({ candidates, today, onClose }: Props & { onClose: () => void }) {
  const router = useRouter();
  const [startsOn, setStartsOn] = useState(today);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(undefined);
    setPending(true);
    const outcome = await outcomeOf(
      browserApi.POST('/api/v1/approvals/delegations', {
        body: {
          delegateId: String(form.get('delegateId')),
          startsOn,
          endsOn: String(form.get('endsOn')),
        },
      }),
    );
    setPending(false);
    if (!outcome.ok) return setError(outcome.problem);
    onClose();
    router.refresh();
  }

  return (
    <Dialog open onClose={pending ? undefined : onClose} fullWidth maxWidth="xs">
      <form method="post" onSubmit={onSubmit}>
        <DialogTitle>Tunjuk pengganti</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              select
              name="delegateId"
              label="Pengganti"
              defaultValue={candidates.length === 1 ? candidates[0]!.id : ''}
              required
            >
              {candidates.map((candidate) => (
                <MenuItem key={candidate.id} value={candidate.id}>
                  {candidate.displayName}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              type="date"
              label="Mulai"
              value={startsOn}
              onChange={(event) => setStartsOn(event.target.value)}
              required
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today } }}
            />
            <TextField
              type="date"
              name="endsOn"
              label="Sampai"
              helperText="Termasuk tanggal ini"
              required
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: startsOn || today } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={pending}>
            Batal
          </Button>
          <Button type="submit" variant="contained" loading={pending}>
            Simpan
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
