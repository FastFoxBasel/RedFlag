import type { GenderCode, StolenCard, StoreDef } from '../types/redflag';

export const TARGET_SPEND = 10000;
/** Day starts at 08:00 (480 min) and ends at 04:00 next morning (1680 min = 20 in-game hours) */
export const DAY_START_MIN = 8 * 60;
export const DAY_END_MIN = 28 * 60;

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export const CATEGORY_LABELS: Record<string, string> = {
  grocery_pos: 'Grocery POS',
  gas_transport: 'Gas & Transport',
  food_dining: 'Food & Dining',
  health_fitness: 'Health & Fitness',
  entertainment: 'Entertainment',
  home: 'Home Goods',
  shopping_pos: 'Retail Shopping',
  travel: 'Travel & Air',
  misc_pos: 'Tech & Luxury POS',
  personal_care: 'Personal Care',
  kids_pets: 'Kids & Pets',
  grocery_net: 'Grocery Online',
  shopping_net: 'Shopping Online',
  misc_net: 'Misc Online',
};

/**
 * 10 spacious walkable storefronts spanning a large multi-avenue downtown map (-68..+68).
 * Every merchant and category matches artifacts/metadata.json cat_categories verbatim.
 */
export const STORES: StoreDef[] = [
  // NORTH BOULEVARD (facing south toward z = -22 avenue)
  {
    id: 'store-grocery',
    theme: 'grocery',
    displayName: 'Rippin Fresh Market',
    shortSign: 'FRESH GROCERY',
    merchant: 'fraud_Rippin, Kub and Mann',
    category: 'grocery_pos',
    accentHex: 0x16a34a,
    accentCss: '#16a34a',
    awningStripeHex: 0x15803d,
    wallColorHex: 0xd8d3c8,
    position: { x: -40, z: -44 },
    width: 18,
    depth: 14,
    height: 7.4,
    facing: 'south',
    entranceOutside: { x: -40, z: -34.2 },
    checkoutPos: { x: -40, z: -47.8 },
    geoKm: { x: 4, y: 5 },
    items: [
      { id: 'gr-1', name: 'Organic Produce & Pantry', price: 68, tag: 'Low risk' },
      { id: 'gr-2', name: 'Weekly Family Groceries', price: 155, tag: 'Everyday' },
      { id: 'gr-3', name: 'Gourmet Deli & Cases', price: 340, tag: 'Elevated' },
      { id: 'gr-4', name: 'Vintage Wine & Gift Cards', price: 820, tag: 'High ticket' },
    ],
  },
  {
    id: 'store-tech',
    theme: 'tech',
    displayName: 'Erdman Tech & Electronics',
    shortSign: 'ERDMAN TECH STORE',
    merchant: 'fraud_Erdman-Kertzmann',
    category: 'misc_pos',
    accentHex: 0x0ea5e9,
    accentCss: '#0ea5e9',
    awningStripeHex: 0x0284c7,
    wallColorHex: 0xcbd5e1,
    position: { x: 0, z: -44 },
    width: 20,
    depth: 14,
    height: 8.6,
    facing: 'south',
    entranceOutside: { x: 0, z: -34.2 },
    checkoutPos: { x: 0, z: -47.8 },
    geoKm: { x: 16, y: 7 },
    items: [
      { id: 'tc-1', name: 'ANC Wireless Headphones', price: 320, tag: 'Moderate' },
      { id: 'tc-2', name: 'Flagship Pro Smartphone', price: 1180, tag: 'Elevated' },
      { id: 'tc-3', name: 'Creator Workstation Laptop', price: 2450, tag: 'High risk' },
      { id: 'tc-4', name: 'RTX Gaming Rig & OLED', price: 4200, tag: 'Extreme' },
    ],
  },
  {
    id: 'store-dining',
    theme: 'bistro',
    displayName: 'Parisian Bistro & Wine',
    shortSign: 'PARISIAN BISTRO',
    merchant: 'fraud_Parisian and Sons',
    category: 'food_dining',
    accentHex: 0xd97706,
    accentCss: '#d97706',
    awningStripeHex: 0xb45309,
    wallColorHex: 0xd9c7b8,
    position: { x: 40, z: -44 },
    width: 18,
    depth: 14,
    height: 8.0,
    facing: 'south',
    entranceOutside: { x: 40, z: -34.2 },
    checkoutPos: { x: 40, z: -47.8 },
    geoKm: { x: 26, y: 8 },
    items: [
      { id: 'fd-1', name: 'Bistro Lunch & Espresso', price: 85, tag: 'Low risk' },
      { id: 'fd-2', name: 'Chef Tasting Menu', price: 240, tag: 'Moderate' },
      { id: 'fd-3', name: 'Private Table Dinner Tab', price: 690, tag: 'Elevated' },
      { id: 'fd-4', name: 'Cellar Reserve Crate', price: 1520, tag: 'High ticket' },
    ],
  },

  // WEST BOULEVARD (facing east toward x = -22 avenue)
  {
    id: 'store-gas',
    theme: 'gas',
    displayName: 'Watsica Fuel & Mart',
    shortSign: 'FUEL & MART',
    merchant: 'fraud_Watsica, Haag and Considine',
    category: 'gas_transport',
    accentHex: 0xea580c,
    accentCss: '#ea580c',
    awningStripeHex: 0xc2410c,
    wallColorHex: 0xd4d4d8,
    position: { x: -46, z: -12 },
    width: 14,
    depth: 16,
    height: 6.4,
    facing: 'east',
    entranceOutside: { x: -36.2, z: -12 },
    checkoutPos: { x: -49.8, z: -12 },
    geoKm: { x: 5, y: 16 },
    items: [
      { id: 'gs-1', name: 'Premium Fuel & Snacks', price: 78, tag: 'Low risk' },
      { id: 'gs-2', name: 'Synthetic Oil & Auto Kit', price: 195, tag: 'Routine' },
      { id: 'gs-3', name: 'All-Season Tire Set', price: 680, tag: 'Moderate' },
      { id: 'gs-4', name: 'Commercial Fleet Cards', price: 1320, tag: 'High ticket' },
    ],
  },
  {
    id: 'store-health',
    theme: 'athletic',
    displayName: 'Keeling Athletic Outfitters',
    shortSign: 'ATHLETIC GEAR',
    merchant: 'fraud_Keeling-Crist',
    category: 'health_fitness',
    accentHex: 0x0891b2,
    accentCss: '#0891b2',
    awningStripeHex: 0x0e7490,
    wallColorHex: 0xc8d3dc,
    position: { x: -46, z: 16 },
    width: 14,
    depth: 16,
    height: 7.8,
    facing: 'east',
    entranceOutside: { x: -36.2, z: 16 },
    checkoutPos: { x: -49.8, z: 16 },
    geoKm: { x: 7, y: 26 },
    items: [
      { id: 'hf-1', name: 'Running Shoes & Bottle', price: 135, tag: 'Low risk' },
      { id: 'hf-2', name: 'Adjustable Dumbbell Set', price: 390, tag: 'Routine' },
      { id: 'hf-3', name: 'GPS Triathlon Watch', price: 840, tag: 'Moderate' },
      { id: 'hf-4', name: 'Carbon Road Bike Frame', price: 1950, tag: 'High ticket' },
    ],
  },

  // EAST BOULEVARD (facing west toward x = +22 avenue)
  {
    id: 'store-arcade',
    theme: 'arcade',
    displayName: 'Cummings Arcade & Cinema',
    shortSign: 'ARCADE & CINEMA',
    merchant: 'fraud_Cummings LLC',
    category: 'entertainment',
    accentHex: 0x7c3aed,
    accentCss: '#7c3aed',
    awningStripeHex: 0x6d28d9,
    wallColorHex: 0x333c4d,
    position: { x: 46, z: -12 },
    width: 14,
    depth: 16,
    height: 8.8,
    facing: 'west',
    entranceOutside: { x: 36.2, z: -12 },
    checkoutPos: { x: 49.8, z: -12 },
    geoKm: { x: 29, y: 17 },
    items: [
      { id: 'en-1', name: 'IMAX Lounge Tickets', price: 95, tag: 'Low risk' },
      { id: 'en-2', name: 'VIP Concert Passes', price: 440, tag: 'Moderate' },
      { id: 'en-3', name: 'Home Arcade Cabinet', price: 1280, tag: 'Elevated' },
      { id: 'en-4', name: 'Private Suite Season Box', price: 2550, tag: 'High ticket' },
    ],
  },
  {
    id: 'store-watches',
    theme: 'watches',
    displayName: "O'Reilly Fine Watches & Tech",
    shortSign: 'FINE WATCHES',
    merchant: "fraud_O'Reilly, Mohr and Purdy",
    category: 'misc_pos',
    accentHex: 0xf59e0b,
    accentCss: '#f59e0b',
    awningStripeHex: 0xd97706,
    wallColorHex: 0x262c38,
    position: { x: 46, z: 16 },
    width: 14,
    depth: 16,
    height: 9.4,
    facing: 'west',
    entranceOutside: { x: 36.2, z: 16 },
    checkoutPos: { x: 49.8, z: 16 },
    geoKm: { x: 30, y: 27 },
    items: [
      { id: 'wt-1', name: 'Titanium Dress Strap', price: 380, tag: 'Moderate' },
      { id: 'wt-2', name: 'Cinema Drone Pro Kit', price: 1480, tag: 'Elevated' },
      { id: 'wt-3', name: 'Swiss Automatic Diver', price: 3150, tag: 'High risk' },
      { id: 'wt-4', name: '18k Gold Tourbillon', price: 4950, tag: 'Extreme' },
    ],
  },

  // SOUTH BOULEVARD (facing north toward z = +22 avenue)
  {
    id: 'store-home',
    theme: 'home',
    displayName: 'Berge Home Furnishings',
    shortSign: 'BERGE HOME',
    merchant: 'fraud_Berge LLC',
    category: 'home',
    accentHex: 0x2563eb,
    accentCss: '#2563eb',
    awningStripeHex: 0x1d4ed8,
    wallColorHex: 0xd9d2c5,
    position: { x: -40, z: 44 },
    width: 18,
    depth: 14,
    height: 8.2,
    facing: 'north',
    entranceOutside: { x: -40, z: 34.2 },
    checkoutPos: { x: -40, z: 47.8 },
    geoKm: { x: 10, y: 36 },
    items: [
      { id: 'hm-1', name: 'Ceramic Table Lamp Set', price: 195, tag: 'Low risk' },
      { id: 'hm-2', name: 'Barista Espresso Machine', price: 720, tag: 'Moderate' },
      { id: 'hm-3', name: 'Solid Walnut Credenza', price: 1740, tag: 'Elevated' },
      { id: 'hm-4', name: 'Italian Leather Sectional', price: 3350, tag: 'High ticket' },
    ],
  },
  {
    id: 'store-shopping',
    theme: 'boutique',
    displayName: 'Kassulke Fashion Boutique',
    shortSign: 'KASSULKE APPAREL',
    merchant: 'fraud_Kassulke Inc',
    category: 'shopping_pos',
    accentHex: 0xdb2777,
    accentCss: '#db2777',
    awningStripeHex: 0xbe185d,
    wallColorHex: 0xddd4d8,
    position: { x: 0, z: 44 },
    width: 20,
    depth: 14,
    height: 9.2,
    facing: 'north',
    entranceOutside: { x: 0, z: 34.2 },
    checkoutPos: { x: 0, z: 47.8 },
    geoKm: { x: 19, y: 37 },
    items: [
      { id: 'sp-1', name: 'Cashmere Overcoat', price: 360, tag: 'Moderate' },
      { id: 'sp-2', name: 'Designer Leather Tote', price: 1050, tag: 'Elevated' },
      { id: 'sp-3', name: 'Runway Tailored Suit', price: 2250, tag: 'High risk' },
      { id: 'sp-4', name: 'Limited Atelier Trunk', price: 3900, tag: 'Extreme' },
    ],
  },
  {
    id: 'store-travel',
    theme: 'travel',
    displayName: 'Hayes Horizon Travel',
    shortSign: 'HORIZON TRAVEL',
    merchant: 'fraud_Hayes, Marquardt and Dibbert',
    category: 'travel',
    accentHex: 0x0284c7,
    accentCss: '#0284c7',
    awningStripeHex: 0x0369a1,
    wallColorHex: 0xd0d8e0,
    position: { x: 40, z: 44 },
    width: 18,
    depth: 14,
    height: 8.6,
    facing: 'north',
    entranceOutside: { x: 40, z: 34.2 },
    checkoutPos: { x: 40, z: 47.8 },
    geoKm: { x: 35, y: 39 },
    items: [
      { id: 'tr-1', name: 'Aluminum Cabin Suitcase', price: 420, tag: 'Moderate' },
      { id: 'tr-2', name: 'Domestic Flight Voucher', price: 1180, tag: 'Elevated' },
      { id: 'tr-3', name: 'Business Class Roundtrip', price: 2750, tag: 'High risk' },
      { id: 'tr-4', name: 'Private Island Charter', price: 4500, tag: 'Extreme' },
    ],
  },
];

