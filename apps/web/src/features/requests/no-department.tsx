import Alert from '@mui/material/Alert';

export function NoDepartment() {
  return (
    <Alert severity="info">
      Anda belum terdaftar di departemen mana pun, jadi belum bisa mengajukan. Hubungi Admin Sistem.
    </Alert>
  );
}
