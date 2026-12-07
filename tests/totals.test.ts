import { describe, expect, it } from 'vitest';
import { annualKwh, COUNTRIES, co2Kg, countryFor, money } from '../src/core/totals';

describe('totals', () => {
  it('10 W all year is 87.6 kWh', () => {
    expect(annualKwh(10)).toBeCloseTo(87.6, 6);
  });
  it('every country has a price, currency and grid intensity', () => {
    expect(COUNTRIES.length).toBeGreaterThan(15);
    for (const c of COUNTRIES) {
      expect(c.price).toBeGreaterThan(0);
      expect(c.gco2).toBeGreaterThan(0);
      expect(c.currency).toMatch(/^[A-Z]{3}$/);
    }
  });
  it('money and CO2 scale with kWh', () => {
    const c = { code: 'XX', name: 'Test', currency: 'EUR', price: 0.3, gco2: 400 };
    expect(money(100, c)).toBeCloseTo(30, 6);
    expect(co2Kg(100, c)).toBeCloseTo(40, 6);
  });
  it('picks a country from a locale, falls back to world', () => {
    expect(countryFor('de-DE').code).toBe('DE');
    expect(countryFor('en-GB').code).toBe('GB');
    expect(countryFor('xx').code).toBe('WORLD');
    // Time zone wins: a Russian-language browser in Warsaw pays Polish prices.
    expect(countryFor('ru', 'Europe/Warsaw').code).toBe('PL');
    expect(countryFor('en-US', 'America/Chicago').code).toBe('US');
  });
});
