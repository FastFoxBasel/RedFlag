import { TARGET_SPEND } from '../data/worldData';
import type { GamePhase, SwipeRecord } from '../types/redflag';

interface EndScreenModalProps {
  phase: Extract<GamePhase, 'arrested' | 'victory' | 'failed_time'>;
  totalSpent: number;
  cardsCount: number;
  swipeHistory: SwipeRecord[];
  arrestSwipe: SwipeRecord | null;
  onRestart: () => void;
  onOpenSettings: () => void;
}

export function EndScreenModal({
  phase,
  totalSpent,
  cardsCount,
  swipeHistory,
  arrestSwipe,
  onRestart,
  onOpenSettings,
}: EndScreenModalProps) {
  const highestSafeProb = swipeHistory
    .filter((s) => !s.verdict.is_fraud_flagged)
    .reduce((max, s) => Math.max(max, s.verdict.fraud_probability), 0);

  const isArrested = phase === 'arrested';
  const isVictory = phase === 'victory';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 pointer-events-auto">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[#0B0E14] border border-white/15 rounded-xl shadow-2xl overflow-hidden">
        {/* Top banner */}
        <div
          className={`px-6 py-5 border-b border-white/10 ${
            isArrested
              ? 'bg-red-950/60'
              : isVictory
                ? 'bg-emerald-950/60'
                : 'bg-amber-950/50'
          }`}
        >
          <p className="text-xs font-mono-tabular text-slate-300">
            {isArrested
              ? 'RedFlag Classifier Triggered · Transaction Blocked'
              : isVictory
                ? 'Day Cycle Completed · Target Reached'
                : 'Day Cycle Expired · Quota Shortfall'}
          </p>
          <h2 className="font-display text-2xl font-bold text-slate-50 mt-1">
            {isArrested
              ? 'Arrested at Checkout'
              : isVictory
                ? 'Day Cleared — Heist Complete'
                : 'Day Ended — Under $10,000 Quota'}
          </h2>
          <p className="text-sm text-slate-300 mt-1">
            {isArrested && arrestSwipe
              ? `RedFlag scored your $${arrestSwipe.payload.amt.toLocaleString()} swipe at ${arrestSwipe.storeDisplayName} above its ${(arrestSwipe.verdict.threshold * 100).toFixed(1)}% fraud threshold.`
              : isVictory
                ? `You spent $${totalSpent.toLocaleString()} across ${swipeHistory.length} approved swipes without tripping RedFlag.`
                : `You spent $${totalSpent.toLocaleString()} of the $${TARGET_SPEND.toLocaleString()} target before 4:00 AM.`}
          </p>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto rf-scroll space-y-6">
          {/* Summary metrics strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-lg bg-[#141923] border border-white/10">
              <p className="text-xs text-slate-400">Total Spent</p>
              <p className="font-mono-tabular text-lg font-semibold text-amber-400 mt-1">
                ${totalSpent.toLocaleString()}
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#141923] border border-white/10">
              <p className="text-xs text-slate-400">Cards Stolen</p>
              <p className="font-mono-tabular text-lg font-semibold text-slate-100 mt-1">{cardsCount}</p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#141923] border border-white/10">
              <p className="text-xs text-slate-400">Swipes Made</p>
              <p className="font-mono-tabular text-lg font-semibold text-slate-100 mt-1">
                {swipeHistory.length}
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#141923] border border-white/10">
              <p className="text-xs text-slate-400">Closest Safe Call</p>
              <p className="font-mono-tabular text-lg font-semibold text-slate-100 mt-1">
                {(highestSafeProb * 100).toFixed(2)}%
              </p>
            </div>
          </div>

          {/* Forensic SHAP Dossier on Arrest */}
          {isArrested && arrestSwipe && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  RedFlag SHAP Dossier ({arrestSwipe.verdict.source === 'live-api' ? 'Live FastAPI' : 'JS Mirror'})
                </h3>
                <span className="font-mono-tabular text-xs text-red-400 font-semibold">
                  Probability {(arrestSwipe.verdict.fraud_probability * 100).toFixed(2)}% ≥ Threshold{' '}
                  {(arrestSwipe.verdict.threshold * 100).toFixed(1)}%
                </span>
              </div>

              {/* Top-3 SHAP Reason Codes */}
              <div className="space-y-2.5 p-4 rounded-lg bg-[#141923] border border-white/10">
                <p className="text-xs text-slate-400">Top-3 SHAP Reason Codes</p>
                {arrestSwipe.verdict.top_reasons.map((r) => {
                  const pct = Math.min(100, Math.max(8, Math.abs(r.shap_impact) * 18));
                  const isRiskUp = r.direction === 'increases_risk';
                  return (
                    <div key={r.feature} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-mono-tabular">
                        <span className="text-slate-200">
                          {r.feature} = <span className="text-slate-400">{r.value === null ? 'null' : String(r.value)}</span>
                        </span>
                        <span className={isRiskUp ? 'text-red-400 font-semibold' : 'text-emerald-400 font-semibold'}>
                          {r.shap_impact >= 0 ? '+' : ''}
                          {r.shap_impact.toFixed(4)} ({isRiskUp ? 'increases risk' : 'decreases risk'})
                        </span>
                      </div>
                      <div className="h-2 w-full rounded bg-[#0B0E14] overflow-hidden">
                        <div
                          className={`h-full rounded ${isRiskUp ? 'bg-red-500' : 'bg-emerald-500'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                <p className="text-xs text-slate-400 pt-1">
                  Business loss prevented by catching this swipe:{' '}
                  <span className="font-mono-tabular text-slate-200">
                    ${(arrestSwipe.payload.amt + 25).toLocaleString()}
                  </span>{' '}
                  (amt + $25 FN fee).
                </p>
              </div>

              {/* Full 15-feature snapshot */}
              <div className="p-4 rounded-lg bg-[#141923] border border-white/10">
                <p className="text-xs text-slate-400 mb-2.5">Flagged 15-Feature Transaction Vector</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 font-mono-tabular text-xs">
                  {(Object.entries(arrestSwipe.payload) as Array<[string, string | number | null]>).map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-between gap-2 min-w-0">
                      <span className="text-slate-400 truncate">{k}</span>
                      <span className="text-slate-200 truncate">{v === null ? 'null' : String(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-6 py-4 border-t border-white/10 bg-[#141923] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-white/15 text-slate-300 hover:bg-white/5 transition-colors cursor-pointer"
          >
            RedFlag Engine Settings
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="px-5 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer"
          >
            Start New Day (Random Spawn)
          </button>
        </div>
      </div>
    </div>
  );
}
