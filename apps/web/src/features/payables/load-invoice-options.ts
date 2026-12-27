import 'server-only';
import { loadOptions } from '@/lib/load-options';
import type { serverApi } from '@/lib/server-api';
import type { InvoiceOptions } from './invoice-form';

type Api = Awaited<ReturnType<typeof serverApi>>;

export async function loadInvoiceOptions(api: Api): Promise<InvoiceOptions> {
  const [paymentTerms, vatRates, withholdingRates] = await Promise.all([
    loadOptions.paymentTerms(api),
    loadOptions.taxRates(api, 'VAT_INPUT'),
    loadOptions.taxRates(api, 'WITHHOLDING'),
  ]);
  return { paymentTerms, vatRates, withholdingRates };
}

export async function loadGeneralOptions(api: Api) {
  const [vendors, businessUnits, accounts, departments] = await Promise.all([
    loadOptions.vendors(api),
    loadOptions.businessUnits(api),
    loadOptions.expenseAccounts(api),
    loadOptions.departments(api),
  ]);
  return { vendors, businessUnits, accounts, departments };
}
