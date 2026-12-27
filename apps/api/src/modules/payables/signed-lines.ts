import { Decimal } from '../../platform/db/sql.js';
import type { JournalLineInput } from '../finance/journal.service.js';

type Amount = InstanceType<typeof Decimal>;
type Dimensions = Omit<JournalLineInput, 'accountId' | 'debit' | 'credit'>;

/** Baris jurnal dengan nilai bertanda: positif di debit, negatif di kredit. */
export class SignedLines {
  private readonly lines = new Map<string, { line: JournalLineInput; amount: Amount }>();

  add(accountId: string, dimensions: Dimensions, amount: Amount): void {
    const key = JSON.stringify([accountId, dimensions]);
    const found = this.lines.get(key);
    if (found) found.amount = found.amount.plus(amount);
    else {
      this.lines.set(key, { line: { accountId, ...dimensions, debit: '0', credit: '0' }, amount });
    }
  }

  /** Baris yang saling menghapus tidak ikut. Debit lebih dulu. */
  toInput(): JournalLineInput[] {
    return [...this.lines.values()]
      .filter(({ amount }) => !amount.isZero())
      .sort((a, b) => Number(a.amount.isNegative()) - Number(b.amount.isNegative()))
      .map(({ line, amount }) => ({
        ...line,
        [amount.isNegative() ? 'credit' : 'debit']: amount.abs().toFixed(2),
      }));
  }
}
