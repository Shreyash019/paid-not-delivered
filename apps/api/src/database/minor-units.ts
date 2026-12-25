import type { ValueTransformer } from 'typeorm';

/**
 * PostgreSQL returns BIGINT as a string. Money is a whole number of paise, so
 * convert it here and refuse anything a JavaScript number can't hold exactly.
 */
export const minorUnits: ValueTransformer = {
  from: (value: string): number => toSafeInteger(Number(value)),
  to: (value: number): number => toSafeInteger(value),
};

function toSafeInteger(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Not a whole, exact amount: ${value}`);
  }
  return value;
}
