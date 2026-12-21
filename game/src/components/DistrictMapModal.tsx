import { X } from 'lucide-react';
import { CATEGORY_LABELS, STORES } from '../data/worldData';
import { POLICE_RESPONSE_RADIUS } from '../three/CityScene';
import type { MinimapSnapshot } from '../types/redflag';

interface DistrictMapModalProps {
  snapshot: MinimapSnapshot | null;
  bannedStoreIds: string[];
  policeBoloAlert: boolean;
  onClose: () => void;
}

/**
 * Clean interactive downtown map opened via M or the bottom dock.
 * Displays all 10 walkable storefronts, Civic Park, patrolling Police Cruiser + response radius,
 * pedestrians, and player heading without cluttering the live 3D viewport.
 */
export function DistrictMapModal({
  snapshot,
  bannedStoreIds,
  policeBoloAlert,
  onClose,
}: DistrictMapModalProps) {
  // Map world coordinates [-60..60] into SVG [0..400]
  const toSvg = (v: number) => ((v + 62) / 124) * 400;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 pointer-events-auto">
      <div className="w-full max-w-2xl bg-[#0B0E14] border border-white/15 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/10 bg-[#141923]">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-50">
              Downtown District Map & Police Patrol
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {policeBoloAlert
                ? 'District BOLO active · Any RedFlag alert dispatches police immediately'
                : snapshot
                  ? `Patrol cruiser is ${snapshot.policeDistanceToPlayer}m away · ${
                      snapshot.policeAvailableNearPlayer ? 'Within arrest range' : 'Far away (mild flags trigger security kick-out)'
                    }`
                  : 'Walk through open sliding doors to shop inside any store'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close district map"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-[1.15fr_0.85fr] gap-6 items-start">
          {/* SVG District Radar */}
          <div className="aspect-square w-full bg-[#141923] border border-white/10 rounded-xl overflow-hidden">
            <svg viewBox="0 0 400 400" className="w-full h-full">
              {/* Avenue grid lines */}
              <rect x={toSvg(-26)} y={0} width={toSvg(26) - toSvg(-26)} height={400} fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth={18} />
              <rect x={0} y={toSvg(-26)} width={400} height={toSvg(26) - toSvg(-26)} fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth={18} />

              {/* Central Civic Park */}
              <rect
                x={toSvg(-12)}
                y={toSvg(-12)}
                width={toSvg(12) - toSvg(-12)}
                height={toSvg(12) - toSvg(-12)}
                rx={6}
                fill="#1d3c2b"
                stroke="rgba(148,163,184,0.25)"
              />
              <circle cx={toSvg(0)} cy={toSvg(0)} r={10} fill="#0ea5e9" fillOpacity={0.55} />
              <text x={toSvg(0)} y={toSvg(9)} textAnchor="middle" fill="#cbd5e1" fontSize="9" fontFamily="Plus Jakarta Sans">
                Civic Park
              </text>

              {/* 10 Walkable Storefronts */}
              {STORES.map((s) => {
                const banned = bannedStoreIds.includes(s.id);
                const x = toSvg(s.position.x - s.width / 2);
                const y = toSvg(s.position.z - s.depth / 2);
                const w = (s.width / 124) * 400;
                const h = (s.depth / 124) * 400;
                return (
                  <g key={s.id}>
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      rx={3}
                      fill={banned ? '#450a0a' : '#1e293b'}
                      stroke={banned ? '#ef4444' : s.accentCss}
                      strokeWidth={1.8}
                    />
                    <text
                      x={x + w / 2}
                      y={y + h / 2 + 3}
                      textAnchor="middle"
                      fill={banned ? '#fca5a5' : '#f8fafc'}
                      fontSize="7.5"
                      fontWeight="600"
                      fontFamily="JetBrains Mono"
                    >
                      {s.shortSign.split(' ')[0]}
                    </text>
                  </g>
                );
              })}

              {/* Pedestrians */}
              {snapshot?.npcs.map((n, i) => (
                <circle
                  key={i}
                  cx={toSvg(n.x)}
                  cy={toSvg(n.z)}
                  r={2.8}
                  fill={n.picked ? '#475569' : '#10b981'}
                />
              ))}

              {/* Police Patrol Cruiser + Response Radius */}
              {snapshot && (
                <g>
                  <circle
                    cx={toSvg(snapshot.policeX)}
                    cy={toSvg(snapshot.policeZ)}
                    r={(POLICE_RESPONSE_RADIUS / 124) * 400}
                    fill="#ef4444"
                    fillOpacity={0.07}
                    stroke="#ef4444"
                    strokeOpacity={0.4}
                    strokeDasharray="4 4"
                  />
                  <circle cx={toSvg(snapshot.policeX)} cy={toSvg(snapshot.policeZ)} r={5.5} fill="#3b82f6" stroke="#ef4444" strokeWidth={2} />
                </g>
              )}

              {/* Player Position */}
              {snapshot && (
                <circle
                  cx={toSvg(snapshot.playerX)}
                  cy={toSvg(snapshot.playerZ)}
                  r={5.2}
                  fill="#f59e0b"
                  stroke="#0b0e14"
                  strokeWidth={2}
                />
              )}
            </svg>
          </div>

          {/* Legend & Store Directory */}
          <div className="space-y-4">
            <div className="text-xs text-slate-300 space-y-1.5 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                <span>You (walk inside open store doors)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 border border-red-500 inline-block" />
                <span>Police Patrol Cruiser &amp; response radius</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                <span>Pedestrians carrying cards</span>
              </div>
            </div>

            <div className="space-y-1.5 max-h-64 overflow-y-auto rf-scroll pr-1">
              {STORES.map((s) => {
                const banned = bannedStoreIds.includes(s.id);
                return (
                  <div key={s.id} className="flex items-baseline justify-between gap-2 text-xs">
                    <span className={banned ? 'text-red-400 line-through' : 'text-slate-200 font-medium'}>
                      {s.displayName}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                      {banned ? 'BANNED' : CATEGORY_LABELS[s.category] ?? s.category}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
