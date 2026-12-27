import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { AccessDenied } from '@/components/access-denied';
import { PageHeader } from '@/components/page-header';
import { can, requireUser } from '@/features/auth/current-user';
import { loadPrices, type OrderSource } from '@/features/sales/price-options';
import { PriceListSource } from '@/features/sales/price-list-source';
import { SalesOrderForm } from '@/features/sales/sales-order-form';
import { SALES_TYPES } from '@/features/sales/types';
import { first, oneOf, type RawParams } from '@/lib/list-params';
import { loadOptions } from '@/lib/load-options';
import { serverApi } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Sales Order baru' };

function requested(raw: RawParams): { from?: OrderSource; cancelPath: string } {
  const quotation = first(raw.quotation);
  if (quotation) {
    return {
      from: { source: 'QUOTATION', id: quotation },
      cancelPath: `/penjualan/quotation/${quotation}`,
    };
  }
  const agreement = first(raw.agreement);
  if (agreement) {
    return {
      from: { source: 'AGREEMENT', id: agreement },
      cancelPath: `/penjualan/harga/${agreement}`,
    };
  }
  const salesType = oneOf(SALES_TYPES, raw.tipe);
  const customerId = first(raw.customer);
  return {
    ...(salesType && customerId && { from: { source: 'PRICE_LIST', salesType, customerId } }),
    cancelPath: '/penjualan/so',
  };
}

export default async function Page({ searchParams }: { searchParams: Promise<RawParams> }) {
  const user = await requireUser();
  if (!can(user, 'sales-order.create')) return <AccessDenied />;
  const { from, cancelPath } = requested(await searchParams);
  const api = await serverApi();
  if (!from) {
    return (
      <>
        <PageHeader title="Sales Order dari price list" />
        <PriceListSource customers={await loadOptions.customers(api)} />
      </>
    );
  }
  const [{ customer, options }, customers, paymentTerms] = await Promise.all([
    loadPrices(api, from),
    from.source === 'PRICE_LIST' ? loadOptions.customers(api) : [],
    from.source === 'PRICE_LIST' ? loadOptions.paymentTerms(api) : [],
  ]);
  const name =
    from.source === 'PRICE_LIST'
      ? customers.find(({ value }) => value === from.customerId)?.label
      : customer;
  return (
    <>
      <PageHeader title={`Sales Order untuk ${name ?? 'customer'}`} />
      {options.length === 0 ? (
        <Alert severity="info">
          Belum ada price list yang berlaku untuk customer dan tipe penjualan ini.
        </Alert>
      ) : (
        <SalesOrderForm
          from={from}
          prices={options}
          paymentTerms={paymentTerms}
          cancelPath={cancelPath}
        />
      )}
    </>
  );
}
