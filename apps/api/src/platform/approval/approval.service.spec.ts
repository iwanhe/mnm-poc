import { describe, expect, it } from 'vitest';
import { hasDistinctApprovers } from './approval.service.js';

describe('hasDistinctApprovers', () => {
  it.each([
    [[['a']], true],
    [[[]], false],
    [[['a'], ['a']], false],
    [[['a', 'b'], ['a']], true],
    [[['a'], ['a', 'b'], ['b']], false],
    [
      [
        ['a', 'b'],
        ['a', 'b'],
        ['a', 'c'],
      ],
      true,
    ],
  ])('%j -> %s', (candidates, expected) => {
    expect(hasDistinctApprovers(candidates)).toBe(expected);
  });
});
