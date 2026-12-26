import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TableSortLabel from '@mui/material/TableSortLabel';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

const wide = { display: { xs: 'none', md: 'table-cell' } };
const narrow = { display: { md: 'none' } };

interface Column<Row> {
  header: string;
  render: (row: Row) => ReactNode;
  /** Nama urutan di API. Kosong berarti kolomnya tidak bisa diurutkan. */
  sortKey?: string;
  /** Kanan untuk angka. */
  align?: 'inherit' | 'right';
}

interface Props<Row> {
  /** Kolom pertama mengenali barisnya. Di layar HP, kolom lain ditumpuk di bawahnya. */
  columns: [Column<Row>, ...Column<Row>[]];
  rows: Row[];
  rowKey: (row: Row) => string;
  actions?: ((row: Row) => ReactNode) | undefined;
  emptyText: string;
  /** Urutan sekarang, misalnya `name` atau `-name`, dan alamat untuk urutan lain. */
  sort?: { value: string; linkTo: (sort: string) => string };
}

/** Tabel untuk Server Component. Filter dan halaman disimpan di URL dan dikerjakan API. */
export function DataTable<Row>({ columns, rows, rowKey, actions, emptyText, sort }: Props<Row>) {
  const [first, ...others] = columns;
  if (rows.length === 0) return <Typography sx={{ py: 2 }}>{emptyText}</Typography>;

  return (
    <Table size="small">
      <TableHead sx={{ display: { xs: 'none', md: 'table-header-group' } }}>
        <TableRow>
          {columns.map(({ header, sortKey, align = 'inherit' }) => {
            if (!sort || !sortKey) {
              return (
                <TableCell key={header} align={align}>
                  {header}
                </TableCell>
              );
            }
            const descending = sort.value === `-${sortKey}`;
            const active = descending || sort.value === sortKey;
            const direction = descending ? 'desc' : 'asc';
            return (
              <TableCell key={header} sortDirection={active && direction}>
                <TableSortLabel
                  component="a"
                  href={sort.linkTo(sort.value === sortKey ? `-${sortKey}` : sortKey)}
                  active={active}
                  direction={direction}
                >
                  {header}
                </TableSortLabel>
              </TableCell>
            );
          })}
          {actions && <TableCell align="right">Aksi</TableCell>}
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={rowKey(row)}>
            <TableCell sx={{ overflowWrap: 'anywhere', px: { xs: 0, md: 2 } }}>
              {first.render(row)}
              <Box sx={narrow}>
                {others.map(({ header, render }) => (
                  <Box key={header} sx={{ mt: 0.5 }}>
                    <Typography component="span" variant="body2" color="textSecondary">
                      {header}:{' '}
                    </Typography>
                    {render(row)}
                  </Box>
                ))}
              </Box>
            </TableCell>
            {others.map(({ header, render, align = 'inherit' }) => (
              <TableCell
                key={header}
                align={align}
                // Angka dan satuannya tetap satu baris.
                sx={{ ...wide, ...(align === 'right' && { whiteSpace: 'nowrap' }) }}
              >
                {render(row)}
              </TableCell>
            ))}
            {actions && (
              <TableCell
                align="right"
                sx={{ px: { xs: 0, md: 2 }, verticalAlign: { xs: 'top', md: 'middle' } }}
              >
                {actions(row)}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  /** Nama datanya, misalnya "user". */
  noun: string;
  linkTo: (page: number) => string;
}

export function Pagination({ page, pageSize, total, noun, linkTo }: PaginationProps) {
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  return (
    <Stack direction="row" spacing={1} sx={{ mt: 2, alignItems: 'center' }}>
      <Typography variant="body2" color="textSecondary" sx={{ flexGrow: 1 }}>
        {total} {noun}, halaman {page} dari {pages}
      </Typography>
      {page > 1 && <Button href={linkTo(page - 1)}>Sebelumnya</Button>}
      {page < pages && <Button href={linkTo(page + 1)}>Berikutnya</Button>}
    </Stack>
  );
}
