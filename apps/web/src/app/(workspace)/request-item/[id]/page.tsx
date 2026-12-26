import Alert from '@mui/material/Alert';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { DocumentChip } from '@/components/document-chip';
import { DocumentLayout } from '@/components/document-layout';
import { FactList } from '@/components/fact-list';
import { PageHeader } from '@/components/page-header';
import { ApprovalPanel } from '@/features/approvals/approval-panel';
import { can, requireUser } from '@/features/auth/current-user';
import { loadItemOptions } from '@/features/items/options';
import { RequestActions } from '@/features/items/request-actions';
import { RequestForm } from '@/features/items/request-form';
import { REQUEST_STATUSES } from '@/features/items/request-status';
import { formatDateTime } from '@/lib/format';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Request item' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, 'item-request.read')) return <AccessDenied />;

  const { id } = await params;
  const api = await serverApi();
  const { data: request, response } = await api.GET('/api/v1/item-requests/{id}', {
    params: { path: { id } },
  });
  // 400 berarti alamatnya bukan id yang sah.
  if (response.status === 404 || response.status === 400) notFound();
  if (!request) throw new Error('Gagal memuat request item');

  const editable = request.mine && (request.status === 'DRAFT' || request.status === 'REJECTED');
  const options = editable ? await loadItemOptions(api) : undefined;

  return (
    <>
      <PageHeader
        title={request.requestNo}
        action={
          <Stack direction="row" spacing={1}>
            {options && <RequestForm request={request} {...options} />}
            <RequestActions
              request={request}
              commands={[
                ...(editable ? (['submit'] as const) : []),
                ...(request.mine && request.status === 'SUBMITTED' ? (['withdraw'] as const) : []),
                ...(can(user, 'master-data.manage') && request.status === 'APPROVED'
                  ? (['create-item'] as const)
                  : []),
              ]}
            />
          </Stack>
        }
      />
      <DocumentLayout
        side={
          <ApprovalPanel
            docNo={request.requestNo}
            title={request.itemName}
            approvals={request.approvals}
            decidableStepId={request.decidableStepId}
          />
        }
      >
        <FactList
          facts={[
            [
              'Status',
              <DocumentChip key="status" status={request.status} labels={REQUEST_STATUSES} />,
            ],
            ['Nama item', request.itemName],
            [
              'Kategori',
              `${request.itemType.code}.${request.itemCategory.code} - ${request.itemCategory.name}`,
            ],
            ['Satuan', request.uom.name],
            ['Masuk stok', request.stockable ? 'Ya' : 'Tidak'],
            ['Alasan dan pemakaian', request.purpose],
            ['Pengaju', `${request.requestedBy}, ${formatDateTime(request.createdAt)}`],
            ...(request.item
              ? [
                  [
                    'Item',
                    <Link key="item" href={`/item?cari=${request.item.code}`}>
                      {request.item.code}
                    </Link>,
                  ] as const,
                ]
              : []),
          ]}
        />
        {request.similarItems.length > 0 && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            Item dengan nama yang mirip sudah ada di kategori ini:
            {request.similarItems.map((item) => (
              <Typography key={item.id} variant="body2">
                {item.code} - {item.name}
              </Typography>
            ))}
          </Alert>
        )}
      </DocumentLayout>
    </>
  );
}
