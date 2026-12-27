import { describe, expect, it } from 'vitest';
import { attempt, readForm } from './form-values';

const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(entries)) data.set(name, value);
  return data;
};

describe('readForm', () => {
  it('membaca isian baris dengan awalannya', () => {
    const line = readForm(
      form({ qty: '9', 'lines.1.qty': '1.000,5', 'lines.1.note': ' ' }),
      'k',
      'lines.1.',
    );
    expect(line.decimal('qty')).toBe('1000.5');
    expect(line.optional('note')).toBeNull();
    expect(line.optionalDecimal('cost')).toBeNull();
  });

  it('angka yang tidak jelas menjadi pesan di isian yang tepat', async () => {
    const line = readForm(form({ 'lines.0.qty': '0.5' }), 'k', 'lines.0.');
    const outcome = await attempt(() => Promise.resolve({ ok: true, data: line.decimal('qty') }));
    expect(outcome).toMatchObject({ ok: false, fields: { 'lines.0.qty': expect.any(String) } });
  });
});

describe('optionalMeasure', () => {
  const read = (value: string) => {
    const form = new FormData();
    form.set('suhu', value);
    return readForm(form, 'kunci');
  };

  it('menerima angka negatif, yang ditolak isian qty', () => {
    expect(read('-5,5').optionalMeasure('suhu')).toBe('-5.5');
    expect(read('80').optionalMeasure('suhu')).toBe('80');
    expect(read('').optionalMeasure('suhu')).toBeNull();
    expect(() => read('--5').optionalMeasure('suhu')).toThrow();
    expect(() => read('-5').decimal('suhu')).toThrow();
  });
});
