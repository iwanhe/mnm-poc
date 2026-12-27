import 'server-only';
import { optionOf } from '@/features/master-data/types';
import { loadOptions } from '@/lib/load-options';
import type { serverApi } from '@/lib/server-api';
import type { ManualJournalOptions } from './manual-journal-form';

export async function loadManualJournalOptions(
  api: Awaited<ReturnType<typeof serverApi>>,
): Promise<ManualJournalOptions> {
  const [accounts, businessUnits, departments] = await Promise.all([
    api.GET('/api/v1/manual-journals/accounts'),
    loadOptions.businessUnits(api),
    loadOptions.departments(api),
  ]);
  if (!accounts.data) throw new Error('Gagal memuat akun');
  return { accounts: accounts.data.map(optionOf), businessUnits, departments };
}
