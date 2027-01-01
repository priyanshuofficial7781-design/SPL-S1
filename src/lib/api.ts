import type {
  ActivityLogRecord,
  AdminAuthState,
  AdminRegistrationRecord,
  AuctionRoomState,
  BackupSnapshotMeta,
  CaptchaChallenge,
  DashboardStats,
  MaskedRegistrationStatus,
  PaymentStatus,
  PublicAppConfig,
  PublicRegistrationReceipt,
  RegistrationStatus,
} from '../types/spl.ts';

async function parseJsonOrThrow<T>(resp: Response): Promise<T> {
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const errMsg =
      typeof (data as { error?: string }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${resp.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function fetchPublicConfig(): Promise<PublicAppConfig> {
  const resp = await fetch('/api/config');
  return parseJsonOrThrow<PublicAppConfig>(resp);
}

export async function fetchCaptchaChallenge(): Promise<CaptchaChallenge> {
  const resp = await fetch('/api/captcha');
  return parseJsonOrThrow<CaptchaChallenge>(resp);
}

export async function submitRegistration(formData: FormData): Promise<PublicRegistrationReceipt> {
  const resp = await fetch('/api/register', {
    method: 'POST',
    body: formData,
  });
  return parseJsonOrThrow<PublicRegistrationReceipt>(resp);
}

export async function lookupRegistrationStatus(
  registrationId: string,
  mobileLast4: string
): Promise<MaskedRegistrationStatus> {
  const params = new URLSearchParams({
    registrationId: registrationId.trim().toUpperCase(),
    mobileLast4: mobileLast4.trim(),
  });
  const resp = await fetch(`/api/status?${params.toString()}`);
  return parseJsonOrThrow<MaskedRegistrationStatus>(resp);
}

export async function fetchAdminAuthState(): Promise<AdminAuthState> {
  const resp = await fetch('/api/admin/auth-state');
  return parseJsonOrThrow<AdminAuthState>(resp);
}

export async function setupFirstAdmin(
  email: string,
  password: string
): Promise<{ token: string; email: string }> {
  const resp = await fetch('/api/admin/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return parseJsonOrThrow<{ token: string; email: string }>(resp);
}

export async function loginAdmin(
  email: string,
  password: string
): Promise<{ token: string; email: string }> {
  const resp = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return parseJsonOrThrow<{ token: string; email: string }>(resp);
}

export async function fetchAdminRegistrations(
  token: string,
  filters: {
    search?: string;
    role?: string;
    paymentStatus?: string;
    registrationStatus?: string;
  }
): Promise<{ stats: DashboardStats; registrations: AdminRegistrationRecord[] }> {
  const params = new URLSearchParams();
  if (filters.search) params.set('search', filters.search);
  if (filters.role && filters.role !== 'all') params.set('role', filters.role);
  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    params.set('paymentStatus', filters.paymentStatus);
  }
  if (filters.registrationStatus && filters.registrationStatus !== 'all') {
    params.set('registrationStatus', filters.registrationStatus);
  }
  const resp = await fetch(`/api/admin/registrations?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<{ stats: DashboardStats; registrations: AdminRegistrationRecord[] }>(resp);
}

export async function updateRegistrationAdmin(
  token: string,
  id: string,
  payload: {
    paymentStatus?: PaymentStatus;
    registrationStatus?: RegistrationStatus;
    adminNotes?: string;
  }
): Promise<{ ok: boolean; registrationId: string }> {
  const resp = await fetch(`/api/admin/registrations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ ok: boolean; registrationId: string }>(resp);
}

export async function fetchActivityLogs(token: string): Promise<{ logs: ActivityLogRecord[] }> {
  const resp = await fetch('/api/admin/logs', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<{ logs: ActivityLogRecord[] }>(resp);
}

export async function downloadRegistrationsCsv(token: string): Promise<void> {
  const resp = await fetch('/api/admin/export-csv', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'CSV export failed' }));
    throw new Error((err as { error?: string }).error || 'CSV export failed');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'spl-season1-registrations.csv';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function fetchAuctionState(): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/state');
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function callAuctionPlayer(
  token: string,
  registrationId: string,
  baseBid?: number
): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/call-player', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ registrationId, baseBid }),
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function placeAuctionBid(
  token: string,
  teamId: string,
  increment?: number,
  amount?: number
): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/bid', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ teamId, increment, amount }),
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function undoAuctionBid(token: string): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/undo-bid', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function markAuctionSold(token: string): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/mark-sold', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function markAuctionUnsold(token: string): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/mark-unsold', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function updateAuctionSettings(
  token: string,
  settings: {
    auctionTitle?: string;
    currencySymbol?: string;
    startingPurse?: number;
    baseBid?: number;
    maxSquadSize?: number;
    bidIncrements?: number[];
  }
): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/settings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(settings),
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function createAuctionTeam(
  token: string,
  team: {
    name: string;
    shortCode?: string;
    identity?: string;
    accentColor?: string;
    customPurse?: number | null;
  }
): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/teams', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(team),
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function updateAuctionTeam(
  token: string,
  id: string,
  updates: {
    name?: string;
    shortCode?: string;
    identity?: string;
    accentColor?: string;
    customPurse?: number | null;
  }
): Promise<AuctionRoomState> {
  const resp = await fetch(`/api/auction/teams/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(updates),
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function deleteAuctionTeam(
  token: string,
  id: string
): Promise<AuctionRoomState> {
  const resp = await fetch(`/api/auction/teams/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function addCustomAuctionPlayer(
  token: string,
  player: {
    fullName: string;
    playingRole: string;
    baseBid?: number;
  }
): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/players', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(player),
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function deleteCustomAuctionPlayer(
  token: string,
  registrationId: string
): Promise<AuctionRoomState> {
  const resp = await fetch(`/api/auction/players/${encodeURIComponent(registrationId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function resetAuctionRoom(token: string): Promise<AuctionRoomState> {
  const resp = await fetch('/api/auction/reset', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<AuctionRoomState>(resp);
}

export async function downloadAuctionSquadsCsv(token: string): Promise<void> {
  const resp = await fetch('/api/auction/export-csv', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'CSV export failed' }));
    throw new Error((err as { error?: string }).error || 'CSV export failed');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'spl-season1-auction-squads.csv';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function fetchBackups(
  token: string
): Promise<{ snapshots: BackupSnapshotMeta[]; lastSavedAt: string }> {
  const resp = await fetch('/api/admin/backups', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<{ snapshots: BackupSnapshotMeta[]; lastSavedAt: string }>(resp);
}

export async function createBackupSnapshot(
  token: string,
  label?: string
): Promise<{ snapshot: BackupSnapshotMeta; snapshots: BackupSnapshotMeta[] }> {
  const resp = await fetch('/api/admin/backups', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ label }),
  });
  return parseJsonOrThrow<{ snapshot: BackupSnapshotMeta; snapshots: BackupSnapshotMeta[] }>(resp);
}

export async function downloadFullBackupJson(token: string): Promise<void> {
  const resp = await fetch('/api/admin/backups/export', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'Backup download failed' }));
    throw new Error((err as { error?: string }).error || 'Backup download failed');
  }
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `spl-season1-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function restoreBackupSnapshot(
  token: string,
  id: string
): Promise<{ ok: boolean; snapshots: BackupSnapshotMeta[] }> {
  const resp = await fetch(`/api/admin/backups/restore/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<{ ok: boolean; snapshots: BackupSnapshotMeta[] }>(resp);
}

export async function importFullBackupJson(
  token: string,
  payload: unknown
): Promise<{ ok: boolean; snapshots: BackupSnapshotMeta[] }> {
  const resp = await fetch('/api/admin/backups/import', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ ok: boolean; snapshots: BackupSnapshotMeta[] }>(resp);
}

export async function deleteBackupSnapshot(
  token: string,
  id: string
): Promise<{ ok: boolean; snapshots: BackupSnapshotMeta[] }> {
  const resp = await fetch(`/api/admin/backups/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<{ ok: boolean; snapshots: BackupSnapshotMeta[] }>(resp);
}

/**
 * Uses fetch keepalive so pending edits finish saving even when the admin
 * closes the tab, switches apps on mobile, or leaves the website immediately.
 */
export function flushNotesKeepalive(token: string, id: string, adminNotes: string): void {
  try {
    void fetch(`/api/admin/registrations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ adminNotes }),
      keepalive: true,
    });
  } catch {
    // Ignore unload network restriction; localStorage draft remains as fallback
  }
}

export function flushAuctionSettingsKeepalive(
  token: string,
  settings: {
    auctionTitle: string;
    currencySymbol: string;
    startingPurse: number;
    baseBid: number;
    maxSquadSize: number;
    bidIncrements: number[];
  }
): void {
  try {
    void fetch('/api/auction/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(settings),
      keepalive: true,
    });
  } catch {
    // Ignore unload network restriction; localStorage draft remains as fallback
  }
}
