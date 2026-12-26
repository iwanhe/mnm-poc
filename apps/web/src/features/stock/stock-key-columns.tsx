import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { LotChip } from './lot-chip';
import { placeName, type StockBalance } from './types';

type Key = Pick<StockBalance, 'item' | 'location' | 'bin' | 'lot' | 'owner'>;

export function ItemCell({ item }: Pick<Key, 'item'>) {
  return (
    <>
      <Typography component="span" variant="body2" sx={{ fontWeight: 600 }}>
        {item.code}
      </Typography>{' '}
      <Typography component="span" variant="body2">
        {item.name}
      </Typography>
    </>
  );
}

/** Kolom tempat, lot, dan pemilik; sama di saldo dan transaksi. */
export const stockKeyColumns = [
  { header: 'Lokasi', render: placeName },
  {
    header: 'Lot',
    render: ({ lot }: Key) =>
      lot ? (
        <Stack
          component="span"
          direction="row"
          spacing={1}
          sx={{ display: 'inline-flex', whiteSpace: 'nowrap' }}
        >
          <span>{lot.lotNo}</span>
          <LotChip status={lot.qualityStatus} />
        </Stack>
      ) : (
        '-'
      ),
  },
  { header: 'Pemilik', render: ({ owner }: Key) => owner?.name ?? 'Perusahaan' },
];
