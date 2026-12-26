'use client';

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';

interface Props {
  username: string;
  password: string;
  onClose: () => void;
}

export function TemporaryPasswordDialog({ username, password, onClose }: Props) {
  return (
    <Dialog open fullWidth maxWidth="xs">
      <DialogTitle>Password sementara {username}</DialogTitle>
      <DialogContent>
        <Typography
          component="p"
          variant="h6"
          sx={{ fontFamily: 'monospace', userSelect: 'all', overflowWrap: 'anywhere', mb: 2 }}
        >
          {password}
        </Typography>
        <DialogContentText>
          Berikan langsung kepada {username}. Password ini hanya ditampilkan sekali dan wajib
          diganti saat login pertama.
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} variant="contained">
          Sudah dicatat
        </Button>
      </DialogActions>
    </Dialog>
  );
}
