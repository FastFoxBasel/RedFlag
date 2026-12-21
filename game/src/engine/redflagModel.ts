import { calcDistanceKm } from '../data/worldData';
import type {
  HealthResponse,
  PredictionResponse,
  RedFlagCategory,
  RedFlagSettings,
  RunRecord,
  ScoredVerdict,
  ShapReason,
  StolenCard,
  StoreDef,
  TransactionRequest,
} from '../types/redflag';

const SETTINGS_STORAGE_KEY = 'redflag3d_settings_v2';
const RUNS_STORAGE_KEY = 'redflag3d_runs_v1';

export const DEFAULT_SETTINGS: RedFlagSettings = {
  mode: 'live-api',
  apiBaseUrl: '',
  localThreshold: 0.02, // Exact best_threshold from artifacts/metadata.json
  fallbackToLocal: true,
};

export function loadSettings(): RedFlagSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<RedFlagSettings>;
    return {
      mode: parsed.mode === 'live-api' ? 'live-api' : 'local-mirror',
      apiBaseUrl: typeof parsed.apiBaseUrl === 'string' ? parsed.apiBaseUrl : DEFAULT_SETTINGS.apiBaseUrl,
      localThreshold:
        typeof parsed.localThreshold === 'number' && parsed.localThreshold >= 0.005 && parsed.localThreshold <= 0.95
          ? parsed.localThreshold
          : DEFAULT_SETTINGS.localThreshold,
      fallbackToLocal: typeof parsed.fallbackToLocal === 'boolean' ? parsed.fallbackToLocal : true,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: RedFlagSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadRunHistory(): RunRecord[] {
  try {
    const raw = localStorage.getItem(RUNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RunRecord[]).slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function saveRunRecord(record: RunRecord): RunRecord[] {
  const existing = loadRunHistory();
  const next = [record, ...existing].slice(0, 12);
  try {
    localStorage.setItem(RUNS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

/**
 * Constructs the exact 15-feature TransactionRequest validated by app/schemas.py.
 */
export function buildTransactionPayload(params: {
  card: StolenCard;
  store: StoreDef;
  amount: number;
  gameMinutes: number;
  dayOfWeek: number;
}): TransactionRequest {
  const { card, store, amount, gameMinutes, dayOfWeek } = params;
  const wrappedMin = ((Math.floor(gameMinutes) % 1440) + 1440) % 1440;
  const tx_hour = Math.floor(wrappedMin / 60);
  const dayRollover = gameMinutes >= 1440 ? 1 : 0;
  const tx_dayofweek = (dayOfWeek + dayRollover) % 7;
  const is_late_night: 0 | 1 = tx_hour >= 22 || tx_hour <= 3 ? 1 : 0;

  const dist_home_merch_km = calcDistanceKm(card.homeGeoKm, store.geoKm);

  const currentGameSec = Math.floor(gameMinutes * 60);
  const secs_since_last_txn =
    card.lastTxnGameSec === null ? null : Math.max(1, currentGameSec - card.lastTxnGameSec);

  const avg_amt_30d = card.avg_amt_30d;
  const amt_to_avg_30d_ratio =
    avg_amt_30d !== null && avg_amt_30d > 0 ? Math.round((amount / avg_amt_30d) * 1000) / 1000 : null;

  return {
    amt: Math.round(amount * 100) / 100,
    city_pop: Math.max(0, Math.round(card.city_pop)),
    tx_hour,
    tx_dayofweek,
    is_late_night,
    age_years: Math.min(120, Math.max(18, Math.round(card.age_years))),
    dist_home_merch_km,
    txn_count_24h: Math.max(0, Math.round(card.txn_count_24h)),
    amt_sum_24h: Math.round(card.amt_sum_24h * 100) / 100,
    secs_since_last_txn,
    avg_amt_30d,
    amt_to_avg_30d_ratio,
    category: store.category,
    merchant: store.merchant,
    gender: card.gender,
  };
}

/**
 * Category risk offsets calibrated to Sparkov / RedFlag LightGBM SHAP rankings.
 */
const CATEGORY_RISK_LOGIT: Record<RedFlagCategory, number> = {
  grocery_pos: -0.35,
  gas_transport: -0.45,
  food_dining: -0.3,
  health_fitness: -0.25,
  personal_care: -0.2,
  kids_pets: -0.2,
  home: 0.05,
  entertainment: 0.15,
  grocery_net: 0.25,
  shopping_pos: 0.48,
  travel: 0.55,
  misc_pos: 0.62,
  shopping_net: 0.85,
  misc_net: 0.9,
};

/**
 * Calibrated built-in JS Mirror of the RedFlag LightGBM model.
 * Uses the exact 15 features, global SHAP feature hierarchy from README.md
 * (amt, amt_sum_24h, category, is_late_night, merchant, txn_count_24h, secs_since_last_txn),
 * and the exact cost-tuned threshold (default 0.02 from metadata.json).
 */
export function scoreTransactionLocal(
  payload: TransactionRequest,
  threshold = 0.02,
): ScoredVerdict {
  const t0 = performance.now();

  // Base log-odds for a typical clean legitimate transaction (~0.0014 probability -> logit -6.55)
  const baseLogit = -6.55;
  const contributions: Array<{ feature: keyof TransactionRequest; value: number | string | null; impact: number }> = [];

  // 1. Transaction amount (amt) — #1 global SHAP driver (0.893)
  let amtImpact = -0.35;
  if (payload.amt <= 120) {
    amtImpact = -0.55;
  } else if (payload.amt <= 400) {
    amtImpact = ((payload.amt - 120) / 280) * 0.45 - 0.1;
  } else if (payload.amt <= 1400) {
    amtImpact = 0.35 + ((payload.amt - 400) / 1000) * 1.45;
  } else {
    amtImpact = 1.8 + Math.min(3.8, ((payload.amt - 1400) / 1800) * 2.5);
  }
  contributions.push({ feature: 'amt', value: payload.amt, impact: amtImpact });

  // 2. 24-hour cumulative spend (amt_sum_24h) — #2 global SHAP driver (0.739)
  let sum24Impact = -0.25;
  if (payload.amt_sum_24h > 0) {
    const projected24h = payload.amt_sum_24h + payload.amt * 0.35;
    if (projected24h < 450) sum24Impact = 0.05;
    else if (projected24h < 1800) sum24Impact = 0.25 + ((projected24h - 450) / 1350) * 1.35;
    else sum24Impact = 1.6 + Math.min(3.0, ((projected24h - 1800) / 1600) * 2.2);
  }
  contributions.push({ feature: 'amt_sum_24h', value: payload.amt_sum_24h, impact: sum24Impact });

  // 3. Category risk (category) — #3 global SHAP driver (0.528)
  let catImpact = CATEGORY_RISK_LOGIT[payload.category] ?? 0;
  // Sparkov quirk: grocery_pos & shopping_pos late at night with high amt spike strongly
  if ((payload.category === 'grocery_pos' || payload.category === 'shopping_pos') && payload.amt >= 250 && payload.is_late_night === 1) {
    catImpact += 1.35;
  }
  contributions.push({ feature: 'category', value: payload.category, impact: catImpact });

  // 4. Late-night flag (is_late_night, 10:00 PM - 3:59 AM) — #4 global SHAP driver (0.475)
  let lateImpact = -0.22;
  if (payload.is_late_night === 1) {
    lateImpact = payload.amt >= 350 ? 1.85 : payload.amt >= 150 ? 1.15 : 0.55;
  }
  contributions.push({ feature: 'is_late_night', value: payload.is_late_night, impact: lateImpact });

  // 5. Merchant risk hash (merchant) — #5 global SHAP driver (0.462)
  let hash = 0;
  for (let i = 0; i < payload.merchant.length; i++) {
    hash = (hash * 31 + payload.merchant.charCodeAt(i)) % 997;
  }
  const merchantImpact = ((hash % 100) / 100 - 0.45) * 0.5;
  contributions.push({ feature: 'merchant', value: payload.merchant, impact: merchantImpact });

  // 6. Swipe velocity count in 24h (txn_count_24h) — #6 global SHAP driver (0.360)
  let countImpact = -0.18;
  if (payload.txn_count_24h === 1) countImpact = 0.25;
  else if (payload.txn_count_24h === 2) countImpact = 0.95;
  else if (payload.txn_count_24h === 3) countImpact = 1.95;
  else if (payload.txn_count_24h >= 4) countImpact = 2.9 + (payload.txn_count_24h - 4) * 0.7;
  contributions.push({ feature: 'txn_count_24h', value: payload.txn_count_24h, impact: countImpact });

  // 7. Seconds since last swipe (secs_since_last_txn) — #7 global SHAP driver (0.276)
  let secsImpact = 0;
  if (payload.secs_since_last_txn === null) {
    secsImpact = payload.amt > 300 ? 0.85 : 0.2;
  } else if (payload.secs_since_last_txn < 180) {
    // Rapid-fire burst swipe (< 3 in-game minutes)
    secsImpact = 2.35;
  } else if (payload.secs_since_last_txn < 900) {
    secsImpact = 1.25;
  } else if (payload.secs_since_last_txn < 3600) {
    secsImpact = 0.35;
  } else {
    secsImpact = -0.3;
  }
  contributions.push({ feature: 'secs_since_last_txn', value: payload.secs_since_last_txn, impact: secsImpact });

  // 8. Ratio of swipe to 30-day avg (amt_to_avg_30d_ratio) & cold-start avg_amt_30d
  let ratioImpact = 0;
  let avgImpact = 0;
  if (payload.avg_amt_30d === null || payload.amt_to_avg_30d_ratio === null) {
    // Cold-start card: small swipes pass, big swipes trigger heavy SHAP spike (like README example!)
    avgImpact = payload.amt >= 220 ? 1.95 : 0.45;
    ratioImpact = payload.amt >= 450 ? 1.2 : 0.1;
  } else {
    avgImpact = payload.avg_amt_30d >= 300 ? -0.45 : payload.avg_amt_30d <= 75 ? 0.2 : -0.1;
    const r = payload.amt_to_avg_30d_ratio;
    if (r <= 2.0) ratioImpact = -0.55;
    else if (r <= 4.5) ratioImpact = ((r - 2.0) / 2.5) * 0.85;
    else if (r <= 8.0) ratioImpact = 0.85 + ((r - 4.5) / 3.5) * 1.45;
    else ratioImpact = 2.3 + Math.min(2.8, (r - 8.0) * 0.35);
  }
  contributions.push({ feature: 'avg_amt_30d', value: payload.avg_amt_30d, impact: avgImpact });
  contributions.push({ feature: 'amt_to_avg_30d_ratio', value: payload.amt_to_avg_30d_ratio, impact: ratioImpact });

  // 9. Straight-line distance home -> merchant (dist_home_merch_km)
  let distImpact = -0.15;
  if (payload.dist_home_merch_km > 70) distImpact = 1.25;
  else if (payload.dist_home_merch_km > 40) distImpact = 0.65;
  else if (payload.dist_home_merch_km > 22) distImpact = 0.2;
  contributions.push({ feature: 'dist_home_merch_km', value: payload.dist_home_merch_km, impact: distImpact });

  // 10. Hour of day nuance (tx_hour) & Day of week (tx_dayofweek)
  const hourImpact = payload.tx_hour >= 10 && payload.tx_hour <= 19 ? -0.2 : 0.15;
  const dowImpact = payload.tx_dayofweek >= 5 ? 0.08 : -0.04;
  contributions.push({ feature: 'tx_hour', value: payload.tx_hour, impact: hourImpact });
  contributions.push({ feature: 'tx_dayofweek', value: payload.tx_dayofweek, impact: dowImpact });

  // 11. Customer demographics (city_pop, age_years, gender)
  const popImpact = payload.city_pop < 15000 && payload.amt > 700 ? 0.45 : payload.city_pop > 250000 ? -0.12 : 0.02;
  const ageImpact = payload.age_years > 62 && payload.is_late_night === 1 ? 0.4 : -0.05;
  const genderImpact = payload.gender === 'M' ? 0.03 : -0.03;
  contributions.push({ feature: 'city_pop', value: payload.city_pop, impact: popImpact });
  contributions.push({ feature: 'age_years', value: payload.age_years, impact: ageImpact });
  contributions.push({ feature: 'gender', value: payload.gender, impact: genderImpact });

  const totalLogit = contributions.reduce((acc, c) => acc + c.impact, baseLogit);
  const prob = 1 / (1 + Math.exp(-totalLogit));
  const roundedProb = Math.round(prob * 1_000_000) / 1_000_000;

  // Sort by |shap_impact| descending and take top 3 (matching app/main.py top_k=3)
  const top_reasons: ShapReason[] = [...contributions]
    .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
    .slice(0, 3)
    .map((c) => ({
      feature: c.feature,
      value: c.value,
      shap_impact: Math.round(c.impact * 10000) / 10000,
      direction: c.impact >= 0 ? 'increases_risk' : 'decreases_risk',
    }));

  return {
    fraud_probability: roundedProb,
    is_fraud_flagged: roundedProb >= threshold,
    threshold,
    top_reasons,
    source: 'local-mirror',
    latencyMs: Math.max(1, Math.round(performance.now() - t0)),
  };
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return ''; // Same-origin relative path (e.g. when served from FastAPI game/dist)
  return trimmed.replace(/\/+$/, '');
}

/**
 * Probes GET /health on the user's live RedFlag FastAPI server.
 */
export async function checkRedFlagHealth(apiBaseUrl: string): Promise<HealthResponse> {
  const base = normalizeBaseUrl(apiBaseUrl);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${base}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from /health`);
    }
    const data = (await res.json()) as HealthResponse;
    if (typeof data.model_loaded !== 'boolean') {
      throw new Error('Unexpected /health payload shape');
    }
    return data;
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Scores a transaction using either the Live FastAPI POST /predict endpoint
 * or the calibrated built-in JS Mirror.
 */
export async function scoreTransaction(
  payload: TransactionRequest,
  settings: RedFlagSettings,
): Promise<ScoredVerdict> {
  if (settings.mode === 'local-mirror') {
    return scoreTransactionLocal(payload, settings.localThreshold);
  }

  const base = normalizeBaseUrl(settings.apiBaseUrl);
  const t0 = performance.now();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`${base}/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`RedFlag API HTTP ${res.status}${detail ? `: ${detail.slice(0, 120)}` : ''}`);
    }

    const data = (await res.json()) as PredictionResponse;
    return {
      fraud_probability: data.fraud_probability,
      is_fraud_flagged: data.is_fraud_flagged,
      threshold: data.threshold,
      top_reasons: Array.isArray(data.top_reasons) ? data.top_reasons : [],
      source: 'live-api',
      latencyMs: Math.max(1, Math.round(performance.now() - t0)),
    };
  } catch (err) {
    if (settings.fallbackToLocal) {
      const fallback = scoreTransactionLocal(payload, settings.localThreshold);
      return {
        ...fallback,
        fallbackNotice:
          err instanceof Error
            ? `Live API unreachable (${err.message}); scored with Built-in JS Mirror.`
            : 'Live API unreachable; scored with Built-in JS Mirror.',
      };
    }
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}
