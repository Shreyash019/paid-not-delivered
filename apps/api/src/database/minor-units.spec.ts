import { minorUnits } from './minor-units.js';

describe('minorUnits', () => {
  it('turns the BIGINT string into a number', () => {
    expect(minorUnits.from('500000')).toBe(500000);
  });

  it('refuses decimals and numbers too large to be exact', () => {
    expect(() => minorUnits.to(10.5) as number).toThrow(/whole/);
    expect(() => minorUnits.from('9007199254740993') as number).toThrow(
      /exact/,
    );
  });
});