export const RANDOM_SPAWN_POINTS: Array<{ x: number; z: number; yaw: number; label: string }> = [
  { x: -16, z: -18, yaw: -Math.PI * 0.25, label: 'Northwest Park Corner' },
  { x: 16, z: -18, yaw: Math.PI * 0.25, label: 'Northeast Tech Avenue' },
  { x: -16, z: 18, yaw: -Math.PI * 0.75, label: 'Southwest Promenade' },
  { x: 16, z: 18, yaw: Math.PI * 0.75, label: 'Southeast Watch Plaza' },
  { x: 0, z: -16, yaw: Math.PI, label: 'North Fountain Steps' },
  { x: 0, z: 16, yaw: 0, label: 'South Civic Square' },
  { x: -30, z: 2, yaw: -Math.PI * 0.5, label: 'West Fuel & Athletic Walk' },
  { x: 30, z: 2, yaw: Math.PI * 0.5, label: 'East Cinema Boulevard' },
];

interface DistrictSeed {
  label: string;
  geoKm: { x: number; y: number };
  cityPopRange: [number, number];
}

const HOME_DISTRICTS: DistrictSeed[] = [
  { label: 'Northside (Near Grocery & Tech)', geoKm: { x: 10, y: 7 }, cityPopRange: [48000, 195000] },
  { label: 'East Quarter (Near Bistro & Watches)', geoKm: { x: 28, y: 18 }, cityPopRange: [130000, 680000] },
  { label: 'Central Downtown (Midtown Park)', geoKm: { x: 17, y: 20 }, cityPopRange: [290000, 1450000] },
  { label: 'South District (Near Home & Boutique)', geoKm: { x: 18, y: 36 }, cityPopRange: [72000, 420000] },
  { label: 'West Suburbs (Outskirts)', geoKm: { x: -34, y: 14 }, cityPopRange: [3400, 21000] },
  { label: 'Out-of-State Visitor (Far East)', geoKm: { x: 86, y: 60 }, cityPopRange: [9200, 54000] },
];

