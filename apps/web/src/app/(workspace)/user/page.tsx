import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { can, requireUser } from '@/features/auth/current-user';
import { AddUserButton } from '@/features/users/add-user-button';
import { UserActions } from '@/features/users/user-actions';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'User' };

const PAGE_SIZE = 25;
const wide = { display: { xs: 'none', md: 'table-cell' } };
const narrow = { display: { md: 'none' } };

interface Props {
  searchParams: Promise<{ cari?: string | string[]; halaman?: string | string[] }>;
}

export default async function UsersPage({ searchParams }: Props) {
  const me = await requireUser();
  if (!can(me, 'user.read')) {
    return <Alert severity="warning">Anda tidak punya hak untuk melihat daftar user.</Alert>;
  }

  const params = await searchParams;
  const search = String(params.cari ?? '').slice(0, 100);
  const page = Math.min(Math.max(Math.trunc(Number(params.halaman)) || 1, 1), 10_000);

  const api = await serverApi();
  const canManage = can(me, 'user.manage');
  const [users, options] = await Promise.all([
    api.GET('/api/v1/users', { params: { query: { search, page, pageSize: PAGE_SIZE } } }),
    canManage ? api.GET('/api/v1/users/form-options') : undefined,
  ]);
  if (!users.data || (canManage && !options?.data)) throw new Error('Gagal memuat daftar user');

  const { items, total } = users.data;
  const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const linkTo = (target: number) =>
    `/user?${new URLSearchParams({ cari: search, halaman: String(target) })}`;

  return (
    <>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography component="h1" variant="h5">
          User
        </Typography>
        {options?.data && <AddUserButton options={options.data} />}
      </Stack>

      <Stack component="form" role="search" direction="row" spacing={1} sx={{ mb: 2 }}>
        <TextField
          key={search}
          name="cari"
          label="Cari username atau nama"
          size="small"
          defaultValue={search}
          sx={{ flexGrow: 1, maxWidth: 400 }}
          slotProps={{ htmlInput: { maxLength: 100 } }}
        />
        <Button type="submit">Cari</Button>
      </Stack>

      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Nama</TableCell>
            <TableCell sx={wide}>Role</TableCell>
            <TableCell sx={wide}>Business Unit</TableCell>
            <TableCell sx={wide}>Status</TableCell>
            <TableCell />
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((user) => {
            const roles = user.roles.map((role) => role.name).join(', ') || '-';
            const units = user.businessUnits.map((unit) => unit.code).join(', ') || '-';
            const status = (
              <Chip
                size="small"
                label={user.active ? 'Aktif' : 'Nonaktif'}
                color={user.active ? 'success' : 'default'}
                variant="outlined"
              />
            );
            return (
              <TableRow key={user.id}>
                <TableCell sx={{ overflowWrap: 'anywhere' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {user.displayName}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {user.username}
                  </Typography>
                  <Box sx={narrow}>
                    <Typography variant="body2" gutterBottom>
                      {roles} · {units}
                    </Typography>
                    {status}
                  </Box>
                </TableCell>
                <TableCell sx={wide}>{roles}</TableCell>
                <TableCell sx={wide}>{units}</TableCell>
                <TableCell sx={wide}>{status}</TableCell>
                <TableCell align="right">
                  {options?.data && user.id !== me.id && (
                    <UserActions user={user} options={options.data} />
                  )}
                </TableCell>
              </TableRow>
            );
          })}
          {items.length === 0 && (
            <TableRow>
              <TableCell colSpan={5}>Tidak ada user yang cocok.</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <Stack direction="row" spacing={1} sx={{ mt: 2, alignItems: 'center' }}>
        <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
          {total} user, halaman {page} dari {pages}
        </Typography>
        {page > 1 && <Button href={linkTo(page - 1)}>Sebelumnya</Button>}
        {page < pages && <Button href={linkTo(page + 1)}>Berikutnya</Button>}
      </Stack>
    </>
  );
}
