import 'server-only';
import { loadDocument } from '@/lib/load-document';
import { formatRupiah, subtractDecimal } from '@/lib/format';
import type { serverApi } from '@/lib/server-api';
import type { SalesOrder, SalesType } from './types';

type Api = Awaited<ReturnType<typeof serverApi>>;

/** Satu harga yang bisa dipilih di baris Sales Order. */
export interface PriceOption {
  value: string;
  label: string;
  /** Sisa yang belum dipesan. Null: tidak dibatasi. */
  remaining: string | null;
}

export type OrderSource =
  | { source: 'QUOTATION'; id: string }
  | { source: 'AGREEMENT'; id: string }
  | { source: 'PRICE_LIST'; salesType: SalesType; customerId: string };

export interface PriceOptions {
  customer: string;
  options: PriceOption[];
}

export async function loadPrices(api: Api, from: OrderSource): Promise<PriceOptions> {
  if (from.source === 'QUOTATION') {
    const quotation = await loadDocument(
      api.GET('/api/v1/quotations/{id}', { params: { path: { id: from.id } } }),
    );
    return {
      customer: quotation.customer.name,
      options: quotation.lines.map((line) => ({
        value: line.id,
        label: `${line.description}, ${formatRupiah(line.unitPrice)} per ${line.uom}`,
        remaining: subtractDecimal(line.qty, line.orderedQty),
      })),
    };
  }
  if (from.source === 'AGREEMENT') {
    const agreement = await loadDocument(
      api.GET('/api/v1/price-agreements/{id}', { params: { path: { id: from.id } } }),
    );
    return {
      customer: agreement.customer?.name ?? '',
      options: agreement.lines.map((line) => ({
        value: line.id,
        label: `${line.item.code} ${line.item.name}, ${formatRupiah(line.unitPrice)} per ${line.item.uom}`,
        remaining: line.maxQty && subtractDecimal(line.maxQty, line.orderedQty),
      })),
    };
  }
  const { data } = await api.GET('/api/v1/price-agreements/current', {
    params: { query: { salesType: from.salesType, customerId: from.customerId } },
  });
  return {
    customer: '',
    options: (data ?? []).map((price) => ({
      value: price.priceLineId,
      label: `${price.item.code} ${price.item.name}, ${formatRupiah(price.unitPrice)} per ${price.item.uom}`,
      remaining: null,
    })),
  };
}

export const sourceOf = (order: SalesOrder): OrderSource =>
  order.source === 'PRICE_LIST'
    ? { source: order.source, salesType: order.salesType, customerId: order.customer.id }
    : { source: order.source, id: order.sourceDocument!.id };
