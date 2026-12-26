import Alert from '@mui/material/Alert';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable } from '@/components/data-table';
import { PageHeader } from '@/components/page-header';
import { AddDelegationButton } from '@/features/approvals/add-delegation-button';
import { RevokeDelegationButton } from '@/features/approvals/revoke-delegation-button';
import { can, requireUser } from '@/features/auth/current-user';
import { formatDate, today } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Pengganti saya' };

export default async function DelegationsPage() {
  if (!can(await requireUser(), 'approval.decide')) return <AccessDenied />;

  const api = await serverApi();
  const [{ data: delegations }, { data: candidates }] = await Promise.all([
    api.GET('/api/v1/approvals/delegations'),
    api.GET('/api/v1/approvals/delegations/candidates'),
  ]);
  if (!delegations || !candidates) throw new Error('Gagal memuat pengganti approver');

  return (
    <>
      <PageHeader
        title="Pengganti saya"
        action={
          candidates.length > 0 && <AddDelegationButton candidates={candidates} today={today()} />
        }
      />
      <Typography color="textSecondary" sx={{ mb: 2 }}>
        Selama rentang tanggalnya, pengganti bisa memutuskan approval yang ditujukan khusus kepada
        Anda. Anda tetap bisa memutuskannya sendiri.
      </Typography>
      {candidates.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Belum ada user lain dengan semua role dan Business Unit yang sama dengan Anda. Hubungi
          Admin Sistem bila Anda perlu pengganti.
        </Alert>
      )}
      <DataTable
        rows={delegations}
        rowKey={(delegation) => delegation.id}
        emptyText="Tidak ada penunjukan yang berlaku atau akan datang."
        columns={[
          {
            header: 'Pengganti',
            render: ({ givenByMe, delegate, delegator }) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {givenByMe ? delegate : `Anda menggantikan ${delegator}`}
              </Typography>
            ),
          },
          {
            header: 'Berlaku',
            render: ({ startsOn, endsOn }) =>
              `${formatDate(startsOn)} sampai ${formatDate(endsOn)}`,
          },
        ]}
        actions={(delegation) =>
          delegation.givenByMe && (
            <RevokeDelegationButton id={delegation.id} delegate={delegation.delegate} />
          )
        }
      />
    </>
  );
}
