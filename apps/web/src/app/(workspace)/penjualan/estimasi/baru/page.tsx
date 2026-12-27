import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { EstimateForm } from '@/features/sales/estimate-form';
import { formatDecimal } from '@/lib/format';
import { first, type RawParams } from '@/lib/list-params';
import { loadDocument } from '@/lib/load-document';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Hitung biaya' };

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'estimate.create')) return <AccessDenied />;
  const raw = await searchParams;
  const id = first(raw.inquiry);
  const api = await serverApi();
  const inquiry = await loadDocument(
    api.GET('/api/v1/inquiries/{id}', { params: { path: { id } } }),
  );
  const line = inquiry.lines.find((row) => row.id === first(raw.baris));
  if (!line?.estimable || !inquiry.commands.includes('estimate')) {
    redirect(`/penjualan/inquiry/${id}`);
  }
  const materials = await loadDocument(
    api.GET('/api/v1/estimates/materials', { params: { query: { inquiryLineId: line.id } } }),
  );
  return (
    <>
      <PageHeader title="Hitung biaya" />
      <Typography sx={{ mb: 2 }}>
        {inquiry.inquiryNo}: {formatDecimal(line.qty)} {line.uom.code} {line.description}. Jam mesin
        dan tarifnya diambil dari recipe yang berlaku.
      </Typography>
      <EstimateForm inquiryId={id} inquiryLineId={line.id} materials={materials} />
    </>
  );
}
