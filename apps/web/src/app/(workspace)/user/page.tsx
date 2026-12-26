import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { AddUserButton } from '@/features/users/add-user-button';
import { UserActions } from '@/features/users/user-actions';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'User' };

const PAGE_SIZE = 25;

interface Props {
  searchParams: Promise<{ cari?: string | string[]; halaman?: string | string[] }>;
}

export default async function UsersPage({ searchParams }: Props) {
  const me = await requireUser();
  if (!can(me, 'user.read')) return <AccessDenied />;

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

  return (
    <>
      <PageHeader title="User" action={options?.data && <AddUserButton options={options.data} />} />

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

      <DataTable
        rows={items}
        rowKey={(user) => user.id}
        emptyText="Tidak ada user yang cocok."
        columns={[
          {
            header: 'Nama',
            render: (user) => (
              <>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {user.displayName}
                </Typography>
                <Typography variant="body2" color="textSecondary">
                  {user.username}
                </Typography>
              </>
            ),
          },
          {
            header: 'Role',
            render: (user) => user.roles.map((role) => role.name).join(', ') || '-',
          },
          {
            header: 'Business Unit',
            render: (user) => user.businessUnits.map((unit) => unit.code).join(', ') || '-',
          },
          {
            header: 'Status',
            render: (user) => (
              <Chip
                size="small"
                label={user.active ? 'Aktif' : 'Nonaktif'}
                color={user.active ? 'success' : 'default'}
                variant="outlined"
              />
            ),
          },
        ]}
        actions={
          options?.data &&
          ((user) => user.id !== me.id && <UserActions user={user} options={options.data} />)
        }
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        noun="user"
        linkTo={(target) =>
          `/user?${new URLSearchParams({ cari: search, halaman: String(target) })}`
        }
      />
    </>
  );
}
