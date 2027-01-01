import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Edit3,
  Gavel,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
  Undo2,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  addCustomAuctionPlayer,
  callAuctionPlayer,
  createAuctionTeam,
  deleteAuctionTeam,
  deleteCustomAuctionPlayer,
  downloadAuctionSquadsCsv,
  fetchAuctionState,
  flushAuctionSettingsKeepalive,
  markAuctionSold,
  markAuctionUnsold,
  placeAuctionBid,
  resetAuctionRoom,
  undoAuctionBid,
  updateAuctionSettings,
  updateAuctionTeam,
} from '../lib/api.ts';
import { useLiveSync } from '../lib/liveSync.ts';
import type { AuctionRoomState, AuctionTeamState, PlayingRole } from '../types/spl.ts';

interface AuctionRoomProps {
  adminToken: string;
  adminEmail: string;
  onOpenAdmin: () => void;
  onOpenBackups?: () => void;
}

const AUCTION_DRAFTS_KEY = 'spl_auction_drafts_v1';

interface SavedAuctionDrafts {
  newTeamName?: string;
  newTeamCode?: string;
  newTeamIdentity?: string;
  newTeamColor?: string;
  newTeamPurse?: string;
  newPlayerName?: string;
  newPlayerRole?: PlayingRole;
  newPlayerBaseBid?: string;
  pendingRules?: {
    auctionTitle: string;
    currencySymbol: string;
    startingPurse: string;
    baseBid: string;
    maxSquadSize: string;
    bidIncrements: number[];
  };
}

function readAuctionDrafts(): SavedAuctionDrafts {
  try {
    const raw = window.localStorage.getItem(AUCTION_DRAFTS_KEY);
    return raw ? (JSON.parse(raw) as SavedAuctionDrafts) : {};
  } catch {
    return {};
  }
}