const FIRST_NAMES_F = ['Elena', 'Maya', 'Claire', 'Nadia', 'Hannah', 'Sofia', 'Rachel', 'Tessa', 'Valerie', 'Lin', 'Priya', 'Chloe'];
const FIRST_NAMES_M = ['Marcus', 'Daniel', 'Omar', 'Lucas', 'Trevor', 'Kenji', 'Devon', 'Victor', 'Grant', 'Noah', 'Tariq', 'Owen'];
const LAST_NAMES = ['Vance', 'Keller', 'Haddad', 'Mercer', 'Sato', 'Brooks', 'Alvarez', 'Patel', 'Jensen', 'Cole', 'Reyes', 'Novak'];
const BANKS = ['Meridian Reserve', 'Cobalt Bank', 'Apex Private', 'Summit Credit', 'Harbor Trust'];
const CARD_COLORS = ['#1e3a5f', '#3b1d52', '#17463e', '#52251d', '#242c3c', '#4a3514'];

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randInt(min: number, max: number): number {
  return Math.floor(randRange(min, max + 1));
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function generateCardForNpc(npcId: string, currentGameMin: number): StolenCard {
  const gender: GenderCode = Math.random() < 0.52 ? 'F' : 'M';
  const first = gender === 'F' ? pick(FIRST_NAMES_F) : pick(FIRST_NAMES_M);
  const last = pick(LAST_NAMES);
  const district = pick(HOME_DISTRICTS);

  const roll = Math.random();
  let tierLabel: StolenCard['tierLabel'];
  let avgAmt30d: number | null;
  let ageYears: number;
  let priorCount24h: number;
  let priorSum24h: number;
  let lastTxnGameSec: number | null;

  if (roll < 0.14) {
    tierLabel = 'New Issue (Cold-Start)';
    avgAmt30d = null;
    ageYears = randInt(21, 52);
    priorCount24h = 0;
    priorSum24h = 0;
    lastTxnGameSec = null;
  } else if (roll < 0.48) {
    tierLabel = 'Everyday';
    avgAmt30d = Math.round(randRange(45, 118) * 100) / 100;
    ageYears = randInt(22, 64);
    priorCount24h = Math.random() < 0.45 ? randInt(1, 2) : 0;
    priorSum24h = Math.round(priorCount24h * avgAmt30d * randRange(0.7, 1.2) * 100) / 100;
    lastTxnGameSec =
      priorCount24h > 0 ? currentGameMin * 60 - randInt(1800, 14400) : currentGameMin * 60 - randInt(28800, 86400);
  } else if (roll < 0.82) {
    tierLabel = 'Executive';
    avgAmt30d = Math.round(randRange(175, 325) * 100) / 100;
    ageYears = randInt(30, 58);
    priorCount24h = Math.random() < 0.35 ? 1 : 0;
    priorSum24h = Math.round(priorCount24h * avgAmt30d * randRange(0.6, 1.1) * 100) / 100;
    lastTxnGameSec =
      priorCount24h > 0 ? currentGameMin * 60 - randInt(2400, 18000) : currentGameMin * 60 - randInt(36000, 120000);
  } else {
    tierLabel = 'Premier';
    avgAmt30d = Math.round(randRange(380, 610) * 100) / 100;
    ageYears = randInt(35, 68);
    priorCount24h = 0;
    priorSum24h = 0;
    lastTxnGameSec = currentGameMin * 60 - randInt(21600, 90000);
  }

  const cityPop = randInt(district.cityPopRange[0], district.cityPopRange[1]);

  return {
    id: `card-${npcId}-${Date.now().toString(36)}`,
    npcId,
    holderName: `${first} ${last}`,
    last4: String(randInt(1000, 9999)),
    bankLabel: pick(BANKS),
    cardColor: pick(CARD_COLORS),
    tierLabel,
    gender,
    age_years: ageYears,
    city_pop: cityPop,
    homeDistrictLabel: district.label,
    homeGeoKm: {
      x: district.geoKm.x + randRange(-3, 3),
      y: district.geoKm.y + randRange(-3, 3),
    },
    avg_amt_30d: avgAmt30d,
    txn_count_24h: priorCount24h,
    amt_sum_24h: priorSum24h,
    lastTxnGameSec,
    playerSwipes: 0,
    stolenAtHour: Math.floor(currentGameMin / 60) % 24,
    frozen: false,
  };
}

export function formatGameClock(gameMinutes: number): {
  clockText: string;
  hour24: number;
  minute: number;
  isLateNight: 0 | 1;
  periodLabel: string;
} {
  const wrappedMin = ((Math.floor(gameMinutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(wrappedMin / 60);
  const minute = wrappedMin % 60;
  const isLateNight: 0 | 1 = hour24 >= 22 || hour24 <= 3 ? 1 : 0;

  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const clockText = `${String(hour12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${ampm}`;

  let periodLabel = 'Daytime';
  if (hour24 >= 22 || hour24 <= 3) periodLabel = 'Late Night';
  else if (hour24 >= 18) periodLabel = 'Evening';
  else if (hour24 >= 12) periodLabel = 'Afternoon';
  else if (hour24 >= 6) periodLabel = 'Morning';
  else periodLabel = 'Pre-Dawn';

  return { clockText, hour24, minute, isLateNight, periodLabel };
}

export function calcDistanceKm(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.round(Math.hypot(dx, dy) * 10) / 10;
}
