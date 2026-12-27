'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CommandButtons } from '@/components/command-buttons';
import { outcomeOf } from '@/lib/api-problem';
import { browserApi } from '@/lib/browser-api';
import type { Recipe } from './types';

export function RecipeActions({ recipe }: { recipe: Recipe }) {
  const router = useRouter();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const params = { path: { id: recipe.id } };
  const { version } = recipe;
  const commands = {
    withdraw: {
      label: 'Tarik',
      explanation: 'Versi ini kembali menjadi draft dan bisa diubah lagi.',
      secondary: true,
      send: () => outcomeOf(browserApi.POST('/api/v1/recipe-versions/{id}/withdraw', { params })),
    },
    retire: {
      label: 'Hentikan',
      explanation: 'Recipe ini tidak bisa dipakai untuk estimasi dan Job baru.',
      secondary: true,
      note: { label: 'Alasan', required: true },
      send: (reason: string) =>
        outcomeOf(
          browserApi.POST('/api/v1/recipe-versions/{id}/retire', {
            params,
            body: { version, reason },
          }),
        ),
    },
    revise: {
      label: 'Buat versi baru',
      explanation:
        'Isinya disalin untuk diubah. Versi ini tetap berlaku sampai penggantinya disetujui.',
      send: async () => {
        const outcome = await outcomeOf(
          browserApi.POST('/api/v1/recipe-versions/{id}/revise', {
            params: { ...params, header: { 'Idempotency-Key': idempotencyKey } },
          }),
        );
        if (outcome.ok && outcome.data) router.push(`/produksi/recipe/${outcome.data.id}`);
        return outcome;
      },
    },
    submit: {
      label: 'Ajukan',
      explanation: 'Dikirim ke Manajer Produksi. Setelah disetujui, versi lama tidak berlaku lagi.',
      send: () =>
        outcomeOf(
          browserApi.POST('/api/v1/recipe-versions/{id}/submit', { params, body: { version } }),
        ),
    },
  };
  return (
    <CommandButtons
      docNo={`${recipe.recipeNo} v${recipe.versionNo}`}
      commands={(['withdraw', 'retire', 'revise', 'submit'] as const)
        .filter((name) => recipe.commands.includes(name))
        .map((name) => commands[name])}
    />
  );
}
