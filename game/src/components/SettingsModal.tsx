import { useState } from 'react';
import { Check, Copy, Server, X } from 'lucide-react';
import { checkRedFlagHealth } from '../engine/redflagModel';
import type { HealthResponse, RedFlagSettings } from '../types/redflag';

interface SettingsModalProps {
  settings: RedFlagSettings;
  onSave: (next: RedFlagSettings) => void;
  onClose: () => void;
}

const CORS_SNIPPET = `# In your RedFlag repo's app/main.py, allow your game origin (or "*"):
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
# Then run: uv run uvicorn app.main:app --reload`;

export function SettingsModal({ settings, onSave, onClose }: SettingsModalProps) {
  const [draft, setDraft] = useState<RedFlagSettings>({ ...settings });
  const [healthState, setHealthState] = useState<{
    status: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
    data?: HealthResponse;
  }>({ status: 'idle', message: '' });
  const [copied, setCopied] = useState(false);

  const handleTestHealth = async () => {
    setHealthState({ status: 'testing', message: 'Checking GET /health...' });
    try {
      const res = await checkRedFlagHealth(draft.apiBaseUrl);
      setHealthState({
        status: 'ok',
        message: `Connected · model_loaded=${String(res.model_loaded)} · threshold=${res.threshold}`,
        data: res,
      });
    } catch (err) {
      setHealthState({
        status: 'error',
        message:
          err instanceof Error
            ? `Connection failed: ${err.message}. Check that uvicorn is running and CORS allows this origin.`
            : 'Connection failed.',
      });
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(CORS_SNIPPET);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSave = () => {
    onSave(draft);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 pointer-events-auto">
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col bg-[#0B0E14] border border-white/15 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/10 bg-[#141923]">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-50">RedFlag Model Settings</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Switch between the calibrated 15-feature JS mirror and your live FastAPI LightGBM service.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto rf-scroll space-y-5">
          {/* Mode selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">Scoring Engine</label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-[#141923] rounded-lg border border-white/10">
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, mode: 'local-mirror' }))}
                className={`py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  draft.mode === 'local-mirror'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Built-in JS Mirror
              </button>
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, mode: 'live-api' }))}
                className={`py-2 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  draft.mode === 'live-api'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Live RedFlag FastAPI
              </button>
            </div>
          </div>

          {draft.mode === 'local-mirror' ? (
            <div className="space-y-3 p-4 rounded-lg bg-[#141923] border border-white/10">
              <div className="flex items-center justify-between">
                <label htmlFor="threshold-slider" className="text-xs font-medium text-slate-200">
                  Decision Threshold (metadata.json default: 0.02)
                </label>
                <span className="font-mono-tabular text-xs font-semibold text-amber-400">
                  {draft.localThreshold.toFixed(3)} ({(draft.localThreshold * 100).toFixed(1)}%)
                </span>
              </div>
              <input
                id="threshold-slider"
                type="range"
                min={0.01}
                max={0.5}
                step={0.01}
                value={draft.localThreshold}
                onChange={(e) => setDraft((d) => ({ ...d, localThreshold: Number(e.target.value) }))}
                className="w-full accent-amber-500 cursor-pointer"
              />
              <p className="text-xs text-slate-400 leading-relaxed">
                Uses your exact 15 features, global SHAP feature hierarchy (<span className="font-mono-tabular text-slate-300">amt</span>,{' '}
                <span className="font-mono-tabular text-slate-300">amt_sum_24h</span>,{' '}
                <span className="font-mono-tabular text-slate-300">category</span>,{' '}
                <span className="font-mono-tabular text-slate-300">is_late_night</span>), and cost-tuned threshold.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label htmlFor="api-base-url" className="block text-xs font-medium text-slate-200 mb-1.5">
                  FastAPI Base URL (leave empty if served from <span className="font-mono-tabular">game/dist</span>)
                </label>
                <div className="flex gap-2">
                  <input
                    id="api-base-url"
                    type="url"
                    value={draft.apiBaseUrl}
                    onChange={(e) => setDraft((d) => ({ ...d, apiBaseUrl: e.target.value }))}
                    placeholder="http://localhost:8000"
                    className="flex-1 px-3 py-2 text-xs font-mono-tabular rounded-lg bg-[#141923] border border-white/15 text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={handleTestHealth}
                    disabled={healthState.status === 'testing'}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-white/15 bg-[#141923] text-slate-200 hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Server className="w-3.5 h-3.5" />
                    Test /health
                  </button>
                </div>
                {healthState.status !== 'idle' && (
                  <p
                    className={`mt-2 text-xs font-mono-tabular ${
                      healthState.status === 'ok'
                        ? 'text-emerald-400'
                        : healthState.status === 'error'
                          ? 'text-red-400'
                          : 'text-slate-400'
                    }`}
                  >
                    {healthState.message}
                  </p>
                )}
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.fallbackToLocal}
                  onChange={(e) => setDraft((d) => ({ ...d, fallbackToLocal: e.target.checked }))}
                  className="accent-amber-500 rounded"
                />
                Fall back to Built-in JS Mirror if the live API is unreachable
              </label>

              {/* FastAPI CORS / game/dist snippet */}
              <div className="p-3.5 rounded-lg bg-[#141923] border border-white/10">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-medium text-slate-300">
                    Connect your RedFlag repo (app/main.py)
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySnippet}
                    className="text-xs text-slate-400 hover:text-slate-100 flex items-center gap-1 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="text-[11px] leading-relaxed font-mono-tabular text-slate-300 overflow-x-auto">
                  {CORS_SNIPPET}
                </pre>
                <p className="mt-2 text-xs text-slate-400">
                  Tip: Your <span className="font-mono-tabular text-slate-300">app/main.py</span> already mounts{' '}
                  <span className="font-mono-tabular text-slate-300">game/dist</span>. Dropping this built app into{' '}
                  <span className="font-mono-tabular text-slate-300">game/dist</span> lets FastAPI serve the 3D game and{' '}
                  <span className="font-mono-tabular text-slate-300">/predict</span> on the same origin with zero CORS setup.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-white/10 bg-[#141923] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-white/15 text-slate-300 hover:bg-white/5 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 text-xs font-semibold rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
