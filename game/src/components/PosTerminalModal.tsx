import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, CreditCard, ShieldAlert, X } from 'lucide-react';
import { CATEGORY_LABELS, DAY_NAMES, TARGET_SPEND, calcDistanceKm } from '../data/worldData';
import { buildTransactionPayload } from '../engine/redflagModel';
import type {
  RedFlagSettings,
  ScoredVerdict,
  StolenCard,
  StoreDef,
  StoreItem,
  TransactionRequest,
} from '../types/redflag';

interface PosTerminalModalProps {
  store: StoreDef;
  initialItemId?: string | null;
  cards: StolenCard[];
  activeCardId: string | null;
  gameMinutes: number;
  dayOfWeek: number;
  totalSpent: number;
  settings: RedFlagSettings;
  policeNearby: boolean;
  policeDistance: number;
  policeBoloAlert: boolean;
  onSelectCard: (cardId: string) => void;
  onSwipe: (card: StolenCard, item: StoreItem, payload: TransactionRequest) => Promise<ScoredVerdict | null>;
  onClose: () => void;
}

export function PosTerminalModal({
  store,
  initialItemId,
  cards,
  activeCardId,
  gameMinutes,
  dayOfWeek,
  totalSpent,
  settings,
  policeNearby,
  policeDistance,
  policeBoloAlert,
  onSelectCard,
  onSwipe,
  onClose,
}: PosTerminalModalProps) {
  const [selectedItemId, setSelectedItemId] = useState<string>(
    initialItemId && store.items.some((i) => i.id === initialItemId)
      ? initialItemId
      : (store.items[0]?.id ?? ''),
  );
  const [showFeatures, setShowFeatures] = useState(false);
  const [isSwiping, setIsSwiping] = useState(false);
  const [lastApproved, setLastApproved] = useState<{ item: StoreItem; verdict: ScoredVerdict } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const usableCards = useMemo(() => cards.filter((c) => !c.frozen), [cards]);

  const selectedCard = useMemo(() => {
    if (usableCards.length === 0) return null;
    return usableCards.find((c) => c.id === activeCardId) ?? usableCards[0];
  }, [usableCards, activeCardId]);

  const selectedItem = useMemo(
    () => store.items.find((i) => i.id === selectedItemId) ?? store.items[0],
    [store.items, selectedItemId],
  );

  const livePayload = useMemo(() => {
    if (!selectedCard || !selectedItem) return null;
    return buildTransactionPayload({
      card: selectedCard,
      store,
      amount: selectedItem.price,
      gameMinutes,
      dayOfWeek,
    });
  }, [selectedCard, selectedItem, store, gameMinutes, dayOfWeek]);

  const handleConfirmSwipe = async () => {
    if (!selectedCard || !selectedItem || !livePayload || isSwiping) return;
    setIsSwiping(true);
    setErrorMsg(null);
    try {
      const verdict = await onSwipe(selectedCard, selectedItem, livePayload);
      if (verdict && !verdict.is_fraud_flagged) {
        setLastApproved({ item: selectedItem, verdict });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reach RedFlag API.');
    } finally {
      setIsSwiping(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 pointer-events-auto">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-[#0B0E14] border border-white/15 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/10 bg-[#141923]">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-slate-50 truncate">
              {store.displayName} — Checkout Register
            </h2>
            <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{CATEGORY_LABELS[store.category] ?? store.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-slate-300">{store.merchant}</span>
              <span aria-hidden="true">·</span>
              <span>
                Engine: {settings.mode === 'live-api' ? 'Live FastAPI' : 'Built-in JS Mirror'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close POS terminal"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto rf-scroll space-y-6">
          {usableCards.length === 0 ? (
            <div className="py-10 text-center border border-white/10 rounded-lg bg-[#141923]/60 px-6">
              <CreditCard className="w-8 h-8 text-slate-400 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-200">
                {cards.length > 0 ? 'All stolen cards in your wallet are frozen' : 'Your wallet is empty'}
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                Step back out onto the avenue, sneak behind a pedestrian, and press E to pickpocket a fresh card.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer"
              >
                Back to Store Floor
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Left: Stolen Card Picker */}
                <div>
                  <div className="flex items-baseline justify-between mb-2.5">
                    <h3 className="text-xs font-semibold text-slate-300">1. Select Active Card</h3>
                    <span className="text-xs text-slate-400 font-mono-tabular">
                      {usableCards.length} active
                    </span>
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto rf-scroll pr-1">
                    {usableCards.map((card) => {
                      const active = selectedCard?.id === card.id;
                      const distKm = calcDistanceKm(card.homeGeoKm, store.geoKm);
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => onSelectCard(card.id)}
                          className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1b2230] border-amber-500/80'
                              : 'bg-[#141923] border-white/10 hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-100 truncate">
                              {card.holderName}
                            </span>
                            <span className="font-mono-tabular text-xs text-slate-300 shrink-0">
                              •••• {card.last4}
                            </span>
                          </div>
                          <div className="mt-1 text-xs text-slate-400 flex flex-wrap items-center gap-x-2">
                            <span>{card.tierLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              30d avg: {card.avg_amt_30d !== null ? `$${card.avg_amt_30d.toFixed(0)}` : 'null (cold)'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">{distKm} km away</span>
                          </div>
                          <div className="mt-1 text-xs text-slate-400 flex items-center gap-x-2 font-mono-tabular">
                            <span>24h: {card.txn_count_24h} swipes (${card.amt_sum_24h.toFixed(0)})</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              Age {card.age_years} ({card.gender})
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Right: Store Catalog */}
                <div>
                  <div className="flex items-baseline justify-between mb-2.5">
                    <h3 className="text-xs font-semibold text-slate-300">2. Select Merchandise</h3>
                    <span className="text-xs text-amber-400 font-mono-tabular">
                      Need ${Math.max(0, TARGET_SPEND - totalSpent).toLocaleString()} more
                    </span>
                  </div>
                  <div className="space-y-2">
                    {store.items.map((item) => {
                      const active = selectedItem?.id === item.id;
                      const ratio =
                        selectedCard?.avg_amt_30d && selectedCard.avg_amt_30d > 0
                          ? item.price / selectedCard.avg_amt_30d
                          : null;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedItemId(item.id)}
                          className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1b2230] border-amber-500/80'
                              : 'bg-[#141923] border-white/10 hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm font-medium text-slate-100">{item.name}</span>
                            <span className="font-mono-tabular text-sm font-semibold text-amber-400 shrink-0">
                              ${item.price.toLocaleString()}
                            </span>
                          </div>
                          <div className="mt-1 text-xs text-slate-400 flex items-center gap-2">
                            <span>{item.tag}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              {ratio !== null ? `${ratio.toFixed(1)}× 30d avg` : 'Cold-start ratio: null'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {lastApproved && (
                <div className="p-4 rounded-lg bg-emerald-950/50 border border-emerald-500/40">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-emerald-300">
                      Approved — ${lastApproved.item.price.toLocaleString()} charged ({lastApproved.item.name})
                    </span>
                    <span className="font-mono-tabular text-xs text-emerald-200">
                      Fraud prob: {(lastApproved.verdict.fraud_probability * 100).toFixed(3)}% / Threshold{' '}
                      {(lastApproved.verdict.threshold * 100).toFixed(1)}%
                    </span>
                  </div>
                  {lastApproved.verdict.top_reasons.length > 0 && (
                    <div className="mt-2 text-xs text-slate-300 flex flex-wrap gap-x-4 gap-y-1 font-mono-tabular">
                      {lastApproved.verdict.top_reasons.map((r) => (
                        <span key={r.feature}>
                          {r.feature}: {r.shap_impact >= 0 ? '+' : ''}
                          {r.shap_impact.toFixed(3)} ({r.direction === 'increases_risk' ? 'risk up' : 'risk down'})
                        </span>
                      ))}
                    </div>
                  )}
                  {lastApproved.verdict.fallbackNotice && (
                    <p className="mt-1.5 text-xs text-amber-300">{lastApproved.verdict.fallbackNotice}</p>
                  )}
                </div>
              )}

              {errorMsg && (
                <div className="p-3.5 rounded-lg bg-red-950/60 border border-red-500/40 flex items-start gap-2.5 text-xs text-red-200">
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Live RedFlag API Error</p>
                    <p className="mt-0.5 text-red-300">{errorMsg}</p>
                  </div>
                </div>
              )}

              {livePayload && (
                <div className="border-t border-white/10 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowFeatures((v) => !v)}
                    className="flex items-center justify-between w-full text-left text-xs font-medium text-slate-300 hover:text-slate-100 transition-colors cursor-pointer"
                  >
                    <span>
                      Inspect 15-Feature RedFlag Payload ({DAY_NAMES[livePayload.tx_dayofweek]} ·{' '}
                      {String(livePayload.tx_hour).padStart(2, '0')}:00 ·{' '}
                      {livePayload.is_late_night === 1 ? 'Late Night = 1' : 'Late Night = 0'})
                    </span>
                    {showFeatures ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>

                  {showFeatures && (
                    <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 p-3.5 rounded-lg bg-[#141923] border border-white/10 font-mono-tabular text-xs">
                      {(Object.entries(livePayload) as Array<[string, string | number | null]>).map(([k, v]) => (
                        <div key={k} className="flex items-baseline justify-between gap-2 min-w-0">
                          <span className="text-slate-400 truncate">{k}</span>
                          <span className="text-slate-100 truncate font-medium">
                            {v === null ? 'null' : String(v)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Action Bar */}
        {usableCards.length > 0 && selectedCard && selectedItem && (
          <div className="px-6 py-4 border-t border-white/10 bg-[#141923] flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-400">
              {policeBoloAlert ? (
                <span className="text-red-400 font-medium">Police BOLO Active · Any flag triggers arrest</span>
              ) : policeNearby ? (
                <span className="text-red-400 font-medium">
                  Police Patrol Nearby ({policeDistance}m) · Flag triggers arrest
                </span>
              ) : (
                <span className="text-emerald-400 font-medium">
                  Police Patrol Far ({policeDistance}m) · Mild flag = Security kick-out
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-white/15 text-slate-300 hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Step Back
              </button>
              <button
                type="button"
                disabled={isSwiping}
                onClick={handleConfirmSwipe}
                className="px-5 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSwiping ? 'Scoring with RedFlag...' : `Swipe Card ($${selectedItem.price.toLocaleString()})`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
