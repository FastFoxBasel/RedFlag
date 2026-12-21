import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  CreditCard,
  FastForward,
  Map as MapIcon,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DistrictMapModal } from './components/DistrictMapModal';
import { EndScreenModal } from './components/EndScreenModal';
import { PickpocketBar } from './components/PickpocketBar';
import { PosTerminalModal } from './components/PosTerminalModal';
import { SettingsModal } from './components/SettingsModal';
import { WalletDrawer } from './components/WalletDrawer';
import {
  DAY_NAMES,
  DAY_START_MIN,
  STORES,
  TARGET_SPEND,
  formatGameClock,
  generateCardForNpc,
} from './data/worldData';
import {
  loadRunHistory,
  loadSettings,
  saveRunRecord,
  saveSettings,
  scoreTransaction,
} from './engine/redflagModel';
import { soundEngine } from './engine/sound';
import { CityScene, POLICE_RESPONSE_RADIUS } from './three/CityScene';
import type {
  CameraMode,
  GamePhase,
  MinimapSnapshot,
  ProximityTarget,
  RedFlagSettings,
  RunRecord,
  ScoredVerdict,
  StolenCard,
  StoreDef,
  StoreItem,
  SwipeRecord,
  TransactionRequest,
} from './types/redflag';

const EMPTY_PROXIMITY: ProximityTarget = {
  type: 'none',
  id: '',
  label: '',
  sublabel: '',
  distance: 999,
  canInteract: false,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<CityScene | null>(null);

  const [phase, setPhase] = useState<GamePhase>('title');
  const [cameraMode, setCameraMode] = useState<CameraMode>('third');
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [timeSpeed, setTimeSpeed] = useState<1 | 2>(1);
  const [muted, setMuted] = useState(false);

  const [gameMinutes, setGameMinutes] = useState(DAY_START_MIN);
  const [dayOfWeek, setDayOfWeek] = useState(() => Math.floor(Math.random() * 7));
  const [totalSpent, setTotalSpent] = useState(0);
  const [cards, setCards] = useState<StolenCard[]>([]);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [swipeHistory, setSwipeHistory] = useState<SwipeRecord[]>([]);
  const [arrestSwipe, setArrestSwipe] = useState<SwipeRecord | null>(null);
  const [bannedStoreIds, setBannedStoreIds] = useState<string[]>([]);
  const [kickOutCount, setKickOutCount] = useState(0);

  const [proximity, setProximity] = useState<ProximityTarget>(EMPTY_PROXIMITY);
  const [minimap, setMinimap] = useState<MinimapSnapshot | null>(null);
  const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
  const [preselectedItemId, setPreselectedItemId] = useState<string | null>(null);
  const [pickpocketNpc, setPickpocketNpc] = useState<{ id: string; label: string } | null>(null);
  const [cutsceneBanner, setCutsceneBanner] = useState<{ title: string; subtitle: string; tone: 'red' | 'amber' } | null>(null);

  const [walletOpen, setWalletOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<RedFlagSettings>(() => loadSettings());
  const [runHistory, setRunHistory] = useState<RunRecord[]>(() => loadRunHistory());
  const [toast, setToast] = useState<{ text: string; tone: 'neutral' | 'success' | 'danger' } | null>(null);

  // Refs for latest state inside Three.js callbacks (never tears down WebGL)
  const totalSpentRef = useRef(totalSpent);
  const cardsRef = useRef(cards);
  const swipeHistoryRef = useRef(swipeHistory);
  const settingsRef = useRef(settings);
  const kickOutCountRef = useRef(kickOutCount);
  const toastTimerRef = useRef<number | null>(null);

  totalSpentRef.current = totalSpent;
  cardsRef.current = cards;
  swipeHistoryRef.current = swipeHistory;
  settingsRef.current = settings;
  kickOutCountRef.current = kickOutCount;

  const showToast = useCallback((text: string, tone: 'neutral' | 'success' | 'danger' = 'neutral') => {
    setToast({ text, tone });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4400);
  }, []);

  const recordOutcome = useCallback(
    (outcome: RunRecord['outcome'], finalSpent: number, swipes: SwipeRecord[], cardsCount: number) => {
      const highestSafeProb = swipes
        .filter((s) => !s.verdict.is_fraud_flagged)
        .reduce((m, s) => Math.max(m, s.verdict.fraud_probability), 0);
      const next = saveRunRecord({
        id: `run-${Date.now().toString(36)}`,
        dateIso: new Date().toISOString(),
        outcome,
        totalSpent: finalSpent,
        cardsStolen: cardsCount,
        swipesCount: swipes.length,
        highestSafeProb,
        source: settingsRef.current.mode,
      });
      setRunHistory(next);
    },
    [],
  );

  const finishDay = useCallback(() => {
    const spent = totalSpentRef.current;
    const passed = spent >= TARGET_SPEND;
    setWalletOpen(false);
    setMapOpen(false);
    setActiveStoreId(null);
    setPickpocketNpc(null);
    const nextPhase: GamePhase = passed ? 'victory' : 'failed_time';
    setPhase(nextPhase);
    if (passed) soundEngine.playVictory();
    recordOutcome(nextPhase, spent, swipeHistoryRef.current, cardsRef.current.length);
  }, [recordOutcome]);

  const handleInteract = useCallback((target: ProximityTarget) => {
    if (!target.canInteract) return;
    if (target.type === 'npc') {
      setPickpocketNpc({ id: target.id, label: target.label });
      setPhase('pickpocketing');
    } else if ((target.type === 'checkout' || target.type === 'shelf') && target.storeId) {
      setActiveStoreId(target.storeId);
      setPreselectedItemId(target.itemId ?? null);
      setPhase('shopping');
    }
  }, []);

  const callbacksRef = useRef({
    onProximityChange: (t: ProximityTarget) => setProximity(t),
    onClockTick: (mins: number) => setGameMinutes(mins),
    onDayEnd: () => finishDay(),
    onInteract: (t: ProximityTarget) => handleInteract(t),
    onToggleCameraShortcut: () => setCameraMode((m) => (m === 'third' ? 'first' : 'third')),
    onToggleHudShortcut: () => setHudCollapsed((c) => !c),
    onMinimapUpdate: (snap: MinimapSnapshot) => setMinimap(snap),
  });
  callbacksRef.current.onDayEnd = finishDay;
  callbacksRef.current.onInteract = handleInteract;

  // Mount Three.js scene ONCE in isolated ref container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const city = new CityScene(mount, {
      onProximityChange: (t) => callbacksRef.current.onProximityChange(t),
      onClockTick: (m) => callbacksRef.current.onClockTick(m),
      onDayEnd: () => callbacksRef.current.onDayEnd(),
      onInteract: (t) => callbacksRef.current.onInteract(t),
      onToggleCameraShortcut: () => callbacksRef.current.onToggleCameraShortcut(),
      onToggleHudShortcut: () => callbacksRef.current.onToggleHudShortcut(),
      onMinimapUpdate: (s) => callbacksRef.current.onMinimapUpdate(s),
    });
    sceneRef.current = city;
    return () => {
      soundEngine.stopSiren();
      city.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Keyboard shortcut 'M' to toggle District Map during play
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'KeyM' && phase === 'playing' && !walletOpen && !settingsOpen) {
        setMapOpen((open) => !open);
      } else if (e.code === 'Escape' && (mapOpen || walletOpen || settingsOpen)) {
        setMapOpen(false);
        setWalletOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, mapOpen, walletOpen, settingsOpen]);

  // Sync phase, camera mode, and time speed into Three.js engine without remounting
  useEffect(() => {
    const effectivePhase: GamePhase =
      walletOpen || mapOpen || settingsOpen ? (phase === 'playing' ? 'shopping' : phase) : phase;
    sceneRef.current?.setPhase(effectivePhase);
  }, [phase, walletOpen, mapOpen, settingsOpen]);

  useEffect(() => {
    sceneRef.current?.setCameraMode(cameraMode);
  }, [cameraMode]);

  useEffect(() => {
    sceneRef.current?.setTimeSpeed(timeSpeed);
  }, [timeSpeed]);

  const startNewRun = useCallback(() => {
    soundEngine.stopSiren();
    const spawnLabel = sceneRef.current?.resetRun() ?? 'Downtown';
    setDayOfWeek(Math.floor(Math.random() * 7));
    setGameMinutes(DAY_START_MIN);
    setTotalSpent(0);
    setCards([]);
    setActiveCardId(null);
    setSwipeHistory([]);
    setArrestSwipe(null);
    setBannedStoreIds([]);
    setKickOutCount(0);
    setActiveStoreId(null);
    setPreselectedItemId(null);
    setPickpocketNpc(null);
    setCutsceneBanner(null);
    setWalletOpen(false);
    setMapOpen(false);
    setTimeSpeed(1);
    setPhase('playing');
    showToast(`Spawned at ${spawnLabel} · Walk inside any store to browse shelves & swipe`, 'neutral');
  }, [showToast]);

  const handlePickpocketResult = useCallback(
    (success: boolean) => {
      const target = pickpocketNpc;
      setPickpocketNpc(null);
      setPhase('playing');
      if (!target) return;

      if (success) {
        soundEngine.playPickpocketSuccess();
        sceneRef.current?.markNpcPicked(target.id);
        const nowMin = sceneRef.current?.getGameMinutes() ?? gameMinutes;
        const stolen = generateCardForNpc(target.id, nowMin);
        setCards((prev) => [stolen, ...prev]);
        setActiveCardId(stolen.id);
        const avgLabel =
          stolen.avg_amt_30d !== null ? `$${stolen.avg_amt_30d.toFixed(0)} 30d avg` : 'Cold-start card';
        showToast(`Lifted ${stolen.holderName}'s card (•••• ${stolen.last4} · ${avgLabel})`, 'success');
      } else {
        soundEngine.playPickpocketFail();
        sceneRef.current?.markNpcStartled(target.id);
        showToast('Missed timing! Pedestrian noticed and hurried away.', 'danger');
      }
    },
    [pickpocketNpc, gameMinutes, showToast],
  );

  const handleSwipeCard = useCallback(
    async (
      card: StolenCard,
      item: StoreItem,
      payload: TransactionRequest,
    ): Promise<ScoredVerdict | null> => {
      const store = STORES.find((s) => s.id === activeStoreId);
      if (!store) return null;

      const verdict = await scoreTransaction(payload, settingsRef.current);
      const clock = formatGameClock(sceneRef.current?.getGameMinutes() ?? gameMinutes);

      if (verdict.is_fraud_flagged) {
        // Decide between full 3D ARREST animation vs 3D KICKED-OUT animation based on Police Patrol availability!
        const policeDist = sceneRef.current?.getPoliceDistanceToStore(store.id) ?? 20;
        const policeAvailable =
          policeDist <= POLICE_RESPONSE_RADIUS ||
          verdict.fraud_probability >= 0.45 ||
          kickOutCountRef.current >= 1;

        const swipeRec: SwipeRecord = {
          id: `sw-${Date.now().toString(36)}`,
          storeId: store.id,
          storeDisplayName: store.displayName,
          itemName: item.name,
          cardLast4: card.last4,
          holderName: card.holderName,
          gameTimeLabel: `${DAY_NAMES[payload.tx_dayofweek]} ${clock.clockText}`,
          payload,
          verdict,
          outcome: policeAvailable ? 'arrested' : 'kicked_out',
        };
        const nextHistory = [swipeRec, ...swipeHistoryRef.current];
        setSwipeHistory(nextHistory);
        setActiveStoreId(null);
        setPreselectedItemId(null);

        if (policeAvailable) {
          // Trigger 3D GETTING ARRESTED animation!
          soundEngine.playArrestSiren();
          setArrestSwipe(swipeRec);
          setPhase('arresting');
          setCutsceneBanner({
            title: 'REDFLAG TRIGGERED — POLICE RESPONDING',
            subtitle: `Fraud score ${(verdict.fraud_probability * 100).toFixed(1)}% · Patrol officer entering ${store.displayName}`,
            tone: 'red',
          });
          sceneRef.current?.startArrestAnimation(store.id, () => {
            setCutsceneBanner(null);
            setPhase('arrested');
            recordOutcome('arrested', totalSpentRef.current, nextHistory, cardsRef.current.length);
          });
        } else {
          // Police are far across town -> Trigger 3D GETTING KICKED OUT OF THE STORE animation!
          soundEngine.playKickedOut();
          setKickOutCount((c) => c + 1);
          setBannedStoreIds((prev) => (prev.includes(store.id) ? prev : [...prev, store.id]));
          // Freeze & confiscate this rejected card
          setCards((prev) => prev.map((c) => (c.id === card.id ? { ...c, frozen: true } : c)));
          setPhase('kicked_out');
          setCutsceneBanner({
            title: 'CARD REJECTED — POLICE BUSY ACROSS TOWN',
            subtitle: `Store security is kicking you out of ${store.displayName} & freezing card •••• ${card.last4}`,
            tone: 'amber',
          });
          sceneRef.current?.startKickOutAnimation(store.id, () => {
            setCutsceneBanner(null);
            setPhase('playing');
            showToast(
              `Kicked out of ${store.displayName}! Card •••• ${card.last4} frozen & police are now on high alert — next RedFlag = arrest.`,
              'danger',
            );
          });
        }
        return verdict;
      }

      // Approved swipe!
      const swipeRec: SwipeRecord = {
        id: `sw-${Date.now().toString(36)}`,
        storeId: store.id,
        storeDisplayName: store.displayName,
        itemName: item.name,
        cardLast4: card.last4,
        holderName: card.holderName,
        gameTimeLabel: `${DAY_NAMES[payload.tx_dayofweek]} ${clock.clockText}`,
        payload,
        verdict,
        outcome: 'approved',
      };
      setSwipeHistory((prev) => [swipeRec, ...prev]);

      soundEngine.playPosApprove();
      const nextSpent = totalSpentRef.current + item.price;
      setTotalSpent(nextSpent);
      const nowSec = Math.floor((sceneRef.current?.getGameMinutes() ?? gameMinutes) * 60);
      setCards((prev) =>
        prev.map((c) =>
          c.id === card.id
            ? {
                ...c,
                txn_count_24h: c.txn_count_24h + 1,
                amt_sum_24h: Math.round((c.amt_sum_24h + item.price) * 100) / 100,
                lastTxnGameSec: nowSec,
                playerSwipes: c.playerSwipes + 1,
              }
            : c,
        ),
      );

      if (totalSpentRef.current < TARGET_SPEND && nextSpent >= TARGET_SPEND) {
        showToast('$10,000 quota reached! Survive until 4:00 AM or click End Day & Pass.', 'success');
      }
      return verdict;
    },
    [activeStoreId, gameMinutes, recordOutcome, showToast],
  );

  const handleSaveSettings = useCallback(
    (next: RedFlagSettings) => {
      setSettings(next);
      saveSettings(next);
      showToast(
        next.mode === 'live-api'
          ? `RedFlag Live API configured (${next.apiBaseUrl || 'same-origin'})`
          : `RedFlag Built-in JS Mirror active (threshold ${next.localThreshold.toFixed(2)})`,
        'neutral',
      );
    },
    [showToast],
  );

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const activeStore: StoreDef | null = useMemo(
    () => STORES.find((s) => s.id === activeStoreId) ?? null,
    [activeStoreId],
  );

  const insideStore: StoreDef | null = useMemo(
    () => STORES.find((s) => s.id === minimap?.insideStoreId) ?? null,
    [minimap?.insideStoreId],
  );

  const usableCards = useMemo(() => cards.filter((c) => !c.frozen), [cards]);

  const activeCard: StolenCard | null = useMemo(
    () => usableCards.find((c) => c.id === activeCardId) ?? usableCards[0] ?? null,
    [usableCards, activeCardId],
  );

  const clockInfo = formatGameClock(gameMinutes);
  const displayDay = DAY_NAMES[(dayOfWeek + (gameMinutes >= 1440 ? 1 : 0)) % 7];
  const progressPct = Math.min(100, (totalSpent / TARGET_SPEND) * 100);
  const quotaMet = totalSpent >= TARGET_SPEND;
  const policeBoloAlert = kickOutCount >= 1;

  return (
    <div className="relative w-full h-full overflow-hidden select-none bg-[#0B0E14]">
      {/* Isolated WebGL canvas mount */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full z-0" />

      {/* Subtle First-Person center crosshair */}
      {phase === 'playing' && cameraMode === 'first' && !walletOpen && !mapOpen && !settingsOpen && (
        <div className="fixed inset-0 z-10 pointer-events-none flex items-center justify-center">
          <div className="w-1.5 h-1.5 rounded-full bg-white/80 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
        </div>
      )}

      {/* Minimal Top HUD (active gameplay) */}
      {phase !== 'title' && (
        <header className="fixed top-4 inset-x-4 z-20 pointer-events-none flex justify-center">
          <div className="w-full max-w-5xl bg-[#0B0E14]/90 border border-white/12 rounded-xl px-5 py-3 pointer-events-auto flex flex-wrap items-center justify-between gap-4 shadow-xl">
            {/* Brand + Spend Progress */}
            <div className="flex items-center gap-4 min-w-[210px] flex-1">
              <div className="font-display text-sm font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
                RedFlag 3D
              </div>
              <div className="flex-1 max-w-xs">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span
                    className={`font-mono-tabular font-semibold ${quotaMet ? 'text-emerald-400' : 'text-amber-400'}`}
                  >
                    ${totalSpent.toLocaleString()}
                  </span>
                  <span className="font-mono-tabular text-slate-400">
                    / ${TARGET_SPEND.toLocaleString()} {quotaMet ? '· Quota Met' : ''}
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${quotaMet ? 'bg-emerald-500' : 'bg-amber-500'}`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Dynamic Day Clock, Location & Police Availability */}
            <div className="flex items-center gap-4 text-xs">
              <div className="text-right">
                <div className="font-mono-tabular font-semibold text-slate-100 whitespace-nowrap">
                  {displayDay} · {clockInfo.clockText}
                </div>
                <div className="text-[11px] whitespace-nowrap">
                  {clockInfo.isLateNight === 1 ? (
                    <span className="text-red-400 font-medium">Late Night (10PM–4AM) · High Fraud Risk</span>
                  ) : (
                    <span className="text-slate-400">
                      {insideStore ? `Inside ${insideStore.displayName}` : `${clockInfo.periodLabel} · Downtown`}
                    </span>
                  )}
                </div>
              </div>

              <div className="hidden md:block h-7 w-px bg-white/10" aria-hidden="true" />

              {/* Live Police Patrol Availability */}
              <div className="hidden md:block text-right">
                <div className="font-medium whitespace-nowrap">
                  {policeBoloAlert ? (
                    <span className="text-red-400">Police BOLO Alert</span>
                  ) : minimap?.policeAvailableNearPlayer ? (
                    <span className="text-red-300 font-mono-tabular">
                      Police Nearby ({minimap.policeDistanceToPlayer}m)
                    </span>
                  ) : (
                    <span className="text-emerald-400 font-mono-tabular">
                      Police Far ({minimap?.policeDistanceToPlayer ?? 65}m)
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400 font-mono-tabular whitespace-nowrap">
                  {activeCard
                    ? `Card •••• ${activeCard.last4} · ${
                        activeCard.avg_amt_30d !== null ? `$${activeCard.avg_amt_30d.toFixed(0)} avg` : 'Cold-start'
                      }`
                    : 'No active card'}
                </div>
              </div>
            </div>
          </div>
        </header>
      )}

      {/* Cinematic Cutscene Caption Bar during 3D Arrest or Store Kick-Out */}
      {cutsceneBanner && (phase === 'arresting' || phase === 'kicked_out') && (
        <div className="fixed inset-x-4 bottom-10 z-30 flex justify-center pointer-events-none">
          <div
            className={`px-6 py-4 rounded-xl border shadow-2xl text-center max-w-xl ${
              cutsceneBanner.tone === 'red'
                ? 'bg-red-950/92 border-red-500/60'
                : 'bg-amber-950/92 border-amber-500/60'
            }`}
          >
            <p className="font-display text-base font-bold text-slate-50 tracking-wide">
              {cutsceneBanner.title}
            </p>
            <p className="text-xs text-slate-200 mt-1">{cutsceneBanner.subtitle}</p>
          </div>
        </div>
      )}

      {/* Toast Notification Banner */}
      {toast && phase === 'playing' && (
        <div className="fixed top-22 inset-x-4 z-20 flex justify-center pointer-events-none">
          <div
            className={`px-4 py-2 rounded-lg border text-xs font-medium shadow-lg ${
              toast.tone === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-200'
                : toast.tone === 'danger'
                  ? 'bg-red-950/95 border-red-500/50 text-red-200'
                  : 'bg-[#0B0E14]/92 border-white/15 text-slate-200'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Context Proximity Prompt (Pickpocket / Shelf Display / Checkout Register / Banned Door) */}
      {phase === 'playing' && proximity.type !== 'none' && !walletOpen && !mapOpen && !settingsOpen && (
        <div className="fixed inset-x-4 bottom-24 z-20 flex justify-center pointer-events-none">
          <button
            type="button"
            disabled={!proximity.canInteract}
            onClick={() => handleInteract(proximity)}
            className={`pointer-events-auto px-5 py-2.5 rounded-xl border text-left transition-colors shadow-xl ${
              proximity.canInteract
                ? 'bg-[#0B0E14]/95 border-amber-500/70 hover:bg-[#141923] cursor-pointer'
                : 'bg-[#0B0E14]/90 border-white/15 opacity-85 cursor-default'
            }`}
          >
            <div className="flex items-center gap-3">
              <span
                className={`font-mono-tabular text-xs font-bold px-2 py-0.5 rounded ${
                  proximity.canInteract ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                }`}
              >
                {proximity.canInteract ? 'E' : '!'}
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-100">{proximity.label}</p>
                <p className="text-xs text-slate-400">{proximity.sublabel}</p>
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      {phase === 'playing' && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[96vw] pointer-events-auto">
          <button
            type="button"
            onClick={() => setHudCollapsed((c) => !c)}
            className="mb-1.5 px-3 py-1 rounded-md bg-[#0B0E14]/90 border border-white/12 text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            {hudCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {hudCollapsed ? 'Show Controls (H)' : 'Hide Controls (H)'}
          </button>

          {!hudCollapsed && (
            <div className="bg-[#0B0E14]/92 border border-white/12 rounded-xl px-3 py-2 shadow-2xl flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setCameraMode((m) => (m === 'third' ? 'first' : 'third'))}
                className="px-3 py-1.5 rounded-lg bg-[#141923] hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-amber-400" />
                {cameraMode === 'third' ? '3rd Person (V)' : '1st Person (V)'}
              </button>

              <button
                type="button"
                onClick={() => setMapOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-[#141923] hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MapIcon className="w-3.5 h-3.5 text-amber-400" />
                Map (M)
              </button>

              <button
                type="button"
                onClick={() => setWalletOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-[#141923] hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5 text-amber-400" />
                Wallet ({usableCards.length})
              </button>

              <button
                type="button"
                onClick={() => setTimeSpeed((s) => (s === 1 ? 2 : 1))}
                className="px-3 py-1.5 rounded-lg bg-[#141923] hover:bg-white/10 border border-white/10 text-xs font-mono-tabular font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5 text-slate-400" />
                Clock {timeSpeed}×
              </button>

              {quotaMet && (
                <button
                  type="button"
                  onClick={finishDay}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  End Day & Pass
                </button>
              )}

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-[#141923] hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-slate-400" />
                {settings.mode === 'live-api' ? 'Live API' : 'JS Mirror'}
              </button>

              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="p-1.5 rounded-lg bg-[#141923] hover:bg-white/10 border border-white/10 text-slate-300 cursor-pointer shrink-0"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={startNewRun}
                aria-label="Restart run"
                title="Restart at new random spawn"
                className="p-1.5 rounded-lg bg-[#141923] hover:bg-white/10 border border-white/10 text-slate-300 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <span className="hidden xl:inline text-[11px] text-slate-400 pl-2 border-l border-white/10 whitespace-nowrap">
                WASD Move · Shift Sprint · Drag Look · E Interact
              </span>
            </div>
          )}
        </div>
      )}

      {/* Title & Briefing Overlay (Over Live 3D Downtown Orbit) */}
      {phase === 'title' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 p-4 pointer-events-auto">
          <div className="w-full max-w-xl bg-[#0B0E14]/94 border border-white/15 rounded-2xl p-8 shadow-2xl">
            <p className="text-xs font-mono-tabular text-amber-400">
              15-Feature LightGBM Fraud Evasion · Threshold {(settings.localThreshold * 100).toFixed(1)}%
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-50 mt-2 tracking-tight">
              RedFlag 3D
            </h1>
            <p className="text-sm text-slate-300 mt-3 leading-relaxed">
              Roam a full downtown district with 10 walkable stocked stores—from Tech &amp; Electronics to Grocery, Boutique, and Luxury Watches. Pickpocket pedestrians, walk inside stores to browse shelves and swipe at the register, and spend{' '}
              <span className="font-mono-tabular font-semibold text-amber-400">$10,000</span> before 4:00 AM without getting arrested by patrolling police.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-3 text-xs bg-[#141923] border border-white/10 rounded-xl p-4">
              <div>
                <p className="text-slate-400">Movement &amp; Look</p>
                <p className="text-slate-100 font-medium mt-0.5">WASD + Shift · Drag Mouse / Arrows</p>
              </div>
              <div>
                <p className="text-slate-400">View, Map &amp; Interact</p>
                <p className="text-slate-100 font-medium mt-0.5">V (3P/1P) · M (Map) · E (Steal / Buy)</p>
              </div>
              <div>
                <p className="text-slate-400">Walkable Interiors</p>
                <p className="text-slate-100 font-medium mt-0.5">Doors open automatically — buy at shelves or counter</p>
              </div>
              <div>
                <p className="text-slate-400">Police Patrol Response</p>
                <p className="text-slate-100 font-medium mt-0.5">Nearby = Arrest · Far on mild flag = Kicked Out</p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={startNewRun}
                className="px-6 py-3 text-sm font-semibold rounded-xl bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Start Heist
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="px-4 py-3 text-xs font-medium rounded-xl border border-white/15 bg-[#141923] text-slate-200 hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Connect Live RedFlag API
              </button>
            </div>

            {runHistory.length > 0 && (
              <div className="mt-6 pt-5 border-t border-white/10">
                <p className="text-xs font-medium text-slate-400 mb-2">Recent Runs</p>
                <div className="space-y-1.5">
                  {runHistory.slice(0, 3).map((run) => (
                    <div
                      key={run.id}
                      className="flex items-center justify-between text-xs font-mono-tabular text-slate-300"
                    >
                      <span
                        className={
                          run.outcome === 'victory'
                            ? 'text-emerald-400'
                            : run.outcome === 'arrested'
                              ? 'text-red-400'
                              : 'text-amber-300'
                        }
                      >
                        {run.outcome === 'victory'
                          ? 'PASSED'
                          : run.outcome === 'arrested'
                            ? 'ARRESTED'
                            : 'QUOTA MISSED'}
                      </span>
                      <span>
                        ${run.totalSpent.toLocaleString()} · {run.cardsStolen} cards · {run.swipesCount} swipes
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pickpocket Stealth Timing-Bar Overlay */}
      {phase === 'pickpocketing' && pickpocketNpc && (
        <PickpocketBar
          targetLabel={pickpocketNpc.label}
          onResult={handlePickpocketResult}
          onCancel={() => {
            setPickpocketNpc(null);
            setPhase('playing');
          }}
        />
      )}

      {/* Store POS Checkout Terminal Modal */}
      {phase === 'shopping' && activeStore && (
        <PosTerminalModal
          store={activeStore}
          initialItemId={preselectedItemId}
          cards={cards}
          activeCardId={activeCardId}
          gameMinutes={gameMinutes}
          dayOfWeek={dayOfWeek}
          totalSpent={totalSpent}
          settings={settings}
          policeNearby={minimap?.policeAvailableNearPlayer ?? true}
          policeDistance={minimap?.policeDistanceToPlayer ?? 35}
          policeBoloAlert={policeBoloAlert}
          onSelectCard={(id) => setActiveCardId(id)}
          onSwipe={handleSwipeCard}
          onClose={() => {
            setActiveStoreId(null);
            setPreselectedItemId(null);
            setPhase('playing');
          }}
        />
      )}

      {/* District Map & Police Patrol Tracker */}
      {mapOpen && (
        <DistrictMapModal
          snapshot={minimap}
          bannedStoreIds={bannedStoreIds}
          policeBoloAlert={policeBoloAlert}
          onClose={() => setMapOpen(false)}
        />
      )}

      {/* Stolen Wallet & Swipe Log Drawer */}
      {walletOpen && (
        <WalletDrawer
          cards={cards}
          activeCardId={activeCardId}
          swipeHistory={swipeHistory}
          gameMinutes={gameMinutes}
          onSelectCard={(id) => setActiveCardId(id)}
          onClose={() => setWalletOpen(false)}
        />
      )}

      {/* RedFlag Model Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onSave={handleSaveSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* End-of-Run Modal (Arrested SHAP Dossier / Victory / Quota Missed) */}
      {(phase === 'arrested' || phase === 'victory' || phase === 'failed_time') && (
        <EndScreenModal
          phase={phase}
          totalSpent={totalSpent}
          cardsCount={cards.length}
          swipeHistory={swipeHistory}
          arrestSwipe={arrestSwipe}
          onRestart={startNewRun}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}
    </div>
  );
}
