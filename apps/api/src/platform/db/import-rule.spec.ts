import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const RULE = '@typescript-eslint/no-restricted-imports';

async function violations(code: string, filePath: string): Promise<number> {
  const [result] = await new ESLint().lintText(code, { filePath });
  return result!.messages.filter((message) => message.ruleId === RULE).length;
}

describe('aturan impor database', () => {
  const inModule = 'src/modules/inventory/inventory.service.ts';

  it.each([
    `import { Pool } from 'pg';`,
    `import { PrismaPg } from '@prisma/adapter-pg';`,
    `import { PrismaClient } from '../../generated/prisma/client.js';`,
  ])('ditolak di modul bisnis: %s', async (code) => {
    expect(await violations(code, inModule)).toBe(1);
  });

  it('tipe hasil generate dan DbService tetap boleh dipakai', async () => {
    const code = `import type { Prisma } from '../../generated/prisma/client.js';
import { DbService } from '../../platform/db/db.service.js';`;
    expect(await violations(code, inModule)).toBe(0);
  });

  it('platform/db sendiri tidak dibatasi', async () => {
    expect(await violations(`import { Pool } from 'pg';`, 'src/platform/db/x.ts')).toBe(0);
  });
});
