import type { Option } from '@/components/list-filter';

/** Isian terisi otomatis bila hanya ada satu pilihan. */
export const onlyOption = (options: Option[]) => (options.length === 1 ? options[0]!.value : '');
