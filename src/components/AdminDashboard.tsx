import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  History,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  createBackupSnapshot,
  deleteBackupSnapshot,
  downloadFullBackupJson,
  downloadRegistrationsCsv,
  fetchActivityLogs,
  fetchAdminAuthState,
  fetchAdminRegistrations,
  fetchBackups,
  flushNotesKeepalive,
  importFullBackupJson,
  loginAdmin,
  restoreBackupSnapshot,
  setupFirstAdmin,
  updateRegistrationAdmin,
} from '../lib/api.ts';
import { useLiveSync } from '../lib/liveSync.ts';
import type {
  ActivityLogRecord,
  AdminAuthState,
  AdminRegistrationRecord,
  BackupSnapshotMeta,
  DashboardStats,
  PaymentStatus,
  RegistrationStatus,
} from '../types/spl.ts';

const ADMIN_VIEW_KEY = 'spl_admin_view_state_v1';
const ADMIN_NOTES_DRAFTS_KEY = 'spl_admin_notes_drafts_v1';

interface SavedAdminView {
  activeTab: 'registrations' | 'logs' | 'backups';
  search: string;
  roleFilter: string;
  paymentFilter: string;
  regFilter: string;
}

function readAdminView(): Partial<SavedAdminView> {
  try {
    const raw = window.localStorage.getItem(ADMIN_VIEW_KEY);
    return raw ? (JSON.parse(raw) as Partial<SavedAdminView>) : {};
  } catch {
    return {};
  }
}

