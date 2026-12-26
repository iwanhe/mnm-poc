import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { components } from '@mbms/api-client';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { DocumentChip } from '@/components/document-chip';
import { DocumentLayout } from '@/components/document-layout';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { ApprovalPanel } from '@/features/approvals/approval-panel';
import { can, requireUser } from '@/features/auth/current-user';
import { CustomerRequestActions } from '@/features/customers/request-actions';
import { CustomerRequestForm } from '@/features/customers/request-form';
import {
  CUSTOMER_REQUEST_STATUSES,
  CUSTOMER_REQUEST_TYPES,
} from '@/features/customers/request-status';
import { formatDateTime } from '@/lib/format';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Request customer' };

type Data = components['schemas']['CustomerDataDto'];

const VALUES: [string, (data: Data) => string | null][] = [
  ['Nama', (data) => data.name],
  ['NPWP', (data) => data.npwp],
  ['NITKU', (data) => data.nitku],
  ['Alamat', (data) => data.address],
  ['Kota', (data) => data.city],
  ['Nama kontak', (data) => data.contactPerson],
  ['Telepon', (data) => data.phone],
  ['Email', (data) => data.email],
  ['Termin pembayaran', (data) => data.paymentTerm.name],
];

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'customer-request.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const { data: request, response } = await api.GET('/api/v1/customer-requests/{id}', {
    params: { path: { id } },
  });
  if (response.status === 404 || response.status === 400) notFound();
  if (!request) throw new Error('Gagal memuat request customer');

  const { proposed, current, status, mine } = request;
  const editable = mine && (status === 'DRAFT' || status === 'REJECTED');

  return (
    <>
      <PageHeader
        title={request.requestNo}
        action={
          <Stack direction="row" spacing={1}>
            {editable && (
              <CustomerRequestForm
                request={request}
                paymentTerms={await loadOptions.paymentTerms(api)}
              />
            )}
            <CustomerRequestActions
              request={{ id, requestNo: request.requestNo, version: request.version }}
              canSubmit={editable}
              canWithdraw={mine && status === 'SUBMITTED'}
            />
          </Stack>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={request.requestNo}
            title={request.name}
            approvals={request.approvals}
            decidableStepId={request.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={status} labels={CUSTOMER_REQUEST_STATUSES} />,
            ],
            ['Jenis', CUSTOMER_REQUEST_TYPES[request.type]],
            ...(request.customer ? [['Customer', request.customer.code] as const] : []),
            ...VALUES.map(([label, valueOf]) => {
              const before = current && valueOf(current);
              const changed = current !== null && before !== valueOf(proposed);
              return [
                label,
                <>
                  {valueOf(proposed) ?? '-'}
                  {changed && (
                    <Typography variant="body2" color="warning">
                      Sekarang: {before ?? '-'}
                    </Typography>
                  )}
                </>,
              ] as const;
            }),
            ['Pengaju', `${request.requestedBy}, ${formatDateTime(request.createdAt)}`],
          ]}
        />
      </DocumentLayout>
    </>
  );
}
