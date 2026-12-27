import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { DataTable, Pagination } from '@/components/data-table';
import { DocumentChip } from '@/components/document-chip';
import { ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { optionsOf } from '@/features/master-data/types';
import { RECIPE_STATUSES } from '@/features/production/types';
import { ItemCell } from '@/features/stock/stock-key-columns';
import { listParams, oneOf, type RawParams } from '@/lib/list-params';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Recipe' };

const PATH = '/produksi/recipe';
const PAGE_SIZE = 25;

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'recipe.read')) return <AccessDenied />;

  const raw = await searchParams;
  const { search, page, linkTo } = listParams(raw);
  const status = oneOf(RECIPE_STATUSES, raw.tahap);
  const api = await serverApi();
  const { data } = await api.GET('/api/v1/recipes', {
    params: { query: { search, page, pageSize: PAGE_SIZE, ...(status && { status }) } },
  });
  if (!data) throw new Error('Gagal memuat recipe');

  return (
    <>
      <PageHeader
        title="Recipe"
        action={
          can(user, 'recipe.create') && (
            <Button variant="contained" href={`${PATH}/baru`}>
              Buat recipe
            </Button>
          )
        }
      />
      <ListFilter
        searchLabel="Cari nomor atau item"
        search={search}
        selects={[
          {
            name: 'tahap',
            label: 'Punya versi',
            value: status ?? '',
            options: optionsOf(RECIPE_STATUSES),
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText="Tidak ada recipe yang cocok."
        columns={[
          {
            header: 'Nomor',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                <Link href={`${PATH}/${(row.approved ?? row.latest).id}`}>{row.recipeNo}</Link>
              </Typography>
            ),
          },
          { header: 'Item yang dibuat', render: (row) => <ItemCell item={row.item} /> },
          { header: 'Business Unit', render: (row) => row.businessUnit.name },
          {
            header: 'Berlaku',
            render: (row) => (row.approved ? `v${row.approved.versionNo}` : 'Belum ada'),
          },
          {
            header: 'Versi terbaru',
            render: (row) => (
              <Link href={`${PATH}/${row.latest.id}`} sx={{ whiteSpace: 'nowrap' }}>
                v{row.latest.versionNo}{' '}
                <DocumentChip status={row.latest.status} labels={RECIPE_STATUSES} />
              </Link>
            ),
          },
        ]}
      />
      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun="recipe"
        linkTo={(target) => linkTo(PATH, { halaman: String(target) })}
      />
    </>
  );
}