function readNotesDrafts(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(ADMIN_NOTES_DRAFTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeNotesDraft(id: string, value: string | null): void {
  try {
    const current = readNotesDrafts();
    if (value === null) {
      delete current[id];
    } else {
      current[id] = value;
    }
    window.localStorage.setItem(ADMIN_NOTES_DRAFTS_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota issues
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSnapshotReason(reason: BackupSnapshotMeta['reason']): string {
  switch (reason) {
    case 'manual':
      return 'Manual';
    case 'before-restore':
      return 'Before Restore';
    case 'before-reset':
      return 'Before Reset';
    case 'before-delete':
      return 'Before Delete';
    default:
      return 'Auto-Save';
  }
}

function StatusLabel({ value }: { value: PaymentStatus | RegistrationStatus }) {
  if (value === 'verified' || value === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 capitalize">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        {value}
      </span>
    );
  }
  if (value === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-400 capitalize">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        {value}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 capitalize">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      {value}
    </span>
  );
}

interface AdminDashboardProps {
  adminToken: string;
  adminEmail: string;
  initialTab?: 'registrations' | 'logs' | 'backups';
  onAuthSuccess: (token: string, email: string) => void;
  onSignOut: () => void;
}

export function AdminDashboard({
  adminToken,
  adminEmail,
  initialTab,
  onAuthSuccess,
  onSignOut,
}: AdminDashboardProps) {
  const [authState, setAuthState] = useState<AdminAuthState | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const token = adminToken;

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Admin Workspace State (resumes last view after leaving the website)
  const [activeTab, setActiveTab] = useState<'registrations' | 'logs' | 'backups'>(() => {
    if (initialTab) return initialTab;
    const saved = readAdminView().activeTab;
    return saved === 'logs' || saved === 'backups' ? saved : 'registrations';
  });
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [registrations, setRegistrations] = useState<AdminRegistrationRecord[]>([]);
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [snapshots, setSnapshots] = useState<BackupSnapshotMeta[]>([]);
  const [lastSavedAt, setLastSavedAt] = useState<string>('');
  const [backupLabel, setBackupLabel] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [actionError, setActionError] = useState('');

  // Search & Filters
  const [search, setSearch] = useState(() => readAdminView().search || '');
  const [roleFilter, setRoleFilter] = useState(() => readAdminView().roleFilter || 'all');
  const [paymentFilter, setPaymentFilter] = useState(() => readAdminView().paymentFilter || 'all');
  const [regFilter, setRegFilter] = useState(() => readAdminView().regFilter || 'all');

  // Detail Modal & Lightbox
  const [selected, setSelected] = useState<AdminRegistrationRecord | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaveState, setNotesSaveState] = useState<'idle' | 'saving' | 'saved' | 'restored'>('idle');
  const notesBaselineRef = useRef<string>('');
  const latestNotesRef = useRef<{ token: string; id: string; draft: string; baseline: string }>({
    token: '',
    id: '',
    draft: '',
    baseline: '',
  });
  const [savingId, setSavingId] = useState('');
  const [zoomImage, setZoomImage] = useState<{ url: string; title: string } | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Persist admin console tab & filters so leaving and coming back resumes cleanly
  useEffect(() => {
    try {
      const payload: SavedAdminView = {
        activeTab,
        search,
        roleFilter,
        paymentFilter,
        regFilter,
      };
      window.localStorage.setItem(ADMIN_VIEW_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [activeTab, search, roleFilter, paymentFilter, regFilter]);

  useEffect(() => {
    let active = true;
    fetchAdminAuthState()
      .then((state) => {
        if (!active) return;
        setAuthState(state);
        setLoginEmail(state.adminEmailHint);
      })
      .catch(() => {
        if (!active) return;
        setAuthError('Unable to reach authentication service.');
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadWorkspaceData = useCallback(async (silent = false) => {
    if (!token) return;
    if (!silent) {
      setDataLoading(true);
      setActionError('');
    }
    try {
      const [regResp, logResp, backupResp] = await Promise.all([
        fetchAdminRegistrations(token, {
          search,
          role: roleFilter,
          paymentStatus: paymentFilter,
          registrationStatus: regFilter,
        }),
        fetchActivityLogs(token),
        fetchBackups(token),
      ]);
      setStats(regResp.stats);
      setRegistrations(regResp.registrations);
      setLogs(logResp.logs);
      setSnapshots(backupResp.snapshots);
      setLastSavedAt(backupResp.lastSavedAt);

      // Sync open detail drawer if record is still present
      setSelected((prev) => {
        if (!prev) return null;
        const fresh = regResp.registrations.find((r) => r.id === prev.id);
        return fresh || null;
      });
    } catch (err) {
      if (!silent) {
        setActionError(err instanceof Error ? err.message : 'Failed to load admin records.');
      }
    } finally {
      if (!silent) setDataLoading(false);
    }
  }, [token, search, roleFilter, paymentFilter, regFilter]);

  useEffect(() => {
    if (token) {
      void loadWorkspaceData(false);
    }
  }, [token, loadWorkspaceData]);

  useLiveSync(
    ['registrations', 'all'],
    () => {
      void loadWorkspaceData(true);
    },
    Boolean(token)
  );

  // Keep latest notes ref updated for leave-page flush
  useEffect(() => {
    latestNotesRef.current = {
      token,
      id: selected?.id || '',
      draft: notesDraft,
      baseline: notesBaselineRef.current,
    };
  }, [token, selected, notesDraft]);

  // Flush unsaved note edits immediately when admin closes tab, hides app, or leaves page
  useEffect(() => {
    const flushNow = () => {
      const cur = latestNotesRef.current;
      if (cur.token && cur.id && cur.draft !== cur.baseline) {
        writeNotesDraft(cur.id, cur.draft);
        flushNotesKeepalive(cur.token, cur.id, cur.draft);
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

  // Auto-save admin notes while typing inside the review modal + store recovery draft
  useEffect(() => {
    if (!token || !selected) return;
    if (notesDraft === notesBaselineRef.current) {
      writeNotesDraft(selected.id, null);
      return;
    }

    writeNotesDraft(selected.id, notesDraft);
    setNotesSaveState('saving');
    const targetId = selected.id;
    const draftToSave = notesDraft;
    const timer = window.setTimeout(() => {
      updateRegistrationAdmin(token, targetId, { adminNotes: draftToSave })
        .then(() => {
          notesBaselineRef.current = draftToSave;
          writeNotesDraft(targetId, null);
          setNotesSaveState('saved');
          void loadWorkspaceData(true);
        })
        .catch(() => {
          setNotesSaveState('idle');
        });
    }, 650);

    return () => window.clearTimeout(timer);
  }, [loadWorkspaceData, notesDraft, selected, token]);

  const handleLoginOrSetup = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSubmitting(true);
    try {
      const result = authState?.needsSetup
        ? await setupFirstAdmin(loginEmail, loginPassword)
        : await loginAdmin(loginEmail, loginPassword);
      onAuthSuccess(result.token, result.email);
      setLoginPassword('');
      if (authState?.needsSetup) {
        setAuthState({ ...authState, needsSetup: false });
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleOpenDetail = (rec: AdminRegistrationRecord) => {
    setSelected(rec);
    const serverNotes = rec.adminNotes || '';
    const savedDraft = readNotesDrafts()[rec.id];
    notesBaselineRef.current = serverNotes;
    if (typeof savedDraft === 'string' && savedDraft !== serverNotes) {
      setNotesDraft(savedDraft);
      setNotesSaveState('restored');
    } else {
      setNotesDraft(serverNotes);
      setNotesSaveState('idle');
    }
  };

  const handleCloseDetail = () => {
    if (token && selected && notesDraft !== notesBaselineRef.current) {
      flushNotesKeepalive(token, selected.id, notesDraft);
      writeNotesDraft(selected.id, notesDraft);
    }
    setSelected(null);
  };

  const handleStatusUpdate = async (
    id: string,
    payload: {
      paymentStatus?: PaymentStatus;
      registrationStatus?: RegistrationStatus;
      adminNotes?: string;
    }
  ) => {
    if (!token) return;
    setSavingId(id);
    setActionError('');
    try {
      await updateRegistrationAdmin(token, id, payload);
      if (payload.adminNotes !== undefined) {
        notesBaselineRef.current = payload.adminNotes;
        writeNotesDraft(id, null);
        setNotesSaveState('saved');
      }
      await loadWorkspaceData(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingId('');
    }
  };

  const handleCsvDownload = async () => {
    if (!token) return;
    setExportingCsv(true);
    setActionError('');
    try {
      await downloadRegistrationsCsv(token);
      await loadWorkspaceData(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setExportingCsv(false);
    }
  };

  const handleCreateRestorePoint = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBackupBusy(true);
    setActionError('');
    setBackupNotice('');
    try {
      const res = await createBackupSnapshot(token, backupLabel.trim() || undefined);
      setSnapshots(res.snapshots);
      setBackupLabel('');
      setBackupNotice(`Restore point saved: "${res.snapshot.label}".`);
      void loadWorkspaceData(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to create restore point.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestorePoint = async (snap: BackupSnapshotMeta) => {
    if (!token) return;
    setBackupBusy(true);
    setActionError('');
    setBackupNotice('');
    try {
      const res = await restoreBackupSnapshot(token, snap.id);
      setSnapshots(res.snapshots);
      setConfirmRestoreId(null);
      setBackupNotice(`Restored "${snap.label}". A safety backup of the previous state was saved first.`);
      await loadWorkspaceData(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to restore snapshot.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDeleteRestorePoint = async (id: string) => {
    if (!token) return;
    setBackupBusy(true);
    setActionError('');
    try {
      const res = await deleteBackupSnapshot(token, id);
      setSnapshots(res.snapshots);
      if (confirmRestoreId === id) setConfirmRestoreId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete restore point.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDownloadBackupFile = async () => {
    if (!token) return;
    setBackupBusy(true);
    setActionError('');
    setBackupNotice('');
    try {
      await downloadFullBackupJson(token);
      setBackupNotice('Full backup file downloaded to your device.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to download backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !token) return;
    if (file.size > 5 * 1024 * 1024) {
      setActionError('Backup file must be 5 MB or smaller.');
      return;
    }
    setBackupBusy(true);
    setActionError('');
    setBackupNotice('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const res = await importFullBackupJson(token, parsed);
      setSnapshots(res.snapshots);
      setBackupNotice('Backup file restored! A safety copy of your previous data was saved first.');
      await loadWorkspaceData(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Invalid JSON backup file.'
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const handleSignOut = () => {
    if (token && selected && notesDraft !== notesBaselineRef.current) {
      flushNotesKeepalive(token, selected.id, notesDraft);
    }
    setRegistrations([]);
    setStats(null);
    setLogs([]);
    setSnapshots([]);
    setSelected(null);
    onSignOut();
  };

  // Unauthenticated Login / First-Run Setup Gate
  if (!token) {
    return (
      <section className="min-h-[calc(100vh-140px)] bg-[#060913] py-16 lg:py-24">
        <div className="mx-auto max-w-md px-4">
          <div className="rounded-xl border border-white/10 bg-[#090F1E] p-7 sm:p-8">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#D4AF37]/15 text-[#FACC15]">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-[#FACC15]">Official Access Only</p>
                <h1 className="font-display text-2xl font-bold text-white">
                  {authState?.needsSetup ? 'First-Run Admin Setup' : 'SPL Admin Sign In'}
                </h1>
              </div>
            </div>

            <p className="mt-3 text-sm text-slate-300">
              {authState?.needsSetup
                ? 'Claim your tournament administrator credentials to lock access and manage registrations.'
                : 'Sign in with your authorized SPL organizer credentials to verify ₹50 payments and approve auction players.'}
            </p>

            {authLoading ? (
              <p className="mt-6 text-sm text-slate-400">Checking authentication configuration...</p>
            ) : (
              <form onSubmit={handleLoginOrSetup} className="mt-6 space-y-4">
                {authError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-sm text-red-200"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <span>{authError}</span>
                  </div>
                )}

                <div>
                  <label htmlFor="admin-email" className="block text-xs font-medium text-slate-300">
                    Admin Email
                  </label>
                  <input
                    id="admin-email"
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="admin@splshrihati.in"
                    className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#060913] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="admin-pass" className="block text-xs font-medium text-slate-300">
                    {authState?.needsSetup ? 'Create Password (min 6 chars)' : 'Password / Passcode'}
                  </label>
                  <input
                    id="admin-pass"
                    type="password"
                    required
                    minLength={authState?.needsSetup ? 6 : 1}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder={authState?.needsSetup ? 'Choose a password (min 6 characters)' : 'Enter admin password'}
                    className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#060913] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full cursor-pointer rounded-lg bg-[#D4AF37] px-4 py-2.5 text-sm font-bold text-[#060913] transition-colors hover:bg-[#FACC15] disabled:opacity-60"
                >
                  {authSubmitting
                    ? 'Authenticating...'
                    : authState?.needsSetup
                    ? 'Create Admin Account & Enter'
                    : 'Sign In to Admin Portal'}
                </button>
              </form>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-[calc(100vh-140px)] bg-[#060913] py-8 lg:py-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Top Workspace Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-medium text-[#FACC15]">
              SPL Season 1 Management · {adminEmail}
            </p>
            <h1 className="font-display mt-1 text-3xl font-bold text-white">
              Tournament Admin Console
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadWorkspaceData()}
              disabled={dataLoading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#090F1E] px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-[#D4AF37] hover:text-white disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void handleCsvDownload()}
              disabled={exportingCsv}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-2 text-xs font-bold text-[#060913] transition-colors hover:bg-[#FACC15] disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {exportingCsv ? 'Exporting...' : 'Download CSV'}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#090F1E] px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-red-400/60 hover:text-red-300 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {actionError && (
          <div
            role="alert"
            className="mt-5 flex items-center gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{actionError}</span>
          </div>
        )}

        {/* KPI Metrics Strip */}
        {stats && (
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-lg border border-white/10 bg-[#090F1E] p-4">
              <p className="text-xs text-slate-400">Total Registrations</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-white">
                {stats.totalRegistrations}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#090F1E] p-4">
              <p className="text-xs text-slate-400">Pending Payment Review</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-amber-300">
                {stats.pendingPayments}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#090F1E] p-4">
              <p className="text-xs text-slate-400">Verified Payments</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-emerald-400">
                {stats.verifiedPayments}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#090F1E] p-4">
              <p className="text-xs text-slate-400">Approved for Auction</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-[#FACC15]">
                {stats.approvedPlayers}
              </p>
            </div>
            <div className="col-span-2 rounded-lg border border-white/10 bg-[#090F1E] p-4 sm:col-span-1">
              <p className="text-xs text-slate-400">Verified Fee Collection</p>
              <p className="font-mono-tabular mt-1 text-2xl font-bold text-white">
                ₹{stats.collectedRevenueInr}
              </p>
            </div>
          </div>
        )}

        {/* Role Distribution Strip */}
        {stats && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-white/10 bg-[#090F1E] px-5 py-3 text-xs text-slate-300">
            <span className="font-semibold text-white">Role Breakdown</span>
            <div className="flex flex-wrap items-center gap-6 font-mono-tabular">
              <span>Batsman: {stats.byRole.Batsman || 0}</span>
              <span>Bowler: {stats.byRole.Bowler || 0}</span>
              <span>All-Rounder: {stats.byRole['All-Rounder'] || 0}</span>
              <span>Wicket-Keeper: {stats.byRole['Wicket-Keeper'] || 0}</span>
            </div>
          </div>
        )}

        {/* Section Tabs */}
        <div className="mt-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div
            role="tablist"
            className="inline-flex rounded-lg border border-white/10 bg-[#090F1E] p-1 self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'registrations'}
              onClick={() => setActiveTab('registrations')}
              className={`cursor-pointer whitespace-nowrap rounded-md px-4 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'registrations'
                  ? 'bg-[#D4AF37] text-[#060913]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Player Registrations ({registrations.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'logs'}
              onClick={() => setActiveTab('logs')}
              className={`cursor-pointer whitespace-nowrap rounded-md px-4 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'logs'
                  ? 'bg-[#D4AF37] text-[#060913]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Activity Logs ({logs.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'backups'}
              onClick={() => setActiveTab('backups')}
              className={`cursor-pointer whitespace-nowrap rounded-md px-4 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'backups'
                  ? 'bg-[#D4AF37] text-[#060913]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Backups & Restore ({snapshots.length})
            </button>
          </div>
          {lastSavedAt && (
            <p className="font-mono-tabular text-xs text-slate-400">
              Auto-saved {new Date(lastSavedAt).toLocaleTimeString('en-IN')}
            </p>
          )}
        </div>

        {activeTab === 'registrations' ? (
          <>
            {/* Search & Filter Toolbar */}
            <div className="mt-5 grid gap-3 rounded-xl border border-white/10 bg-[#090F1E] p-4 sm:grid-cols-12">
              <div className="relative sm:col-span-5">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ID, player name, mobile, UTR, address..."
                  className="w-full rounded-lg border border-white/15 bg-[#060913] py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <select
                  aria-label="Filter by role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#060913] px-3 py-2 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                >
                  <option value="all">All Roles</option>
                  <option value="Batsman">Batsman</option>
                  <option value="Bowler">Bowler</option>
                  <option value="All-Rounder">All-Rounder</option>
                  <option value="Wicket-Keeper">Wicket-Keeper</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <select
                  aria-label="Filter by payment status"
                  value={paymentFilter}
                  onChange={(e) => setPaymentFilter(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#060913] px-3 py-2 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                >
                  <option value="all">All Payments</option>
                  <option value="pending">Payment Pending</option>
                  <option value="verified">Payment Verified</option>
                  <option value="rejected">Payment Rejected</option>
                </select>
              </div>

              <div className="sm:col-span-3">
                <select
                  aria-label="Filter by registration status"
                  value={regFilter}
                  onChange={(e) => setRegFilter(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#060913] px-3 py-2 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                >
                  <option value="all">All Approval Statuses</option>
                  <option value="pending">Approval Pending</option>
                  <option value="approved">Approved Players</option>
                  <option value="rejected">Rejected Players</option>
                </select>
              </div>
            </div>

            {/* Registrations Table */}
            <div className="mt-5 overflow-hidden rounded-xl border border-white/10 bg-[#090F1E]">
              {dataLoading && registrations.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  Loading player registrations...
                </div>
              ) : registrations.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-base font-semibold text-white">No registrations found</p>
                  <p className="mt-1 text-sm text-slate-400">
                    New player applications submitted from the registration portal will appear here.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-white/10 bg-[#060913] text-xs font-medium text-slate-400">
                        <th className="px-4 py-3">Reg ID</th>
                        <th className="px-4 py-3">Player</th>
                        <th className="px-4 py-3">Mobile</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Payment (₹50)</th>
                        <th className="px-4 py-3">Approval</th>
                        <th className="px-4 py-3">Submitted</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {registrations.map((rec) => (
                        <tr key={rec.id} className="transition-colors hover:bg-white/[0.03]">
                          <td className="font-mono-tabular whitespace-nowrap px-4 py-3.5 font-semibold text-[#FACC15]">
                            {rec.registrationId}
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="font-medium text-white">{rec.fullName}</p>
                            {rec.paymentReference && (
                              <p className="font-mono-tabular text-xs text-slate-400">
                                UTR: {rec.paymentReference}
                              </p>
                            )}
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-4 py-3.5 text-slate-300">
                            {rec.mobileNumber}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-slate-200">
                            {rec.playingRole}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <StatusLabel value={rec.paymentStatus} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <StatusLabel value={rec.registrationStatus} />
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-4 py-3.5 text-xs text-slate-400">
                            {new Date(rec.createdAt).toLocaleDateString('en-IN')}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleOpenDetail(rec)}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-white/15 bg-[#060913] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:border-[#D4AF37] hover:text-[#FACC15]"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Review
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        ) : activeTab === 'logs' ? (
          /* Activity Logs View */
          <div className="mt-5 overflow-hidden rounded-xl border border-white/10 bg-[#090F1E]">
            {logs.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-400">
                No audit activity recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 bg-[#060913] text-xs font-medium text-slate-400">
                      <th className="px-4 py-3">Timestamp</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Registration ID</th>
                      <th className="px-4 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {logs.map((log) => (
                      <tr key={log.id} className="hover:bg-white/[0.02]">
                        <td className="font-mono-tabular whitespace-nowrap px-4 py-3 text-xs text-slate-400">
                          {new Date(log.createdAt).toLocaleString('en-IN')}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-200">
                          {log.actorEmail}
                        </td>
                        <td className="font-mono-tabular whitespace-nowrap px-4 py-3 text-xs font-semibold text-[#FACC15]">
                          {log.action}
                        </td>
                        <td className="font-mono-tabular whitespace-nowrap px-4 py-3 text-xs text-white">
                          {log.targetRegistrationId || '—'}
                        </td>
                        <td className="px-4 py-3 font-mono-tabular text-xs text-slate-400">
                          {JSON.stringify(log.details)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          /* Backups & One-Click Restore View */
          <div className="mt-5 space-y-5">
            {backupNotice && (
              <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{backupNotice}</span>
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-12">
              {/* Create Manual Restore Point */}
              <form
                onSubmit={handleCreateRestorePoint}
                className="flex flex-col justify-between gap-4 rounded-xl border border-white/10 bg-[#090F1E] p-5 lg:col-span-7"
              >
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <History className="h-4 w-4 text-[#FACC15]" />
                    <span>Automatic Save & Manual Restore Points</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    All registrations, verification statuses, notes, custom franchise teams, auction
                    rules, and sold squads auto-save whenever you edit or leave the site. A safety
                    copy is also created automatically before any reset, team removal, or restore.
                  </p>
                </div>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    maxLength={80}
                    value={backupLabel}
                    onChange={(e) => setBackupLabel(e.target.value)}
                    placeholder="Optional label (e.g. Before Final Auction Round)"
                    className="flex-1 rounded-lg border border-white/15 bg-[#060913] px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={backupBusy}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#D4AF37] px-4 py-2 text-xs font-bold text-[#060913] hover:bg-[#FACC15] disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save Restore Point
                  </button>
                </div>
              </form>

              {/* Download / Upload Backup File */}
              <div className="flex flex-col justify-between gap-4 rounded-xl border border-white/10 bg-[#090F1E] p-5 lg:col-span-5">
                <div>
                  <h3 className="text-sm font-semibold text-white">Full Backup File (.json)</h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Keep an offline copy on your computer or phone and restore all tournament data
                    anytime, even after moving or resetting the server.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => void handleDownloadBackupFile()}
                    className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/10 px-4 py-2 text-xs font-semibold text-[#FACC15] hover:bg-[#D4AF37]/20 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Backup
                  </button>
                  <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-white/20 bg-[#060913] px-4 py-2 text-xs font-semibold text-white hover:border-[#D4AF37] hover:text-[#FACC15]">
                    <Upload className="h-3.5 w-3.5" />
                    Restore From File
                    <input
                      type="file"
                      accept="application/json,.json"
                      disabled={backupBusy}
                      onChange={(e) => void handleImportBackupFile(e)}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* Snapshots Table */}
            <div className="overflow-hidden rounded-xl border border-white/10 bg-[#090F1E]">
              {snapshots.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-400">
                  No restore points saved yet. Click “Save Restore Point” or make any update to
                  create your first automatic save point.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-white/10 bg-[#060913] text-xs font-medium text-slate-400">
                        <th className="px-4 py-3">Restore Point</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Saved At</th>
                        <th className="px-4 py-3">Contents</th>
                        <th className="px-4 py-3">Size</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {snapshots.map((snap) => (
                        <tr key={snap.id} className="hover:bg-white/[0.02]">
                          <td className="px-4 py-3.5 font-medium text-white">{snap.label}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-xs text-[#FACC15]">
                            {formatSnapshotReason(snap.reason)}
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-4 py-3.5 text-xs text-slate-300">
                            {new Date(snap.createdAt).toLocaleString('en-IN')}
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-4 py-3.5 text-xs text-slate-400">
                            {snap.registrationCount} regs · {snap.teamCount} teams · {snap.soldCount} sold
                          </td>
                          <td className="font-mono-tabular whitespace-nowrap px-4 py-3.5 text-xs text-slate-400">
                            {formatBytes(snap.sizeBytes)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right">
                            {confirmRestoreId === snap.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={backupBusy}
                                  onClick={() => void handleRestorePoint(snap)}
                                  className="cursor-pointer rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                >
                                  Confirm Restore
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRestoreId(null)}
                                  className="cursor-pointer rounded-md border border-white/20 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={backupBusy}
                                  onClick={() => setConfirmRestoreId(snap.id)}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#D4AF37]/50 bg-[#D4AF37]/10 px-3 py-1.5 text-xs font-semibold text-[#FACC15] hover:bg-[#D4AF37]/20 disabled:opacity-50"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  Restore
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete restore point ${snap.label}`}
                                  disabled={backupBusy}
                                  onClick={() => void handleDeleteRestorePoint(snap.id)}
                                  className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-red-950/60 hover:text-red-300"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Registration Detail & Verification Modal */}
      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspector-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-white/15 bg-[#090F1E] p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <p className="font-mono-tabular text-xs font-semibold text-[#FACC15]">
                  {selected.registrationId}
                </p>
                <h2 id="inspector-title" className="font-display mt-1 text-2xl font-bold text-white">
                  {selected.fullName}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close review modal"
                onClick={handleCloseDetail}
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/15 text-slate-300 hover:border-white/40 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Player Info Grid */}
            <dl className="mt-5 grid gap-4 border-b border-white/10 pb-5 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-slate-400">Mobile Number</dt>
                <dd className="font-mono-tabular mt-1 text-sm font-semibold text-white">
                  {selected.mobileNumber}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Playing Role</dt>
                <dd className="mt-1 text-sm font-semibold text-white">{selected.playingRole}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">UTR / Payment Reference</dt>
                <dd className="font-mono-tabular mt-1 text-sm font-semibold text-white">
                  {selected.paymentReference || 'Not provided'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-400">Full Residential Address</dt>
                <dd className="mt-1 text-sm text-slate-200">{selected.fullAddress}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-400">Submitted On</dt>
                <dd className="font-mono-tabular mt-1 text-xs text-slate-300">
                  {new Date(selected.createdAt).toLocaleString('en-IN')}
                </dd>
              </div>
            </dl>

            {/* Private Signed Media Inspection */}
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <div className="rounded-lg border border-white/10 bg-[#060913] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">Player Photograph</span>
                  {selected.photoSignedUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setZoomImage({
                          url: selected.photoSignedUrl,
                          title: `${selected.fullName} — Player Photograph`,
                        })
                      }
                      className="cursor-pointer text-xs font-medium text-[#FACC15] hover:underline"
                    >
                      Enlarge
                    </button>
                  )}
                </div>
                {selected.photoSignedUrl ? (
                  <img
                    src={selected.photoSignedUrl}
                    alt={`${selected.fullName} portrait`}
                    referrerPolicy="no-referrer"
                    onClick={() =>
                      setZoomImage({
                        url: selected.photoSignedUrl,
                        title: `${selected.fullName} — Player Photograph`,
                      })
                    }
                    className="h-56 w-full cursor-zoom-in rounded-md object-cover"
                  />
                ) : (
                  <div className="flex h-56 items-center justify-center rounded-md bg-[#0E172A] text-xs text-slate-400">
                    Signed photo unavailable
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-white/10 bg-[#060913] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">
                    ₹50 Payment Proof Screenshot
                  </span>
                  {selected.paymentProofSignedUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setZoomImage({
                          url: selected.paymentProofSignedUrl,
                          title: `${selected.registrationId} — Payment Screenshot`,
                        })
                      }
                      className="cursor-pointer text-xs font-medium text-[#FACC15] hover:underline"
                    >
                      Enlarge
                    </button>
                  )}
                </div>
                {selected.paymentProofSignedUrl ? (
                  <img
                    src={selected.paymentProofSignedUrl}
                    alt={`${selected.registrationId} payment screenshot`}
                    referrerPolicy="no-referrer"
                    onClick={() =>
                      setZoomImage({
                        url: selected.paymentProofSignedUrl,
                        title: `${selected.registrationId} — Payment Screenshot`,
                      })
                    }
                    className="h-56 w-full cursor-zoom-in rounded-md object-contain bg-black"
                  />
                ) : (
                  <div className="flex h-56 items-center justify-center rounded-md bg-[#0E172A] text-xs text-slate-400">
                    Signed payment screenshot unavailable
                  </div>
                )}
              </div>
            </div>

            {/* Verification & Status Actions */}
            <div className="mt-6 grid gap-5 border-t border-white/10 pt-5 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold text-slate-300">
                  1. Payment Verification (<StatusLabel value={selected.paymentStatus} />)
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={savingId === selected.id}
                    onClick={() =>
                      void handleStatusUpdate(selected.id, {
                        paymentStatus: 'verified',
                        adminNotes: notesDraft,
                      })
                    }
                    className="cursor-pointer rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                  >
                    Verify Payment
                  </button>
                  <button
                    type="button"
                    disabled={savingId === selected.id}
                    onClick={() =>
                      void handleStatusUpdate(selected.id, {
                        paymentStatus: 'rejected',
                        adminNotes: notesDraft,
                      })
                    }
                    className="cursor-pointer rounded-md border border-red-500/40 bg-red-950/50 px-3.5 py-2 text-xs font-semibold text-red-200 transition-colors hover:bg-red-900/60 disabled:opacity-50"
                  >
                    Reject Payment
                  </button>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-300">
                  2. Auction Eligibility (<StatusLabel value={selected.registrationStatus} />)
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={savingId === selected.id}
                    onClick={() =>
                      void handleStatusUpdate(selected.id, {
                        registrationStatus: 'approved',
                        adminNotes: notesDraft,
                      })
                    }
                    className="cursor-pointer rounded-md bg-[#D4AF37] px-3.5 py-2 text-xs font-bold text-[#060913] transition-colors hover:bg-[#FACC15] disabled:opacity-50"
                  >
                    Approve Player
                  </button>
                  <button
                    type="button"
                    disabled={savingId === selected.id}
                    onClick={() =>
                      void handleStatusUpdate(selected.id, {
                        registrationStatus: 'rejected',
                        adminNotes: notesDraft,
                      })
                    }
                    className="cursor-pointer rounded-md border border-red-500/40 bg-red-950/50 px-3.5 py-2 text-xs font-semibold text-red-200 transition-colors hover:bg-red-900/60 disabled:opacity-50"
                  >
                    Reject Registration
                  </button>
                  <button
                    type="button"
                    disabled={savingId === selected.id}
                    onClick={() =>
                      void handleStatusUpdate(selected.id, {
                        paymentStatus: 'pending',
                        registrationStatus: 'pending',
                        adminNotes: notesDraft,
                      })
                    }
                    className="cursor-pointer rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50"
                  >
                    Reset Pending
                  </button>
                </div>
              </div>
            </div>

            {/* Admin Notes */}
            <div className="mt-6 border-t border-white/10 pt-5">
              <label htmlFor="admin-notes" className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <FileText className="h-3.5 w-3.5 text-[#FACC15]" />
                Admin Notes
              </label>
              <textarea
                id="admin-notes"
                rows={2}
                maxLength={500}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="Internal verification note (e.g., UTR matched, photo clear, jersey size...)"
                className="mt-2 w-full rounded-lg border border-white/15 bg-[#060913] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4AF37] focus:outline-none"
              />
              <div className="mt-3 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                  <Shield className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {notesSaveState === 'saving'
                    ? 'Auto-saving notes...'
                    : notesSaveState === 'restored'
                    ? 'Unsaved draft restored — syncing now...'
                    : notesSaveState === 'saved'
                    ? 'Saved & synced across all devices.'
                    : 'Notes auto-save & sync across all devices.'}
                </span>
                <button
                  type="button"
                  disabled={savingId === selected.id}
                  onClick={() =>
                    void handleStatusUpdate(selected.id, { adminNotes: notesDraft })
                  }
                  className="cursor-pointer rounded-lg border border-white/20 bg-[#060913] px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-[#D4AF37] hover:text-[#FACC15] disabled:opacity-50"
                >
                  {savingId === selected.id ? 'Saving...' : 'Save Notes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {zoomImage && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomImage(null)}
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/90 p-4"
        >
          <div className="mb-3 flex w-full max-w-4xl items-center justify-between text-sm text-white">
            <span>{zoomImage.title}</span>
            <button
              type="button"
              onClick={() => setZoomImage(null)}
              className="cursor-pointer rounded-md border border-white/20 px-3 py-1 text-xs hover:border-white"
            >
              Close
            </button>
          </div>
          <img
            src={zoomImage.url}
            alt={zoomImage.title}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-full rounded-lg border border-white/15 object-contain"
          />
        </div>
      )}
    </section>
  );
}
