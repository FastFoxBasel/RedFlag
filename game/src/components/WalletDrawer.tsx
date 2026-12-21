import { useState } from 'react';
import { X } from 'lucide-react';
import type { StolenCard, SwipeRecord } from '../types/redflag';

interface WalletDrawerProps {
  cards: StolenCard[];
  activeCardId: string | null;
  swipeHistory: SwipeRecord[];
  gameMinutes: number;
  onSelectCard: (cardId: string) => void;
  onClose: () => void;
}

export function WalletDrawer({
  cards,
  activeCardId,
  swipeHistory,
  gameMinutes,
  onSelectCard,
  onClose,
}: WalletDrawerProps) {
  const [tab, setTab] = useState<'cards' | 'history'>('cards');
  const currentSec = Math.floor(gameMinutes * 60);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 pointer-events-auto">
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-[#0B0E14] border border-white/15 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/10 bg-[#141923]">
          <div className="flex items-center gap-4">
            <h2 className="font-display text-lg font-semibold text-slate-50">Stolen Wallet</h2>
            <div className="flex items-center gap-1 p-1 bg-[#0B0E14] rounded-lg border border-white/10">
              <button
                type="button"
                onClick={() => setTab('cards')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'cards' ? 'bg-slate-800 text-slate-50' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Cards ({cards.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('history')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'history' ? 'bg-slate-800 text-slate-50' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Swipe Log ({swipeHistory.length})
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto rf-scroll">
          {tab === 'cards' ? (
            cards.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-10">
                No stolen cards yet. Sneak behind pedestrians on the sidewalk and press E to lift one.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {cards.map((card) => {
                  const selected = card.id === activeCardId && !card.frozen;
                  const secsSince =
                    card.lastTxnGameSec === null ? null : Math.max(0, currentSec - card.lastTxnGameSec);
                  return (
                    <button
                      key={card.id}
                      type="button"
                      disabled={card.frozen}
                      onClick={() => onSelectCard(card.id)}
                      className={`text-left p-4 rounded-xl border transition-colors ${
                        card.frozen
                          ? 'bg-[#141923]/50 border-red-500/30 opacity-60 cursor-not-allowed'
                          : selected
                            ? 'bg-[#1b2230] border-amber-500/80 cursor-pointer'
                            : 'bg-[#141923] border-white/10 hover:border-white/20 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-400">{card.bankLabel}</span>
                        <span className="font-mono-tabular text-xs text-slate-300">
                          {card.frozen ? 'FROZEN · ' : ''}•••• {card.last4}
                        </span>
                      </div>
                      <p className="mt-1.5 font-display text-base font-semibold text-slate-100">
                        {card.holderName}
                      </p>
                      <p className={`text-xs mt-0.5 ${card.frozen ? 'text-red-400' : 'text-amber-400'}`}>
                        {card.frozen ? 'Declined & Confiscated' : card.tierLabel}
                      </p>

                      <div className="mt-3 pt-3 border-t border-white/10 space-y-1 text-xs text-slate-300 font-mono-tabular">
                        <div className="flex justify-between">
                          <span className="text-slate-400">30d avg</span>
                          <span>{card.avg_amt_30d !== null ? `$${card.avg_amt_30d.toFixed(2)}` : 'null (cold-start)'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">24h velocity</span>
                          <span>
                            {card.txn_count_24h} tx · ${card.amt_sum_24h.toFixed(0)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Last swipe</span>
                          <span>{secsSince === null ? 'none' : `${Math.round(secsSince / 60)}m ago`}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">City pop / Age</span>
                          <span>
                            {card.city_pop.toLocaleString()} · {card.age_years}y ({card.gender})
                          </span>
                        </div>
                      </div>
                      <p className="mt-2 text-xs text-slate-400 truncate">Home: {card.homeDistrictLabel}</p>
                    </button>
                  );
                })}
              </div>
            )
          ) : swipeHistory.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-10">
              No store swipes recorded in this run yet.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {swipeHistory.map((sw) => (
                <div key={sw.id} className="py-3 flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-100">
                      {sw.storeDisplayName} — {sw.itemName}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5 font-mono-tabular">
                      {sw.gameTimeLabel} · •••• {sw.cardLast4} · {sw.payload.category} · {sw.payload.dist_home_merch_km} km
                    </p>
                  </div>
                  <div className="text-right font-mono-tabular">
                    <p className="text-sm font-semibold text-amber-400">${sw.payload.amt.toLocaleString()}</p>
                    <p
                      className={`text-xs ${
                        sw.outcome === 'approved'
                          ? 'text-emerald-400'
                          : sw.outcome === 'kicked_out'
                            ? 'text-amber-300'
                            : 'text-red-400'
                      }`}
                    >
                      {sw.outcome === 'approved'
                        ? 'SAFE'
                        : sw.outcome === 'kicked_out'
                          ? 'KICKED OUT'
                          : 'ARRESTED'}{' '}
                      · {(sw.verdict.fraud_probability * 100).toFixed(2)}%
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
