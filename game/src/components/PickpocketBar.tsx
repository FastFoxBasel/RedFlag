import { useEffect, useRef, useState } from 'react';

interface PickpocketBarProps {
  targetLabel: string;
  onResult: (success: boolean) => void;
  onCancel: () => void;
}

/**
 * Quick timing-bar stealth check triggered when approaching behind a pedestrian.
 * Press Space, E, or click Strike when the indicator enters the emerald target window.
 */
export function PickpocketBar({ targetLabel, onResult, onCancel }: PickpocketBarProps) {
  const [sweetStart] = useState(() => 0.34 + Math.random() * 0.28);
  const sweetWidth = 0.2;
  const [cursor, setCursor] = useState(0);
  const cursorRef = useRef(0);
  const dirRef = useRef(1);
  const resolvedRef = useRef(false);

  const resolveAttempt = () => {
    if (resolvedRef.current) return;
    resolvedRef.current = true;
    const pos = cursorRef.current;
    const hit = pos >= sweetStart && pos <= sweetStart + sweetWidth;
    onResult(hit);
  };

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      if (resolvedRef.current) return;
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      // Smooth oscillating sweep (~1.25 sweeps/sec)
      let next = cursorRef.current + dirRef.current * dt * 1.38;
      if (next >= 1) {
        next = 1;
        dirRef.current = -1;
      } else if (next <= 0) {
        next = 0;
        dirRef.current = 1;
      }
      cursorRef.current = next;
      setCursor(next);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'Enter') {
        e.preventDefault();
        resolveAttempt();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        if (!resolvedRef.current) {
          resolvedRef.current = true;
          onCancel();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="fixed inset-x-0 bottom-28 z-30 flex justify-center px-4 pointer-events-auto">
      <div className="w-full max-w-md bg-[#0B0E14]/95 border border-white/15 rounded-xl p-5 shadow-2xl">
        <div className="flex items-baseline justify-between gap-4 mb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-50">
              Stealth Pickpocket
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {targetLabel} · Press Space or E inside the green zone
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cancel (Esc)
          </button>
        </div>

        {/* Timing track */}
        <div
          onClick={resolveAttempt}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') resolveAttempt();
          }}
          className="relative h-9 w-full rounded-lg bg-[#141923] border border-white/10 overflow-hidden cursor-pointer select-none"
        >
          {/* Target sweet spot */}
          <div
            className="absolute top-0 bottom-0 bg-emerald-500/35 border-x border-emerald-400"
            style={{
              left: `${sweetStart * 100}%`,
              width: `${sweetWidth * 100}%`,
            }}
          />

          {/* Moving cursor */}
          <div
            className="absolute top-0.5 bottom-0.5 w-1.5 -ml-0.75 rounded-sm bg-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.8)]"
            style={{ left: `${cursor * 100}%` }}
          />
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-xs text-slate-400">
            Miss startles the pedestrian
          </span>
          <button
            type="button"
            onClick={resolveAttempt}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Lift Card (Space)
          </button>
        </div>
      </div>
    </div>
  );
}
