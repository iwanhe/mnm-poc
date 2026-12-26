import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ComponentProps, ReactNode } from 'react';
import { DataTable, Pagination } from '@/components/data-table';
import { type FilterSelect, ListFilter } from '@/components/list-filter';
import { PageHeader } from '@/components/page-header';
import { ActiveChip } from '@/components/status-chip';
import type { ListParams } from '@/lib/list-params';
import { ActiveToggle } from './active-toggle';

export const PAGE_SIZE = 25;

interface Row {
  id: string;
  code: string;
  name?: string;
  active: boolean;
  version: number;
}

interface Props<R extends Row> {
  path: string;
  title: string;
  noun: string;
  resource: ComponentProps<typeof ActiveToggle>['resource'];
  params: ListParams;
  data: { items: R[]; total: number };
  filters?: FilterSelect[];
  /** Judul kolom pertama, dan apakah ada kolom nama. */
  codeHeader?: string;
  searchLabel?: string;
  named?: boolean;
  /** Kolom di antara nama dan status. */
  columns?: { header: string; render: (row: R) => ReactNode }[];
  /** Kosong bila user hanya boleh membaca. */
  manage?: { add: ReactNode; edit?: (row: R) => ReactNode } | undefined;
  /** Tombol per baris untuk user yang bukan pengelola. */
  rowAction?: ((row: R) => ReactNode) | undefined;
}

/** Kerangka yang sama untuk semua halaman daftar master. */
export function MasterList<R extends Row>(props: Props<R>) {
  const { path, title, noun, resource, params, data, filters = [], columns = [], manage } = props;
  const { rowAction } = props;
  const { codeHeader = 'Kode', named = true } = props;
  const { searchLabel = named ? 'Cari kode atau nama' : 'Cari kode' } = props;
  return (
    <>
      <PageHeader title={title} action={manage?.add} />
      <ListFilter
        searchLabel={searchLabel}
        search={params.search}
        sort={params.sort}
        selects={[
          ...filters,
          {
            name: 'status',
            label: 'Status',
            value: params.status,
            options: [
              { value: 'aktif', label: 'Aktif' },
              { value: 'nonaktif', label: 'Nonaktif' },
            ],
          },
        ]}
      />
      <DataTable
        rows={data.items}
        rowKey={(row) => row.id}
        emptyText={`Tidak ada ${noun} yang cocok.`}
        sort={{
          value: params.sort,
          linkTo: (sort) => params.linkTo(path, { urut: sort, halaman: '' }),
        }}
        columns={[
          {
            header: codeHeader,
            sortKey: 'code',
            render: (row) => (
              <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: { md: 'nowrap' } }}>
                {row.code}
              </Typography>
            ),
          },
          ...(named ? [{ header: 'Nama', sortKey: 'name', render: (row: R) => row.name }] : []),
          ...columns,
          { header: 'Status', render: (row) => <ActiveChip active={row.active} /> },
        ]}
        {...(!manage && rowAction && { actions: rowAction })}
        {...(manage && {
          actions: (row: R) => (
            <Stack
              direction={{ xs: 'column', md: 'row' }}
              sx={{ justifyContent: 'flex-end', alignItems: 'flex-end' }}
            >
              {manage.edit?.(row)}
              <ActiveToggle
                resource={resource}
                record={{ id: row.id, code: row.code, version: row.version, active: row.active }}
              />
            </Stack>
          ),
        })}
      />
      <Pagination
        page={params.page}
        pageSize={PAGE_SIZE}
        total={data.total}
        noun={noun}
        linkTo={(page) => params.linkTo(path, { halaman: String(page) })}
      />
    </>
  );
}
