/**
 * Yearly numbers for an always-on load.
 *
 * Prices: typical household electricity price incl. taxes, local currency per kWh, rounded (2025–26:
 * Eurostat nrg_pc_204, Ofgem price cap, US EIA, national regulators). Grid intensity: g CO₂ per kWh of
 * electricity generated, rounded (Ember, 2024). Both are starting points — the user can edit them.
 */

export interface Country {
  code: string;
  name: string;
  currency: string;
  price: number;
  gco2: number;
}

export const COUNTRIES: Country[] = [
  { code: 'WORLD', name: 'World average', currency: 'USD', price: 0.17, gco2: 470 },
  { code: 'US', name: 'United States', currency: 'USD', price: 0.18, gco2: 370 },
  { code: 'GB', name: 'United Kingdom', currency: 'GBP', price: 0.26, gco2: 210 },
  { code: 'DE', name: 'Germany', currency: 'EUR', price: 0.39, gco2: 350 },
  { code: 'FR', name: 'France', currency: 'EUR', price: 0.25, gco2: 45 },
  { code: 'ES', name: 'Spain', currency: 'EUR', price: 0.25, gco2: 140 },
  { code: 'IT', name: 'Italy', currency: 'EUR', price: 0.32, gco2: 290 },
  { code: 'NL', name: 'Netherlands', currency: 'EUR', price: 0.3, gco2: 270 },
  { code: 'PL', name: 'Poland', currency: 'PLN', price: 1.1, gco2: 660 },
  { code: 'SE', name: 'Sweden', currency: 'SEK', price: 2.2, gco2: 35 },
  { code: 'IE', name: 'Ireland', currency: 'EUR', price: 0.4, gco2: 280 },
  { code: 'CA', name: 'Canada', currency: 'CAD', price: 0.18, gco2: 125 },
  { code: 'AU', name: 'Australia', currency: 'AUD', price: 0.33, gco2: 520 },
  { code: 'IN', name: 'India', currency: 'INR', price: 7, gco2: 710 },
  { code: 'CN', name: 'China', currency: 'CNY', price: 0.55, gco2: 560 },
  { code: 'JP', name: 'Japan', currency: 'JPY', price: 31, gco2: 480 },
  { code: 'BR', name: 'Brazil', currency: 'BRL', price: 0.85, gco2: 100 },
  { code: 'MX', name: 'Mexico', currency: 'MXN', price: 1.9, gco2: 410 },
  { code: 'ZA', name: 'South Africa', currency: 'ZAR', price: 3.5, gco2: 700 },
  { code: 'TR', name: 'Türkiye', currency: 'TRY', price: 3.3, gco2: 400 },
];

export const HOURS_PER_YEAR = 8760;

export function annualKwh(watts: number): number {
  return (watts * HOURS_PER_YEAR) / 1000;
}

export function money(kwh: number, c: Country): number {
  return kwh * c.price;
}

export function co2Kg(kwh: number, c: Country): number {
  return (kwh * c.gco2) / 1000;
}

/** Time zones of the listed countries (main ones), for when the browser language has no region. */
const ZONES: Record<string, string> = {
  'Europe/Warsaw': 'PL', 'Europe/Berlin': 'DE', 'Europe/Paris': 'FR', 'Europe/Madrid': 'ES', 'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL', 'Europe/Stockholm': 'SE', 'Europe/Dublin': 'IE', 'Europe/London': 'GB',
  'Europe/Istanbul': 'TR', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Shanghai': 'CN', 'Asia/Tokyo': 'JP',
  'America/Sao_Paulo': 'BR', 'America/Mexico_City': 'MX', 'Africa/Johannesburg': 'ZA', 'America/Toronto': 'CA',
  'America/Vancouver': 'CA', 'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU',
};

export function countryFor(locale: string, timeZone = ''): Country {
  const region = locale.split(/[-_]/)[1]?.toUpperCase();
  const byZone = ZONES[timeZone] ?? (timeZone.startsWith('America/') ? 'US' : undefined);
  return COUNTRIES.find((c) => c.code === byZone) ?? COUNTRIES.find((c) => c.code === region) ?? COUNTRIES[0];
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
      maximumFractionDigits: amount >= 100 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}
