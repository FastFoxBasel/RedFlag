/**
 * Exact TypeScript mirrors of RedFlag FastAPI contracts (app/schemas.py & metadata.json)
 * plus expanded 3D walkable store & animation state entities.
 */

export type RedFlagCategory =
  | 'gas_transport'
  | 'shopping_pos'
  | 'misc_net'
  | 'misc_pos'
  | 'grocery_net'
  | 'food_dining'
  | 'personal_care'
  | 'entertainment'
  | 'home'
  | 'shopping_net'
  | 'grocery_pos'
  | 'kids_pets'
  | 'travel'
  | 'health_fitness';

export type GenderCode = 'F' | 'M';

export type StoreThemeType =
  | 'tech'
  | 'grocery'
  | 'gas'
  | 'bistro'
  | 'athletic'
  | 'arcade'
  | 'home'
  | 'boutique'
  | 'travel'
  | 'watches';

/** Matches app/schemas.py -> TransactionRequest (exact 15 training features) */
export interface TransactionRequest {
  amt: number;
  city_pop: number;
  tx_hour: number;
  tx_dayofweek: number;
  is_late_night: 0 | 1;
  age_years: number;
  dist_home_merch_km: number;
  txn_count_24h: number;
  amt_sum_24h: number;
  secs_since_last_txn: number | null;
  avg_amt_30d: number | null;
  amt_to_avg_30d_ratio: number | null;
  category: RedFlagCategory;
  merchant: string;
  gender: GenderCode;
}

/** Matches app/schemas.py -> ShapReason */
export interface ShapReason {
  feature: string;
  value: number | string | null;
  shap_impact: number;
  direction: 'increases_risk' | 'decreases_risk';
}

/** Matches app/schemas.py -> PredictionResponse */
export interface PredictionResponse {
  fraud_probability: number;
  is_fraud_flagged: boolean;
  threshold: number;
  top_reasons: ShapReason[];
}

/** Matches app/schemas.py -> HealthResponse */
export interface HealthResponse {
  status: string;
  model_loaded: boolean;
  threshold: number;
}

export interface ScoredVerdict extends PredictionResponse {
  source: 'local-mirror' | 'live-api';
  latencyMs: number;
  fallbackNotice?: string;
}

export interface StoreItem {
  id: string;
  name: string;
  price: number;
  tag: string;
}

export interface StoreDef {
  id: string;
  theme: StoreThemeType;
  displayName: string;
  shortSign: string;
  merchant: string; // Exact string from metadata.json cat_categories.merchant
  category: RedFlagCategory; // Exact string from metadata.json cat_categories.category
  accentHex: number;
  accentCss: string;
  awningStripeHex: number;
  wallColorHex: number;
  position: { x: number; z: number };
  /** Footprint dimensions in world X and Z */
  width: number;
  depth: number;
  height: number;
  facing: 'north' | 'south' | 'east' | 'west';
  /** Exterior sidewalk drop point right outside the sliding doors */
  entranceOutside: { x: number; z: number };
  /** Interior checkout counter standing spot */
  checkoutPos: { x: number; z: number };
  /** Virtual regional coordinates (km) for computing realistic dist_home_merch_km */
  geoKm: { x: number; y: number };
  items: StoreItem[];
}

export interface StolenCard {
  id: string;
  npcId: string;
  holderName: string;
  last4: string;
  bankLabel: string;
  cardColor: string;
  tierLabel: 'Everyday' | 'Executive' | 'Premier' | 'New Issue (Cold-Start)';
  gender: GenderCode;
  age_years: number;
  city_pop: number;
  homeDistrictLabel: string;
  homeGeoKm: { x: number; y: number };
  avg_amt_30d: number | null;
  txn_count_24h: number;
  amt_sum_24h: number;
  lastTxnGameSec: number | null;
  playerSwipes: number;
  stolenAtHour: number;
  frozen?: boolean;
}

export interface SwipeRecord {
  id: string;
  storeId: string;
  storeDisplayName: string;
  itemName: string;
  cardLast4: string;
  holderName: string;
  gameTimeLabel: string;
  payload: TransactionRequest;
  verdict: ScoredVerdict;
  outcome: 'approved' | 'kicked_out' | 'arrested';
}

export type CameraMode = 'third' | 'first';

export type GamePhase =
  | 'title'
  | 'playing'
  | 'pickpocketing'
  | 'shopping'
  | 'arresting'
  | 'kicked_out'
  | 'arrested'
  | 'victory'
  | 'failed_time';

export interface RedFlagSettings {
  mode: 'local-mirror' | 'live-api';
  apiBaseUrl: string;
  localThreshold: number;
  fallbackToLocal: boolean;
}

export interface RunRecord {
  id: string;
  dateIso: string;
  outcome: 'victory' | 'arrested' | 'failed_time';
  totalSpent: number;
  cardsStolen: number;
  swipesCount: number;
  highestSafeProb: number;
  source: 'local-mirror' | 'live-api';
}

export interface ProximityTarget {
  type: 'none' | 'npc' | 'checkout' | 'shelf' | 'banned_store';
  id: string;
  storeId?: string;
  itemId?: string;
  label: string;
  sublabel: string;
  distance: number;
  canInteract: boolean;
  reason?: string;
}

export interface MinimapSnapshot {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  policeX: number;
  policeZ: number;
  policeAvailableNearPlayer: boolean;
  policeDistanceToPlayer: number;
  insideStoreId: string | null;
  npcs: Array<{ x: number; z: number; picked: boolean }>;
}
