/** Settings and found devices, kept on this phone only. */
import type { Device } from './core/hunt';
import { countryFor, COUNTRIES, type Country } from './core/totals';

const KEY = 'blink.v1';

export interface Saved {
  imp: number;
  country: string;
  /** User's own price per kWh, in the country's currency; null = default. */
  price: number | null;
  devices: Device[];
  /** Whole-home power when the last hunt started. */
  start: number | null;
}

export function load(): Saved {
  const fallback: Saved = { imp: 1000, country: countryFor(navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone).code, price: null, devices: [], start: null };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

export function save(s: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: fine, nothing persists */
  }
}

export function countryOf(s: Saved): Country {
  const c = COUNTRIES.find((x) => x.code === s.country) ?? COUNTRIES[0];
  return s.price && s.price > 0 ? { ...c, price: s.price } : c;
}