function writeAuctionDrafts(next: SavedAuctionDrafts): void {
  try {
    window.localStorage.setItem(AUCTION_DRAFTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues
  }
}

const ROLE_OPTIONS: PlayingRole[] = ['Batsman', 'Bowler', 'All-Rounder', 'Wicket-Keeper'];
const COLOR_PRESETS = [
  '#D4AF37',
  '#F59E0B',
  '#38BDF8',
  '#34D399',
  '#818CF8',
  '#F97316',
  '#F43F5E',
  '#94A3B8',
];

function playAuctionTone(kind: 'bid' | 'sold' | 'unsold') {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    if (kind === 'bid') {
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(680, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } else if (kind === 'sold') {
      osc.frequency.setValueAtTime(340, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(160, ctx.currentTime + 0.22);
      gain.gain.setValueAtTime(0.16, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } else {
      osc.frequency.setValueAtTime(260, ctx.currentTime);
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    }
  } catch {
    // Ignore audio context restriction
  }
}

export function AuctionRoom({
  adminToken,
  adminEmail,
  onOpenAdmin,
  onOpenBackups,
}: AuctionRoomProps) {
  const [state, setState] = useState<AuctionRoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastAnnouncement, setLastAnnouncement] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [increment, setIncrement] = useState<number>(250);
  const [customBidAmount, setCustomBidAmount] = useState('');
  const [customBidTeamId, setCustomBidTeamId] = useState('');
  const [activeTab, setActiveTab] = useState<'pool' | 'sold' | 'unsold' | 'squads'>('pool');

  // Customize Drawer State (Admin only)
  const [showCustomize, setShowCustomize] = useState(false);
  const [customTab, setCustomTab] = useState<'rules' | 'teams' | 'players'>('rules');

  // Custom Auction Rules & Increments Draft
  const [titleDraft, setTitleDraft] = useState(
    () => readAuctionDrafts().pendingRules?.auctionTitle || 'SPL Season 1 Live Auction'
  );
  const [currencyDraft, setCurrencyDraft] = useState(
    () => readAuctionDrafts().pendingRules?.currencySymbol || '₹'
  );
  const [purseDraft, setPurseDraft] = useState(
    () => readAuctionDrafts().pendingRules?.startingPurse || '10000'
  );
  const [baseBidDraft, setBaseBidDraft] = useState(
    () => readAuctionDrafts().pendingRules?.baseBid || '500'
  );
  const [maxSquadDraft, setMaxSquadDraft] = useState(
    () => readAuctionDrafts().pendingRules?.maxSquadSize || '15'
  );
  const [incrementsDraft, setIncrementsDraft] = useState<number[]>(
    () => readAuctionDrafts().pendingRules?.bidIncrements || [100, 250, 500, 1000]
  );
  const [newIncrementInput, setNewIncrementInput] = useState('');

  // Custom Team Form State (auto-restored if admin leaves mid-form)
  const [newTeamName, setNewTeamName] = useState(() => readAuctionDrafts().newTeamName || '');
  const [newTeamCode, setNewTeamCode] = useState(() => readAuctionDrafts().newTeamCode || '');
  const [newTeamIdentity, setNewTeamIdentity] = useState(
    () => readAuctionDrafts().newTeamIdentity || ''
  );
  const [newTeamColor, setNewTeamColor] = useState(
    () => readAuctionDrafts().newTeamColor || '#D4AF37'
  );
  const [newTeamPurse, setNewTeamPurse] = useState(() => readAuctionDrafts().newTeamPurse || '');

  // Inline Edit Team State
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamCode, setEditTeamCode] = useState('');
  const [editTeamIdentity, setEditTeamIdentity] = useState('');
  const [editTeamColor, setEditTeamColor] = useState('#D4AF37');
  const [editTeamPurse, setEditTeamPurse] = useState('');

  // Custom Player Form State (auto-restored if admin leaves mid-form)
  const [newPlayerName, setNewPlayerName] = useState(() => readAuctionDrafts().newPlayerName || '');
  const [newPlayerRole, setNewPlayerRole] = useState<PlayingRole>(() => {
    const saved = readAuctionDrafts().newPlayerRole;
    return saved && ROLE_OPTIONS.includes(saved) ? saved : 'All-Rounder';
  });
  const [newPlayerBaseBid, setNewPlayerBaseBid] = useState(
    () => readAuctionDrafts().newPlayerBaseBid || ''
  );

  const [rulesSaveState, setRulesSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const lastServerRulesKeyRef = useRef<string>('');
  const rulesDirtyRef = useRef(Boolean(readAuctionDrafts().pendingRules));
  const latestRulesFlushRef = useRef<{
    token: string;
    dirty: boolean;
    settings: {
      auctionTitle: string;
      currencySymbol: string;
      startingPurse: number;
      baseBid: number;
      maxSquadSize: number;
      bidIncrements: number[];
    } | null;
  }>({ token: '', dirty: false, settings: null });

  const isAuctioneer = Boolean(adminToken);
  const sym = state?.currencySymbol || '₹';
  const bidIncrements = state?.bidIncrements?.length ? state.bidIncrements : [100, 250, 500, 1000];

  const makeRulesKey = (
    title: string,
    currency: string,
    purse: number,
    baseBid: number,
    maxSquad: number,
    increments: number[]
  ) => JSON.stringify([title.trim(), currency.trim(), Math.round(purse), Math.round(baseBid), Math.round(maxSquad), increments]);

  const syncDraftsFromState = useCallback((next: AuctionRoomState, forceRules = false) => {
    const serverKey = makeRulesKey(
      next.auctionTitle,
      next.currencySymbol,
      next.startingPurse,
      next.baseBid,
      next.maxSquadSize,
      next.bidIncrements
    );
    lastServerRulesKeyRef.current = serverKey;
    if (forceRules || !rulesDirtyRef.current) {
      setTitleDraft(next.auctionTitle);
      setCurrencyDraft(next.currencySymbol);
      setPurseDraft(String(next.startingPurse));
      setBaseBidDraft(String(next.baseBid));
      setMaxSquadDraft(String(next.maxSquadSize));
      setIncrementsDraft(next.bidIncrements);
      rulesDirtyRef.current = false;
    }
    setIncrement((curr) =>
      next.bidIncrements.includes(curr) ? curr : next.bidIncrements[0] || 100
    );
    setCustomBidTeamId((curr) =>
      next.teams.some((t) => t.id === curr) ? curr : next.teams[0]?.id || ''
    );
  }, []);

  const loadState = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const next = await fetchAuctionState();
        setState(next);
        syncDraftsFromState(next, false);
        setErrorMsg('');
      } catch (err) {
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load Auction Room.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [syncDraftsFromState]
  );

  useEffect(() => {
    void loadState(false);
    // Gentle fallback poll in case a proxy buffers SSE
    const id = window.setInterval(() => {
      void loadState(true);
    }, 20000);
    return () => window.clearInterval(id);
  }, [loadState]);

  useLiveSync(['auction'], () => {
    void loadState(true);
  });

  // Auto-save custom auction rules & bid increments when changed by auctioneer
  useEffect(() => {
    if (!isAuctioneer || !state || !showCustomize) return;
    const parsedPurse = Number(purseDraft);
    const parsedBase = Number(baseBidDraft);
    const parsedSquad = Number(maxSquadDraft);
    const draftValid =
      titleDraft.trim().length >= 2 &&
      currencyDraft.trim().length >= 1 &&
      Number.isFinite(parsedPurse) &&
      parsedPurse >= 100 &&
      Number.isFinite(parsedBase) &&
      parsedBase >= 1 &&
      Number.isFinite(parsedSquad) &&
      parsedSquad >= 1 &&
      parsedSquad <= 40 &&
      incrementsDraft.length > 0;
    if (!draftValid) return;

    const draftKey = makeRulesKey(
      titleDraft,
      currencyDraft,
      parsedPurse,
      parsedBase,
      parsedSquad,
      incrementsDraft
    );
    if (draftKey === lastServerRulesKeyRef.current) {
      rulesDirtyRef.current = false;
      return;
    }

    rulesDirtyRef.current = true;
    const validSettings = {
      auctionTitle: titleDraft.trim(),
      currencySymbol: currencyDraft.trim(),
      startingPurse: Math.round(parsedPurse),
      baseBid: Math.round(parsedBase),
      maxSquadSize: Math.round(parsedSquad),
      bidIncrements: incrementsDraft,
    };
    latestRulesFlushRef.current = {
      token: adminToken,
      dirty: true,
      settings: validSettings,
    };
    writeAuctionDrafts({
      ...readAuctionDrafts(),
      pendingRules: {
        auctionTitle: titleDraft,
        currencySymbol: currencyDraft,
        startingPurse: purseDraft,
        baseBid: baseBidDraft,
        maxSquadSize: maxSquadDraft,
        bidIncrements: incrementsDraft,
      },
    });
    setRulesSaveState('saving');
    const timer = window.setTimeout(() => {
      updateAuctionSettings(adminToken, validSettings)
        .then((next) => {
          rulesDirtyRef.current = false;
          latestRulesFlushRef.current = { token: adminToken, dirty: false, settings: null };
          const existing = readAuctionDrafts();
          delete existing.pendingRules;
          writeAuctionDrafts(existing);
          setState(next);
          syncDraftsFromState(next, false);
          setRulesSaveState('saved');
          setErrorMsg('');
        })
        .catch((err) => {
          setRulesSaveState('idle');
          setErrorMsg(err instanceof Error ? err.message : 'Auto-save failed.');
        });
    }, 650);

    return () => window.clearTimeout(timer);
  }, [
    adminToken,
    baseBidDraft,
    currencyDraft,
    incrementsDraft,
    isAuctioneer,
    maxSquadDraft,
    purseDraft,
    showCustomize,
    state,
    syncDraftsFromState,
    titleDraft,
  ]);

  // Persist unsaved custom team & player form drafts across reloads/exits
  useEffect(() => {
    const existing = readAuctionDrafts();
    writeAuctionDrafts({
      ...existing,
      newTeamName,
      newTeamCode,
      newTeamIdentity,
      newTeamColor,
      newTeamPurse,
      newPlayerName,
      newPlayerRole,
      newPlayerBaseBid,
    });
  }, [
    newTeamName,
    newTeamCode,
    newTeamIdentity,
    newTeamColor,
    newTeamPurse,
    newPlayerName,
    newPlayerRole,
    newPlayerBaseBid,
  ]);

  // Flush dirty auction settings immediately when leaving the website / hiding the app
  useEffect(() => {
    const flushNow = () => {
      const cur = latestRulesFlushRef.current;
      if (cur.token && cur.dirty && cur.settings) {
        flushAuctionSettingsKeepalive(cur.token, cur.settings);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', handleVisibility);
      flushNow();
    };
  }, []);

  const applyNewState = (next: AuctionRoomState, notice?: string) => {
    setState(next);
    syncDraftsFromState(next);
    if (notice) setLastAnnouncement(notice);
    setErrorMsg('');
  };

  const handleCallPlayer = async (regId: string, baseBidOverride?: number) => {
    if (!adminToken) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await callAuctionPlayer(adminToken, regId, baseBidOverride);
      applyNewState(next, '');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to call player.');
    } finally {
      setBusy(false);
    }
  };

  const handleBid = async (teamId: string) => {
    if (!adminToken) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await placeAuctionBid(adminToken, teamId, increment);
      applyNewState(next);
      if (soundEnabled) playAuctionTone('bid');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bid rejected.');
    } finally {
      setBusy(false);
    }
  };

  const handleCustomExactBid = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken || !customBidTeamId) return;
    const amt = Number(customBidAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Enter a valid custom bid amount.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await placeAuctionBid(adminToken, customBidTeamId, undefined, amt);
      applyNewState(next);
      setCustomBidAmount('');
      if (soundEnabled) playAuctionTone('bid');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Custom bid rejected.');
    } finally {
      setBusy(false);
    }
  };

  const handleSold = async () => {
    if (!adminToken || !state?.currentLot) return;
    const msg = `${state.currentLot.fullName} sold to ${state.currentLot.leadingTeamName} for ${sym}${state.currentLot.currentBid}`;
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await markAuctionSold(adminToken);
      applyNewState(next, msg);
      if (soundEnabled) playAuctionTone('sold');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to mark sold.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnsold = async () => {
    if (!adminToken || !state?.currentLot) return;
    const msg = `${state.currentLot.fullName} passed unsold`;
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await markAuctionUnsold(adminToken);
      applyNewState(next, msg);
      if (soundEnabled) playAuctionTone('unsold');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to mark unsold.');
    } finally {
      setBusy(false);
    }
  };

  const handleUndoBid = async () => {
    if (!adminToken) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await undoAuctionBid(adminToken);
      applyNewState(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Nothing to undo.');
    } finally {
      setBusy(false);
    }
  };

  // --- Custom Auction Rules & Increments Handlers ---
  const handleAddIncrementChip = () => {
    const val = Math.round(Number(newIncrementInput));
    if (!Number.isFinite(val) || val < 1) {
      setErrorMsg('Enter a positive bid increment value.');
      return;
    }
    if (incrementsDraft.length >= 8) {
      setErrorMsg('Maximum 8 custom bid increments allowed.');
      return;
    }
    if (!incrementsDraft.includes(val)) {
      setIncrementsDraft((prev) => [...prev, val].sort((a, b) => a - b));
    }
    setNewIncrementInput('');
    setErrorMsg('');
  };

  const handleRemoveIncrementChip = (val: number) => {
    if (incrementsDraft.length <= 1) {
      setErrorMsg('Keep at least 1 bid increment.');
      return;
    }
    setIncrementsDraft((prev) => prev.filter((item) => item !== val));
  };

  const handleSaveRules = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await updateAuctionSettings(adminToken, {
        auctionTitle: titleDraft,
        currencySymbol: currencyDraft,
        startingPurse: Number(purseDraft),
        baseBid: Number(baseBidDraft),
        maxSquadSize: Number(maxSquadDraft),
        bidIncrements: incrementsDraft,
      });
      rulesDirtyRef.current = false;
      latestRulesFlushRef.current = { token: adminToken, dirty: false, settings: null };
      const existing = readAuctionDrafts();
      delete existing.pendingRules;
      writeAuctionDrafts(existing);
      applyNewState(next, 'Custom auction rules and bid increments saved.');
      setRulesSaveState('saved');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save auction rules.');
    } finally {
      setBusy(false);
    }
  };

  // --- Custom Franchise Teams Handlers ---
  const handleCreateTeam = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    if (newTeamName.trim().length < 2) {
      setErrorMsg('Enter a franchise team name (min 2 characters).');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await createAuctionTeam(adminToken, {
        name: newTeamName.trim(),
        shortCode: newTeamCode.trim().toUpperCase(),
        identity: newTeamIdentity.trim() || 'Franchise',
        accentColor: newTeamColor,
        customPurse: newTeamPurse ? Number(newTeamPurse) : null,
      });
      applyNewState(next, `Added team: ${newTeamName.trim()}`);
      setNewTeamName('');
      setNewTeamCode('');
      setNewTeamIdentity('');
      setNewTeamPurse('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add team.');
    } finally {
      setBusy(false);
    }
  };

  const beginEditTeam = (team: AuctionTeamState) => {
    setEditingTeamId(team.id);
    setEditTeamName(team.name);
    setEditTeamCode(team.shortCode);
    setEditTeamIdentity(team.identity);
    setEditTeamColor(team.accentColor || '#D4AF37');
    setEditTeamPurse(team.customPurse ? String(team.customPurse) : '');
  };

  const handleSaveTeamEdit = async (id: string) => {
    if (!adminToken) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await updateAuctionTeam(adminToken, id, {
        name: editTeamName.trim(),
        shortCode: editTeamCode.trim().toUpperCase(),
        identity: editTeamIdentity.trim() || 'Franchise',
        accentColor: editTeamColor,
        customPurse: editTeamPurse.trim() ? Number(editTeamPurse) : null,
      });
      applyNewState(next, `Updated team: ${editTeamName.trim()}`);
      setEditingTeamId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update team.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTeam = async (team: AuctionTeamState) => {
    if (!adminToken) return;
    if (!window.confirm(`Remove "${team.name}" from the auction?`)) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await deleteAuctionTeam(adminToken, team.id);
      applyNewState(next, `Removed team: ${team.name}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete team.');
    } finally {
      setBusy(false);
    }
  };

  // --- Custom Auction Player Handlers ---
  const handleAddCustomPlayer = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    if (newPlayerName.trim().length < 2) {
      setErrorMsg('Enter player name.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await addCustomAuctionPlayer(adminToken, {
        fullName: newPlayerName.trim(),
        playingRole: newPlayerRole,
        baseBid: newPlayerBaseBid ? Number(newPlayerBaseBid) : undefined,
      });
      applyNewState(next, `Added custom player: ${newPlayerName.trim()}`);
      setNewPlayerName('');
      setNewPlayerBaseBid('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add custom player.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCustomPlayer = async (regId: string) => {
    if (!adminToken) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await deleteCustomAuctionPlayer(adminToken, regId);
      applyNewState(next, `Removed ${regId} from pool.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete player.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetAuction = async () => {
    if (!adminToken) return;
    if (!window.confirm('Reset all sold players and unsold tags? Your custom teams, players, and bid increments will be preserved.')) {
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const next = await resetAuctionRoom(adminToken);
      applyNewState(next, 'Auction results reset. Custom teams and rules preserved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reset auction.');
    } finally {
      setBusy(false);
    }
  };

  const currentLot = state?.currentLot || null;

  return (
    <section className="min-h-[calc(100vh-140px)] bg-[#060913] py-8 lg:py-10">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Room Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-5 md:flex-row md:items-center">
          <div>
            <p className="text-xs font-medium text-[#FACC15]">
              {state?.teams.length ?? 8} Franchise Teams · Max Squad {state?.maxSquadSize ?? 15} ·{' '}
              {isAuctioneer ? `Auctioneer Mode (${adminEmail})` : 'Live Spectator View'}
            </p>
            <h1 className="font-display mt-1 text-3xl font-bold text-white sm:text-4xl">
              {state?.auctionTitle || 'Special Auction Room'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-[#D4AF37]"
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#FACC15]" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              {soundEnabled ? 'Sound On' : 'Muted'}
            </button>
            <button
              type="button"
              onClick={() => void loadState(false)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-[#D4AF37]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Sync
            </button>
            {isAuctioneer ? (
              <>
                <button
                  type="button"
                  onClick={() => setShowCustomize((s) => !s)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
                    showCustomize
                      ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#FACC15]'
                      : 'border-white/15 bg-[#090F1E] text-slate-200 hover:border-[#D4AF37]'
                  }`}
                >
                  <Settings className="h-3.5 w-3.5" />
                  Customize Auction
                </button>
                {onOpenBackups && (
                  <button
                    type="button"
                    onClick={onOpenBackups}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-[#D4AF37]"
                  >
                    <History className="h-3.5 w-3.5 text-[#FACC15]" />
                    Backups
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void downloadAuctionSquadsCsv(adminToken)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-2 text-xs font-bold text-[#060913] hover:bg-[#FACC15]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-2 text-xs font-bold text-[#060913] hover:bg-[#FACC15]"
              >
                <Gavel className="h-3.5 w-3.5" />
                Auctioneer Login
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {lastAnnouncement && (
          <div className="mt-4 rounded-lg border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-2.5 text-sm font-semibold text-[#FDE68A]">
            {lastAnnouncement}
          </div>
        )}

        {/* Customize Auction Panel (Admin Only) */}
        {isAuctioneer && showCustomize && (
          <div className="mt-5 rounded-xl border border-[#D4AF37]/40 bg-[#090F1E] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div className="inline-flex rounded-lg border border-white/10 bg-[#060913] p-1">
                {(
                  [
                    ['rules', 'Rules & Bid Increments'],
                    ['teams', `Franchise Teams (${state?.teams.length ?? 0})`],
                    ['players', 'Add Custom Player'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCustomTab(key)}
                    className={`cursor-pointer whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      customTab === key
                        ? 'bg-[#D4AF37] text-[#060913]'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResetAuction()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-900/50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Sold History
                </button>
                <button
                  type="button"
                  aria-label="Close customize panel"
                  onClick={() => setShowCustomize(false)}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/15 text-slate-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Tab 1: Custom Auction Rules & Custom Bid Increments */}
            {customTab === 'rules' && (
              <form onSubmit={handleSaveRules} className="mt-5 space-y-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="sm:col-span-2">
                    <label htmlFor="cfg-title" className="block text-xs font-medium text-slate-300">
                      Custom Auction Title
                    </label>
                    <input
                      id="cfg-title"
                      type="text"
                      maxLength={80}
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#060913] px-3 py-2 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfg-cur" className="block text-xs font-medium text-slate-300">
                      Currency / Unit
                    </label>
                    <input
                      id="cfg-cur"
                      type="text"
                      maxLength={4}
                      value={currencyDraft}
                      onChange={(e) => setCurrencyDraft(e.target.value)}
                      placeholder="₹ or pts"
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-white/15 bg-[#060913] px-3 py-2 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfg-purse" className="block text-xs font-medium text-slate-300">
                      Default Team Purse
                    </label>
                    <input
                      id="cfg-purse"
                      type="number"
                      min={100}
                      value={purseDraft}
                      onChange={(e) => setPurseDraft(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-white/15 bg-[#060913] px-3 py-2 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="cfg-base" className="block text-xs font-medium text-slate-300">
                      Default Base Bid
                    </label>
                    <input
                      id="cfg-base"
                      type="number"
                      min={1}
                      value={baseBidDraft}
                      onChange={(e) => setBaseBidDraft(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-white/15 bg-[#060913] px-3 py-2 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-3">
                    <label htmlFor="cfg-squad" className="block text-xs font-medium text-slate-300">
                      Max Squad Size / Team
                    </label>
                    <input
                      id="cfg-squad"
                      type="number"
                      min={1}
                      max={40}
                      value={maxSquadDraft}
                      onChange={(e) => setMaxSquadDraft(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-white/15 bg-[#060913] px-3 py-2 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-9">
                    <span className="block text-xs font-medium text-slate-300">
                      Custom Bid Increments (up to 8 quick-bid steps)
                    </span>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {incrementsDraft.map((val) => (
                        <span
                          key={val}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2.5 py-1.5 font-mono-tabular text-xs font-semibold text-[#FACC15]"
                        >
                          +{currencyDraft}
                          {val}
                          <button
                            type="button"
                            aria-label={`Remove increment ${val}`}
                            onClick={() => handleRemoveIncrementChip(val)}
                            className="cursor-pointer text-[#FACC15]/70 hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                      <div className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          value={newIncrementInput}
                          onChange={(e) => setNewIncrementInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddIncrementChip();
                            }
                          }}
                          placeholder="Add step"
                          className="font-mono-tabular w-24 rounded-md border border-white/15 bg-[#060913] px-2.5 py-1.5 text-xs text-white focus:border-[#D4AF37] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleAddIncrementChip}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/20 bg-[#060913] px-2.5 py-1.5 text-xs font-semibold text-white hover:border-[#D4AF37]"
                        >
                          <Plus className="h-3 w-3" />
                          Add
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-400">
                    {rulesSaveState === 'saving'
                      ? 'Saving changes...'
                      : rulesSaveState === 'saved'
                      ? 'Saved & synced across all devices'
                      : 'Changes auto-save and sync across all devices'}
                  </span>
                  <button
                    type="submit"
                    disabled={busy}
                    className="cursor-pointer rounded-lg bg-[#D4AF37] px-5 py-2.5 text-xs font-bold text-[#060913] hover:bg-[#FACC15] disabled:opacity-50"
                  >
                    Save Now
                  </button>
                </div>
              </form>
            )}

            {/* Tab 2: Custom Franchise Teams CRUD */}
            {customTab === 'teams' && (
              <div className="mt-5 space-y-5">
                <form
                  onSubmit={handleCreateTeam}
                  className="grid gap-3 rounded-lg border border-white/10 bg-[#060913] p-4 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-3">
                    <label htmlFor="tm-name" className="block text-xs text-slate-400">
                      Team Name
                    </label>
                    <input
                      id="tm-name"
                      type="text"
                      maxLength={40}
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      placeholder="e.g. Shrihati Eagles"
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="tm-code" className="block text-xs text-slate-400">
                      Code (2–4 chars)
                    </label>
                    <input
                      id="tm-code"
                      type="text"
                      maxLength={4}
                      value={newTeamCode}
                      onChange={(e) => setNewTeamCode(e.target.value.toUpperCase())}
                      placeholder="SE"
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="tm-id" className="block text-xs text-slate-400">
                      Label / Colors
                    </label>
                    <input
                      id="tm-id"
                      type="text"
                      maxLength={40}
                      value={newTeamIdentity}
                      onChange={(e) => setNewTeamIdentity(e.target.value)}
                      placeholder="Blue & Gold"
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="tm-purse" className="block text-xs text-slate-400">
                      Custom Purse (opt)
                    </label>
                    <input
                      id="tm-purse"
                      type="number"
                      min={100}
                      value={newTeamPurse}
                      onChange={(e) => setNewTeamPurse(e.target.value)}
                      placeholder={`${state?.startingPurse ?? 10000}`}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-sm text-white"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <span className="block text-xs text-slate-400">Accent</span>
                    <input
                      type="color"
                      value={newTeamColor}
                      onChange={(e) => setNewTeamColor(e.target.value)}
                      className="mt-1 h-[38px] w-full cursor-pointer rounded-md border border-white/15 bg-[#090F1E] p-1"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 py-2.5 text-xs font-bold text-[#060913] hover:bg-[#FACC15]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Team
                    </button>
                  </div>
                </form>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(state?.teams || []).map((team) => {
                    const isEditing = editingTeamId === team.id;
                    return (
                      <div
                        key={team.id}
                        className="rounded-lg border border-white/10 bg-[#060913] p-4"
                      >
                        {isEditing ? (
                          <div className="space-y-2.5">
                            <input
                              type="text"
                              value={editTeamName}
                              onChange={(e) => setEditTeamName(e.target.value)}
                              className="w-full rounded border border-white/20 bg-[#090F1E] px-2.5 py-1.5 text-sm text-white"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                maxLength={4}
                                value={editTeamCode}
                                onChange={(e) => setEditTeamCode(e.target.value.toUpperCase())}
                                className="font-mono-tabular rounded border border-white/20 bg-[#090F1E] px-2.5 py-1.5 text-xs text-white"
                              />
                              <input
                                type="number"
                                value={editTeamPurse}
                                onChange={(e) => setEditTeamPurse(e.target.value)}
                                placeholder="Default purse"
                                className="font-mono-tabular rounded border border-white/20 bg-[#090F1E] px-2.5 py-1.5 text-xs text-white"
                              />
                            </div>
                            <input
                              type="text"
                              value={editTeamIdentity}
                              onChange={(e) => setEditTeamIdentity(e.target.value)}
                              placeholder="Identity"
                              className="w-full rounded border border-white/20 bg-[#090F1E] px-2.5 py-1.5 text-xs text-white"
                            />
                            <div className="flex flex-wrap gap-1.5">
                              {COLOR_PRESETS.map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  aria-label={`Set color ${c}`}
                                  onClick={() => setEditTeamColor(c)}
                                  className={`h-5 w-5 cursor-pointer rounded-full border ${
                                    editTeamColor === c ? 'border-white scale-110' : 'border-transparent'
                                  }`}
                                  style={{ backgroundColor: c }}
                                />
                              ))}
                            </div>
                            <div className="flex gap-2 pt-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSaveTeamEdit(team.id)}
                                className="inline-flex cursor-pointer items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                              >
                                <Check className="h-3 w-3" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTeamId(null)}
                                className="cursor-pointer rounded border border-white/20 px-3 py-1 text-xs text-slate-300"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: team.accentColor }}
                                />
                                <span className="font-mono-tabular text-xs font-bold text-[#FACC15]">
                                  {team.shortCode}
                                </span>
                                <span className="truncate text-xs text-slate-400">
                                  {team.identity}
                                </span>
                              </div>
                              <p className="mt-1 truncate font-semibold text-white">{team.name}</p>
                              <p className="font-mono-tabular mt-0.5 text-xs text-slate-400">
                                Purse: {sym}
                                {team.startingPurse}
                                {team.customPurse ? ' (custom)' : ''} · {team.players.length} bought
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={`Edit ${team.name}`}
                                onClick={() => beginEditTeam(team)}
                                className="cursor-pointer rounded p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${team.name}`}
                                onClick={() => void handleDeleteTeam(team)}
                                className="cursor-pointer rounded p-1.5 text-slate-400 hover:bg-red-950/60 hover:text-red-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tab 3: Add Custom Player directly into Auction Pool */}
            {customTab === 'players' && (
              <form
                onSubmit={handleAddCustomPlayer}
                className="mt-5 grid gap-3 rounded-lg border border-white/10 bg-[#060913] p-4 sm:grid-cols-12 sm:items-end"
              >
                <div className="sm:col-span-5">
                  <label htmlFor="cp-name" className="block text-xs text-slate-400">
                    Player Full Name
                  </label>
                  <input
                    id="cp-name"
                    type="text"
                    maxLength={80}
                    value={newPlayerName}
                    onChange={(e) => setNewPlayerName(e.target.value)}
                    placeholder="Add marquee or walk-in player"
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="cp-role" className="block text-xs text-slate-400">
                    Playing Role
                  </label>
                  <select
                    id="cp-role"
                    value={newPlayerRole}
                    onChange={(e) => setNewPlayerRole(e.target.value as PlayingRole)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-sm text-white"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="cp-base" className="block text-xs text-slate-400">
                    Custom Base Bid
                  </label>
                  <input
                    id="cp-base"
                    type="number"
                    min={1}
                    value={newPlayerBaseBid}
                    onChange={(e) => setNewPlayerBaseBid(e.target.value)}
                    placeholder={`${state?.baseBid ?? 500}`}
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-white/15 bg-[#090F1E] px-3 py-2 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 py-2.5 text-xs font-bold text-[#060913] hover:bg-[#FACC15]"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Add to Pool
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Spotlight Stage */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8 rounded-xl border border-[#D4AF37]/30 bg-gradient-to-br from-[#0B1224] via-[#090F1E] to-[#171207] p-6 sm:p-8">
            {currentLot ? (
              <div className="grid gap-6 sm:grid-cols-12 sm:items-center">
                <div className="sm:col-span-5">
                  <div className="aspect-square overflow-hidden rounded-xl border border-white/15 bg-[#060913]">
                    {currentLot.photoUrl ? (
                      <img
                        src={currentLot.photoUrl}
                        alt={currentLot.fullName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[#0E172A] font-display text-5xl font-bold text-[#D4AF37]">
                        {currentLot.fullName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-7 flex flex-col justify-between">
                  <div>
                    <p className="font-mono-tabular text-xs font-semibold text-[#FACC15]">
                      ON THE BLOCK · {currentLot.registrationId}
                    </p>
                    <h2 className="font-display mt-1 text-4xl font-extrabold text-white">
                      {currentLot.fullName}
                    </h2>
                    <p className="mt-1 text-sm font-medium text-slate-300">
                      {currentLot.playingRole} · Base Bid {sym}
                      {currentLot.baseBid}
                    </p>
                  </div>

                  <div className="mt-5 rounded-xl border border-white/10 bg-[#060913]/90 p-5">
                    <div className="flex items-end justify-between gap-4">
                      <div>
                        <p className="text-xs text-slate-400">
                          {currentLot.leadingTeamName ? 'Current Highest Bid' : 'Opening Base Bid'}
                        </p>
                        <p className="font-mono-tabular mt-1 text-4xl font-extrabold text-[#FACC15]">
                          {sym}
                          {currentLot.currentBid}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-400">Leading Franchise</p>
                        <p className="mt-1 text-base font-bold text-white">
                          {currentLot.leadingTeamName || 'Awaiting opening bid'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {isAuctioneer && (
                    <div className="mt-5 space-y-3">
                      {/* Custom Bid Increment Buttons */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-slate-400">Bid Step:</span>
                        {bidIncrements.map((step) => (
                          <button
                            key={step}
                            type="button"
                            onClick={() => setIncrement(step)}
                            className={`cursor-pointer rounded-md border px-2.5 py-1 font-mono-tabular text-xs font-semibold transition-colors ${
                              increment === step
                                ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#FACC15]'
                                : 'border-white/15 bg-[#060913] text-slate-300 hover:text-white'
                            }`}
                          >
                            +{sym}
                            {step}
                          </button>
                        ))}
                      </div>

                      {/* Exact Custom Bid Jump */}
                      <form onSubmit={handleCustomExactBid} className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Team for custom bid"
                          value={customBidTeamId}
                          onChange={(e) => setCustomBidTeamId(e.target.value)}
                          className="rounded-md border border-white/15 bg-[#060913] px-2.5 py-1.5 text-xs text-white"
                        >
                          {(state?.teams || []).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.shortCode} · {t.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={customBidAmount}
                          onChange={(e) => setCustomBidAmount(e.target.value)}
                          placeholder={`Custom bid (${sym})`}
                          className="font-mono-tabular w-32 rounded-md border border-white/15 bg-[#060913] px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="cursor-pointer rounded-md border border-[#D4AF37]/60 bg-[#D4AF37]/15 px-3 py-1.5 text-xs font-semibold text-[#FACC15] hover:bg-[#D4AF37]/25"
                        >
                          Set Bid
                        </button>
                      </form>

                      <div className="flex flex-wrap gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={busy || !currentLot.leadingTeamId}
                          onClick={() => void handleSold()}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <Gavel className="h-4 w-4" />
                          SOLD!
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUnsold()}
                          className="cursor-pointer rounded-lg border border-red-500/40 bg-red-950/50 px-4 py-2.5 text-sm font-semibold text-red-200 hover:bg-red-900/60 disabled:opacity-45"
                        >
                          UNSOLD
                        </button>
                        <button
                          type="button"
                          disabled={busy || currentLot.bidHistory.length === 0}
                          onClick={() => void handleUndoBid()}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:border-white/35 disabled:opacity-40"
                        >
                          <Undo2 className="h-3.5 w-3.5" />
                          Undo Bid
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex min-h-[290px] flex-col items-center justify-center text-center">
                <Gavel className="h-12 w-12 text-[#D4AF37]" />
                <h2 className="font-display mt-4 text-3xl font-bold text-white">
                  Stage Ready for Next Player
                </h2>
                <p className="mt-2 max-w-md text-sm text-slate-300">
                  {state && state.totalApprovedCount === 0
                    ? 'Approve registered players in the Admin Console or add custom players via Customize Auction.'
                    : isAuctioneer
                    ? 'Select any player from the Waiting Pool below to start live bidding.'
                    : 'Waiting for the Auctioneer to place the next player on the block.'}
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-3">
                  {isAuctioneer ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCustomize(true);
                        setCustomTab('players');
                      }}
                      className="cursor-pointer rounded-lg bg-[#D4AF37] px-5 py-2.5 text-xs font-bold text-[#060913] hover:bg-[#FACC15]"
                    >
                      Add Custom Player
                    </button>
                  ) : (
                    state &&
                    state.totalApprovedCount === 0 && (
                      <button
                        type="button"
                        onClick={onOpenAdmin}
                        className="cursor-pointer rounded-lg bg-[#D4AF37] px-5 py-2.5 text-xs font-bold text-[#060913] hover:bg-[#FACC15]"
                      >
                        Open Admin Console
                      </button>
                    )
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Live Feed */}
          <div className="lg:col-span-4 flex flex-col rounded-xl border border-white/10 bg-[#090F1E] p-5">
            <div className="grid grid-cols-3 gap-2 border-b border-white/10 pb-4 text-center">
              <div>
                <p className="font-mono-tabular text-xl font-bold text-white">
                  {state?.waitingPool.length ?? 0}
                </p>
                <p className="text-[11px] text-slate-400">Waiting</p>
              </div>
              <div>
                <p className="font-mono-tabular text-xl font-bold text-emerald-400">
                  {state?.sold.length ?? 0}
                </p>
                <p className="text-[11px] text-slate-400">Sold</p>
              </div>
              <div>
                <p className="font-mono-tabular text-xl font-bold text-amber-300">
                  {state?.unsoldPool.length ?? 0}
                </p>
                <p className="text-[11px] text-slate-400">Unsold</p>
              </div>
            </div>

            <p className="mt-4 text-xs font-semibold text-slate-300">
              {currentLot ? 'Live Bid History' : 'Recent Sales'}
            </p>
            <div className="mt-3 max-h-60 flex-1 space-y-2 overflow-y-auto">
              {currentLot ? (
                currentLot.bidHistory.length === 0 ? (
                  <p className="text-xs text-slate-500">No bids placed yet for this lot.</p>
                ) : (
                  currentLot.bidHistory.map((b, i) => (
                    <div
                      key={`${b.timestamp}-${i}`}
                      className="flex items-center justify-between rounded-lg border border-white/10 bg-[#060913] px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-white">{b.teamName}</span>
                      <span className="font-mono-tabular font-bold text-[#FACC15]">
                        {sym}
                        {b.amount}
                      </span>
                    </div>
                  ))
                )
              ) : state && state.sold.length > 0 ? (
                state.sold.slice(0, 8).map((s) => (
                  <div
                    key={s.registrationId}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-[#060913] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-white">{s.fullName}</p>
                      <p className="text-slate-400">{s.teamName}</p>
                    </div>
                    <span className="font-mono-tabular font-bold text-emerald-400">
                      {sym}
                      {s.soldPrice}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-500">Sales will appear live as players are sold.</p>
              )}
            </div>
          </div>
        </div>

        {/* Custom Franchise Bidding Paddles */}
        <div className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-xl font-bold text-white">
              {state?.teams.length ?? 0} Franchise Purses{' '}
              {isAuctioneer && currentLot ? '· Tap a Team to Bid' : ''}
            </h3>
            <p className="font-mono-tabular text-xs text-slate-400">
              Default Purse: {sym}
              {state?.startingPurse ?? 10000} · Max Squad: {state?.maxSquadSize ?? 15}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(state?.teams || []).map((team) => {
              const isLeading = currentLot?.leadingTeamId === team.id;
              const isFull = team.players.length >= (state?.maxSquadSize ?? 15);
              const nextNeeded = currentLot
                ? currentLot.leadingTeamId
                  ? currentLot.currentBid + increment
                  : currentLot.baseBid
                : 0;
              const canBid = Boolean(
                isAuctioneer && currentLot && !isFull && team.remainingPurse >= nextNeeded
              );

              return (
                <button
                  key={team.id}
                  type="button"
                  disabled={!canBid || busy}
                  onClick={() => void handleBid(team.id)}
                  className={`flex flex-col rounded-xl border p-4 text-left transition-colors ${
                    isLeading
                      ? 'border-[#D4AF37] bg-[#D4AF37]/15'
                      : canBid
                      ? 'cursor-pointer border-white/15 bg-[#090F1E] hover:border-[#D4AF37]/70 hover:bg-[#0D162B]'
                      : 'border-white/10 bg-[#090F1E]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: team.accentColor || '#D4AF37' }}
                      />
                      <span className="font-mono-tabular text-xs font-bold text-[#FACC15]">
                        {team.shortCode}
                      </span>
                    </div>
                    <span className="font-mono-tabular text-xs text-slate-400">
                      {team.players.length}/{state?.maxSquadSize ?? 15}
                    </span>
                  </div>
                  <p className="mt-1.5 truncate font-semibold text-white">{team.name}</p>
                  <p className="font-mono-tabular mt-1 text-sm font-bold text-emerald-400">
                    {sym}
                    {team.remainingPurse} left
                  </p>
                  {canBid && (
                    <p className="mt-2 text-[11px] font-semibold text-[#FACC15]">
                      Bid {sym}
                      {nextNeeded}
                    </p>
                  )}
                  {isFull && (
                    <p className="mt-2 text-[11px] font-medium text-amber-300">Squad Full</p>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Pool / Sold / Unsold / Squads Tabs */}
        <div className="mt-8">
          <div className="inline-flex flex-wrap rounded-lg border border-white/10 bg-[#090F1E] p-1">
            {(
              [
                ['pool', `Waiting Pool (${state?.waitingPool.length ?? 0})`],
                ['sold', `Sold (${state?.sold.length ?? 0})`],
                ['unsold', `Unsold (${state?.unsoldPool.length ?? 0})`],
                ['squads', `Team Squads (${state?.teams.length ?? 0})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`cursor-pointer whitespace-nowrap rounded-md px-4 py-2 text-xs font-semibold transition-colors ${
                  activeTab === key
                    ? 'bg-[#D4AF37] text-[#060913]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="mt-4">
            {activeTab === 'pool' && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(state?.waitingPool || []).length === 0 ? (
                  <p className="col-span-full rounded-xl border border-white/10 bg-[#090F1E] p-6 text-center text-sm text-slate-400">
                    No players waiting in the pool. Approve registrations in Admin or add a custom player.
                  </p>
                ) : (
                  state!.waitingPool.map((p) => (
                    <div
                      key={p.registrationId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#090F1E] p-4"
                    >
                      <div className="min-w-0">
                        <p className="font-mono-tabular text-xs text-[#FACC15]">
                          {p.registrationId}
                          {p.isCustom ? ' · Custom' : ''}
                        </p>
                        <p className="truncate font-semibold text-white">{p.fullName}</p>
                        <p className="text-xs text-slate-400">
                          {p.playingRole}
                          {p.baseBid ? ` · Base ${sym}${p.baseBid}` : ''}
                        </p>
                      </div>
                      {isAuctioneer && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {p.isCustom && (
                            <button
                              type="button"
                              aria-label={`Remove ${p.fullName}`}
                              disabled={busy}
                              onClick={() => void handleDeleteCustomPlayer(p.registrationId)}
                              className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-red-950/60 hover:text-red-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleCallPlayer(p.registrationId, p.baseBid)}
                            className="cursor-pointer whitespace-nowrap rounded-lg bg-[#D4AF37] px-3 py-1.5 text-xs font-bold text-[#060913] hover:bg-[#FACC15] disabled:opacity-50"
                          >
                            Call Up
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'sold' && (
              <div className="overflow-hidden rounded-xl border border-white/10 bg-[#090F1E]">
                {(state?.sold || []).length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-400">No players sold yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-white/10 bg-[#060913] text-xs text-slate-400">
                          <th className="px-4 py-3">ID</th>
                          <th className="px-4 py-3">Player</th>
                          <th className="px-4 py-3">Role</th>
                          <th className="px-4 py-3">Franchise</th>
                          <th className="px-4 py-3 text-right">Sold Price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10">
                        {state!.sold.map((s) => (
                          <tr key={s.registrationId}>
                            <td className="font-mono-tabular px-4 py-3 text-[#FACC15]">
                              {s.registrationId}
                            </td>
                            <td className="px-4 py-3 font-medium text-white">{s.fullName}</td>
                            <td className="px-4 py-3 text-slate-300">{s.playingRole}</td>
                            <td className="px-4 py-3 text-white">{s.teamName}</td>
                            <td className="font-mono-tabular px-4 py-3 text-right font-bold text-emerald-400">
                              {sym}
                              {s.soldPrice}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'unsold' && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(state?.unsoldPool || []).length === 0 ? (
                  <p className="col-span-full rounded-xl border border-white/10 bg-[#090F1E] p-6 text-center text-sm text-slate-400">
                    No unsold players right now.
                  </p>
                ) : (
                  state!.unsoldPool.map((p) => (
                    <div
                      key={p.registrationId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#090F1E] p-4"
                    >
                      <div className="min-w-0">
                        <p className="font-mono-tabular text-xs text-amber-300">
                          {p.registrationId}
                        </p>
                        <p className="truncate font-semibold text-white">{p.fullName}</p>
                        <p className="text-xs text-slate-400">{p.playingRole}</p>
                      </div>
                      {isAuctioneer && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCallPlayer(p.registrationId, p.baseBid)}
                          className="cursor-pointer whitespace-nowrap shrink-0 rounded-lg border border-[#D4AF37]/50 px-3 py-1.5 text-xs font-semibold text-[#FACC15] hover:bg-[#D4AF37]/15"
                        >
                          Re-Auction
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'squads' && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {(state?.teams || []).map((team) => (
                  <div
                    key={team.id}
                    className="rounded-xl border border-white/10 bg-[#090F1E] p-4"
                  >
                    <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: team.accentColor || '#D4AF37' }}
                          />
                          <p className="truncate font-semibold text-white">{team.name}</p>
                        </div>
                        <p className="font-mono-tabular text-xs text-emerald-400">
                          Purse: {sym}
                          {team.remainingPurse}
                        </p>
                      </div>
                      <Users className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                    </div>
                    <ul className="mt-3 space-y-2 text-xs">
                      {team.players.length === 0 ? (
                        <li className="text-slate-500">No players drafted yet</li>
                      ) : (
                        team.players.map((p) => (
                          <li
                            key={p.registrationId}
                            className="flex items-center justify-between gap-2 text-slate-200"
                          >
                            <span className="truncate">
                              {p.fullName} · {p.playingRole}
                            </span>
                            <span className="font-mono-tabular text-[#FACC15]">
                              {sym}
                              {p.soldPrice}
                            </span>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
