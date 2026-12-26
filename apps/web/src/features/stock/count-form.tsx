'use client';

import { DocumentForm } from '@/components/document-form';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import { formatDecimal } from '@/lib/format';
import type { StockCount } from './count-types';
import { placeName } from './types';

type Line = StockCount['lines'][number];

const describe = ({ balance, tagNo, systemQty }: Line) =>
  [
    tagNo,
    `${balance.item.code} ${balance.item.name}`,
    placeName(balance),
    ...(balance.lot ? [`lot ${balance.lot.lotNo}`] : []),
    ...(balance.owner ? [`milik ${balance.owner.name}`] : []),
    `sistem ${formatDecimal(systemQty)} ${balance.item.uom}`,
  ].join(' | ');

export function CountForm({ count }: { count: StockCount }) {
  const path = `/stok/opname/${count.id}`;
  return (
    <DocumentForm
      fields={[
        {
          type: 'text',
          name: 'baNo',
          label: 'Nomor berita acara',
          value: count.baNo ?? '',
          maxLength: 50,
          helperText: 'Wajib sebelum diajukan',
        },
      ]}
      fixedLines
      lines={count.lines}
      lineFields={(line) => [
        {
          type: 'fixed',
          name: 'tag',
          label: 'Yang dihitung',
          value: line ? describe(line) : '',
          wide: true,
        },
        {
          type: 'text',
          name: 'countedQty',
          label: 'Hasil hitung',
          value: line?.countedQty ? formatDecimal(line.countedQty) : '',
          maxLength: 20,
          inputMode: 'decimal',
          helperText: 'Kosong berarti belum dihitung',
        },
        {
          type: 'text',
          name: 'varianceNote',
          label: 'Catatan selisih',
          value: line?.varianceNote ?? '',
          maxLength: 500,
        },
      ]}
      save={async ({ optional }, values) =>
        outcomeOf(
          browserApi.PUT('/api/v1/stock-counts/{id}/lines', {
            params: { path: { id: count.id } },
            body: {
              version: count.version,
              baNo: optional('baNo'),
              lines: values.map((value, index) => ({
                lineId: count.lines[index]!.id,
                countedQty: value.optionalDecimal('countedQty'),
                varianceNote: value.optional('varianceNote'),
              })),
            },
          }),
        )
      }
      nextPath={() => path}
      cancelPath={path}
    />
  );
}
