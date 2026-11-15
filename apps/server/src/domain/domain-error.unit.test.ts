import { describe, expect, it } from 'vitest';
import { DomainError as FromCard } from './card.js';
import { DomainError } from './domain-error.js';

describe(DomainError.name, () => {
  it('is an error named for the broken rule, and the one card.ts hands on', () => {
    const error = new DomainError('Cannot start card c1');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DomainError');
    expect(FromCard).toBe(DomainError);
  });
});
