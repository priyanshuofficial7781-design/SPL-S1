import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityLogRecord,
  AdminRegistrationRecord,
  AuctionBidEntry,
  AuctionPlayerSummary,
  AuctionRoomState,
  BackupSnapshotMeta,
  DashboardStats,
  PlayingRole,
  PaymentStatus,
  RegistrationStatus,
  SoldAuctionPlayer,
} from './src/types/spl.ts';

const PORT = 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, '.data');
const MEDIA_DIR = path.resolve(DATA_DIR, 'private-media');
const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
const DB_FILE = path.resolve(DATA_DIR, 'spl-db.json');
const MAX_BACKUPS = 25;
const AUTO_BACKUP_MIN_INTERVAL_MS = 30 * 1000;
let lastAutoBackupMs = 0;

function cleanEnv(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

const rawTurnstileSecret = cleanEnv(process.env.TURNSTILE_SECRET_KEY);
const rawTurnstileSite = cleanEnv(process.env.VITE_TURNSTILE_SITE_KEY);
const hasTurnstileKeys = rawTurnstileSecret.length >= 10 && rawTurnstileSite.length >= 10;

const rawAdminEmail = cleanEnv(process.env.SPL_ADMIN_EMAIL).toLowerCase();
const rawUpiId = cleanEnv(process.env.SPL_UPI_ID);
const rawUpiName = cleanEnv(process.env.SPL_UPI_NAME);

const SUPABASE_URL = cleanEnv(process.env.VITE_SUPABASE_URL);
const SUPABASE_SERVICE_ROLE_KEY = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
const SUPABASE_ANON_KEY = cleanEnv(process.env.VITE_SUPABASE_ANON_KEY);
const TURNSTILE_SECRET_KEY = hasTurnstileKeys ? rawTurnstileSecret : '';
const TURNSTILE_SITE_KEY = hasTurnstileKeys ? rawTurnstileSite : '';
const ENV_ADMIN_EMAIL = isValidEmail(rawAdminEmail) ? rawAdminEmail : 'admin@splshrihati.in';
const rawAdminPasscode = cleanEnv(process.env.SPL_ADMIN_PASSCODE);
const isPlaceholderPasscode = ['123', 'test', 'changeme', 'password', 'placeholder'].includes(
  rawAdminPasscode.toLowerCase()
);
const ENV_ADMIN_PASSCODE =
  rawAdminPasscode.length >= 6 && !isPlaceholderPasscode ? rawAdminPasscode : '';
const UPI_ID = rawUpiId.includes('@') ? rawUpiId : 'mandeepbaishyalive@okaxis';
const UPI_NAME = rawUpiName.length >= 3 && !/^\d+$/.test(rawUpiName) ? rawUpiName : 'Mandeep Baishya';

// Ephemeral fallback signing key when SPL_SESSION_SECRET is not set
const SESSION_SECRET =
  cleanEnv(process.env.SPL_SESSION_SECRET) || crypto.randomBytes(32).toString('hex');

const VALID_ROLES: PlayingRole[] = ['Batsman', 'Bowler', 'All-Rounder', 'Wicket-Keeper'];
const VALID_PAYMENT_STATUSES: PaymentStatus[] = ['pending', 'verified', 'rejected'];
const VALID_REGISTRATION_STATUSES: RegistrationStatus[] = ['pending', 'approved', 'rejected'];

let supabaseAdmin: SupabaseClient | null = null;
if (isValidHttpUrl(SUPABASE_URL) && SUPABASE_SERVICE_ROLE_KEY) {
  try {
    supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch (err) {
    console.warn('Supabase client disabled due to invalid configuration:', err);
    supabaseAdmin = null;
  }
} else if (SUPABASE_URL || SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('Supabase URL is missing or not a valid HTTP/HTTPS URL; using local file-backed store.');
}
const useSupabase = Boolean(supabaseAdmin);

// -----------------------------------------------------------------------------
// Local File-Backed Database (Atomic JSON Store for Preview / Local Mode)
// -----------------------------------------------------------------------------
interface StoredRegistration {
  id: string;
  registrationId: string;
  fullName: string;
  mobileNumber: string;
  playingRole: PlayingRole;
  fullAddress: string;
  photoPath: string;
  paymentProofPath: string;
  paymentReference: string;
  feeAmountInr: number;
  paymentStatus: PaymentStatus;
  registrationStatus: RegistrationStatus;
  adminNotes: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  ipHash: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredTeamMeta {
  id: string;
  shortCode: string;
  name: string;
  identity: string;
  accentColor: string;
  customPurse: number | null;
}

interface StoredCustomPlayer {
  registrationId: string;
  fullName: string;
  playingRole: PlayingRole;
  baseBid?: number;
}

interface StoredAuctionState {
  status: 'idle' | 'live' | 'completed';
  auctionTitle: string;
  currencySymbol: string;
  startingPurse: number;
  baseBid: number;
  maxSquadSize: number;
  bidIncrements: number[];
  teamsMeta: StoredTeamMeta[];
  customPlayers: StoredCustomPlayer[];
  customPlayerSeq: number;
  currentLot: {
    registrationId: string;
    baseBid: number;
    currentBid: number;
    leadingTeamId: string | null;
    bidHistory: AuctionBidEntry[];
  } | null;
  sold: Array<{
    registrationId: string;
    fullName: string;
    playingRole: PlayingRole;
    photoPath: string;
    teamId: string;
    teamName: string;
    soldPrice: number;
    soldAt: string;
  }>;
  unsoldIds: string[];
  updatedAt: string;
}

const DEFAULT_TEAMS_META: StoredTeamMeta[] = [
  { id: 'royals', shortCode: 'SR', name: 'Shrihati Royals', identity: 'Navy & Gold', accentColor: '#D4AF37', customPurse: null },
  { id: 'strikers', shortCode: 'SS', name: 'Shrihati Strikers', identity: 'Obsidian & Amber', accentColor: '#F59E0B', customPurse: null },
  { id: 'titans', shortCode: 'ST', name: 'Shrihati Titans', identity: 'Slate & Ivory', accentColor: '#94A3B8', customPurse: null },
  { id: 'challengers', shortCode: 'SC', name: 'Shrihati Challengers', identity: 'Midnight & Gold', accentColor: '#EAB308', customPurse: null },
  { id: 'warriors', shortCode: 'SW', name: 'Shrihati Warriors', identity: 'Charcoal & Brass', accentColor: '#F97316', customPurse: null },
  { id: 'knights', shortCode: 'SK', name: 'Shrihati Knights', identity: 'Indigo & Pearl', accentColor: '#818CF8', customPurse: null },
  { id: 'lions', shortCode: 'SL', name: 'Shrihati Lions', identity: 'Deep Blue & Ochre', accentColor: '#38BDF8', customPurse: null },
  { id: 'panthers', shortCode: 'SP', name: 'Shrihati Panthers', identity: 'Emerald & Black', accentColor: '#34D399', customPurse: null },
];

const DEFAULT_BID_INCREMENTS = [100, 250, 500, 1000];

function createDefaultAuctionState(): StoredAuctionState {
  return {
    status: 'idle',
    auctionTitle: 'SPL Season 1 Live Auction',
    currencySymbol: '₹',
    startingPurse: 10000,
    baseBid: 500,
    maxSquadSize: 15,
    bidIncrements: [...DEFAULT_BID_INCREMENTS],
    teamsMeta: DEFAULT_TEAMS_META.map((t) => ({ ...t })),
    customPlayers: [],
    customPlayerSeq: 0,
    currentLot: null,
    sold: [],
    unsoldIds: [],
    updatedAt: new Date().toISOString(),
  };
}

function hydrateAuctionDefaults(auction: Partial<StoredAuctionState> | undefined): StoredAuctionState {
  const base = createDefaultAuctionState();
  if (!auction) return base;
  return {
    ...base,
    ...auction,
    auctionTitle: (auction.auctionTitle || base.auctionTitle).trim() || base.auctionTitle,
    currencySymbol: (auction.currencySymbol || base.currencySymbol).trim().slice(0, 4) || '₹',
    maxSquadSize:
      Number.isFinite(Number(auction.maxSquadSize)) && Number(auction.maxSquadSize) >= 1
        ? Math.round(Number(auction.maxSquadSize))
        : base.maxSquadSize,
    bidIncrements:
      Array.isArray(auction.bidIncrements) && auction.bidIncrements.length > 0
        ? auction.bidIncrements
        : base.bidIncrements,
    teamsMeta:
      Array.isArray(auction.teamsMeta) && auction.teamsMeta.length > 0
        ? auction.teamsMeta.map((t) => ({
            id: t.id,
            shortCode: t.shortCode,
            name: t.name,
            identity: t.identity || 'Franchise',
            accentColor: /^#[0-9a-fA-F]{6}$/.test(t.accentColor || '') ? t.accentColor : '#D4AF37',
            customPurse:
              typeof t.customPurse === 'number' && Number.isFinite(t.customPurse) && t.customPurse > 0
                ? Math.round(t.customPurse)
                : null,
          }))
        : base.teamsMeta,
    customPlayers: Array.isArray(auction.customPlayers) ? auction.customPlayers : [],
    customPlayerSeq: typeof auction.customPlayerSeq === 'number' ? auction.customPlayerSeq : 0,
  };
}

interface LocalDbSchema {
  sequence: number;
  adminCredential: {
    email: string;
    passwordHash: string;
    salt: string;
    claimedAt: string;
  } | null;
  registrations: StoredRegistration[];
  activityLogs: ActivityLogRecord[];
  auctionState?: StoredAuctionState;
}

function ensureLocalStorageDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(MEDIA_DIR)) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
}

interface BackupFileEnvelope {
  version: 1;
  meta: BackupSnapshotMeta;
  data: {
    sequence: number;
    registrations: StoredRegistration[];
    activityLogs: ActivityLogRecord[];
    auctionState: StoredAuctionState;
  };
}

const SAFE_BACKUP_ID_RE = /^snap-\d+-[a-f0-9]{6,12}$/;

function resolveSafeBackupPath(id: string): string | null {
  if (!SAFE_BACKUP_ID_RE.test(id)) return null;
  const candidate = path.resolve(BACKUPS_DIR, `${path.basename(id)}.json`);
  if (!candidate.startsWith(BACKUPS_DIR + path.sep)) return null;
  return candidate;
}

function pruneOldBackups(): void {
  ensureLocalStorageDirs();
  const entries = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json') && SAFE_BACKUP_ID_RE.test(f.slice(0, -5)));
  const withStats = entries
    .map((file) => {
      const fullPath = path.resolve(BACKUPS_DIR, file);
      try {
        const st = fs.statSync(fullPath);
        return { file, fullPath, mtimeMs: st.mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((x): x is { file: string; fullPath: string; mtimeMs: number } => x !== null)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const extra of withStats.slice(MAX_BACKUPS)) {
    try {
      fs.unlinkSync(extra.fullPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}

function saveBackupSnapshot(
  db: LocalDbSchema,
  reason: BackupSnapshotMeta['reason'],
  createdBy: string,
  label?: string,
  force = false
): BackupSnapshotMeta | null {
  const now = Date.now();
  if (reason === 'auto' && !force && now - lastAutoBackupMs < AUTO_BACKUP_MIN_INTERVAL_MS) {
    return null;
  }
  if (reason === 'auto') {
    lastAutoBackupMs = now;
  }

  ensureLocalStorageDirs();
  const hydratedAuction = hydrateAuctionDefaults(db.auctionState);
  const id = `snap-${now}-${crypto.randomBytes(4).toString('hex')}`;
  const createdAt = new Date(now).toISOString();
  const defaultLabels: Record<BackupSnapshotMeta['reason'], string> = {
    auto: 'Automatic Save Point',
    manual: 'Manual Restore Point',
    'before-restore': 'Safety Backup (Before Restore)',
    'before-reset': 'Safety Backup (Before Auction Reset)',
    'before-delete': 'Safety Backup (Before Team Delete)',
  };

  const payload: BackupFileEnvelope = {
    version: 1,
    meta: {
      id,
      label: (label || defaultLabels[reason]).trim().slice(0, 80) || defaultLabels[reason],
      reason,
      createdBy: createdBy.slice(0, 120),
      createdAt,
      registrationCount: db.registrations.length,
      soldCount: hydratedAuction.sold.length,
      teamCount: hydratedAuction.teamsMeta.length,
      customPlayerCount: hydratedAuction.customPlayers.length,
      sizeBytes: 0,
    },
    data: {
      sequence: db.sequence,
      registrations: db.registrations,
      activityLogs: db.activityLogs.slice(0, 500),
      auctionState: hydratedAuction,
    },
  };

  const serialized = JSON.stringify(payload, null, 2);
  payload.meta.sizeBytes = Buffer.byteLength(serialized, 'utf8');
  const finalSerialized = JSON.stringify(payload, null, 2);
  const targetPath = path.resolve(BACKUPS_DIR, `${id}.json`);
  const tmpPath = path.resolve(BACKUPS_DIR, `${id}.${crypto.randomUUID()}.tmp`);
  fs.writeFileSync(tmpPath, finalSerialized, 'utf8');
  fs.renameSync(tmpPath, targetPath);
  pruneOldBackups();
  return payload.meta;
}

function listBackupSnapshots(): BackupSnapshotMeta[] {
  ensureLocalStorageDirs();
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json') && SAFE_BACKUP_ID_RE.test(f.slice(0, -5)));
  const metas: BackupSnapshotMeta[] = [];
  for (const file of files) {
    const fullPath = path.resolve(BACKUPS_DIR, file);
    if (!fullPath.startsWith(BACKUPS_DIR + path.sep)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Partial<BackupFileEnvelope>;
      if (parsed.meta && SAFE_BACKUP_ID_RE.test(parsed.meta.id)) {
        metas.push(parsed.meta);
      }
    } catch {
      // Skip corrupt snapshot file
    }
  }
  return metas.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function validateBackupDataPayload(raw: unknown): BackupFileEnvelope['data'] | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  // Accept either full envelope `{ data: {...} }` or direct `{ sequence, registrations, ... }`
  const source =
    candidate.data && typeof candidate.data === 'object'
      ? (candidate.data as Record<string, unknown>)
      : candidate;

  if (!Array.isArray(source.registrations) || !Array.isArray(source.activityLogs)) {
    return null;
  }
  if (source.registrations.length > 5000 || source.activityLogs.length > 2000) {
    return null;
  }
  const seq = Number(source.sequence);
  if (!Number.isFinite(seq) || seq < 0 || seq > 1000000) {
    return null;
  }
  // Ensure every registration object has minimum required string identifiers
  for (const reg of source.registrations) {
    if (!reg || typeof reg !== 'object') return null;
    const r = reg as Record<string, unknown>;
    if (typeof r.id !== 'string' || typeof r.registrationId !== 'string' || typeof r.fullName !== 'string') {
      return null;
    }
  }
  const rawAuction =
    source.auctionState && typeof source.auctionState === 'object'
      ? (source.auctionState as Partial<StoredAuctionState>)
      : undefined;

  return {
    sequence: Math.round(seq),
    registrations: source.registrations as StoredRegistration[],
    activityLogs: source.activityLogs as ActivityLogRecord[],
    auctionState: hydrateAuctionDefaults(rawAuction),
  };
}

function readLocalDb(): LocalDbSchema {
  ensureLocalStorageDirs();
  if (!fs.existsSync(DB_FILE)) {
    const initial: LocalDbSchema = {
      sequence: 0,
      adminCredential: null,
      registrations: [],
      activityLogs: [],
      auctionState: createDefaultAuctionState(),
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as LocalDbSchema;
  if (!parsed.auctionState) {
    parsed.auctionState = createDefaultAuctionState();
  }
  return parsed;
}

function writeLocalDb(data: LocalDbSchema, opts?: { skipAutoBackup?: boolean }): void {
  ensureLocalStorageDirs();
  const tmpFile = path.resolve(DATA_DIR, `spl-db.${crypto.randomUUID()}.tmp`);
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
  if (!opts?.skipAutoBackup) {
    try {
      saveBackupSnapshot(data, 'auto', 'system');
    } catch (err) {
      console.warn('Auto-backup snapshot skipped:', err);
    }
  }
}

// -----------------------------------------------------------------------------
// Security Helpers: Hashing, HMAC Tokens, Magic Bytes, Rate Limiting
// -----------------------------------------------------------------------------
function hashIp(ip: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(ip).digest('hex').slice(0, 24);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function hashPasswordScrypt(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signPayload(payload: Record<string, unknown>, ttlSeconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySignedPayload<T extends Record<string, unknown>>(token: string): T | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & {
      exp?: number;
    };
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// Single-use CAPTCHA nonce store (bounded memory cleanup)
const usedCaptchaNonces = new Map<string, number>();
function markNonceUsed(nonce: string, expUnix: number): boolean {
  const now = Math.floor(Date.now() / 1000);
  if (usedCaptchaNonces.size > 2000) {
    for (const [k, v] of usedCaptchaNonces.entries()) {
      if (v < now) usedCaptchaNonces.delete(k);
    }
  }
  if (usedCaptchaNonces.has(nonce)) return false;
  usedCaptchaNonces.set(nonce, expUnix);
  return true;
}

// Sliding window rate limiter
const rateBuckets = new Map<string, number[]>();
function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = (rateBuckets.get(bucketKey) || []).filter((ts) => ts > cutoff);
  if (existing.length >= maxRequests) {
    rateBuckets.set(bucketKey, existing);
    return false;
  }
  existing.push(now);
  rateBuckets.set(bucketKey, existing);
  return true;
}

// Magic byte validation for JPEG, PNG, and WebP
function detectSafeImageFormat(buffer: Buffer): { ext: 'jpg' | 'png' | 'webp'; mime: string } | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function maskPlayerName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  const first = parts[0] || '';
  const maskedFirst =
    first.length <= 1 ? '*' : first[0] + '*'.repeat(Math.max(first.length - 1, 2));
  if (parts.length === 1) return maskedFirst;
  const second = parts[1] || '';
  const maskedSecond = second ? `${second[0]}***` : '';
  return `${maskedFirst} ${maskedSecond}`.trim();
}

function sanitizeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function computeStats(rows: Array<{ playingRole: PlayingRole; paymentStatus: PaymentStatus; registrationStatus: RegistrationStatus; feeAmountInr: number }>): DashboardStats {
  const byRole: Record<PlayingRole, number> = {
    Batsman: 0,
    Bowler: 0,
    'All-Rounder': 0,
    'Wicket-Keeper': 0,
  };
  let pendingPayments = 0;
  let verifiedPayments = 0;
  let rejectedPayments = 0;
  let approvedPlayers = 0;
  let pendingApprovals = 0;
  let rejectedRegistrations = 0;

  for (const row of rows) {
    byRole[row.playingRole] = (byRole[row.playingRole] || 0) + 1;
    if (row.paymentStatus === 'pending') pendingPayments += 1;
    if (row.paymentStatus === 'verified') verifiedPayments += 1;
    if (row.paymentStatus === 'rejected') rejectedPayments += 1;
    if (row.registrationStatus === 'approved') approvedPlayers += 1;
    if (row.registrationStatus === 'pending') pendingApprovals += 1;
    if (row.registrationStatus === 'rejected') rejectedRegistrations += 1;
  }

  return {
    totalRegistrations: rows.length,
    pendingPayments,
    verifiedPayments,
    rejectedPayments,
    approvedPlayers,
    pendingApprovals,
    rejectedRegistrations,
    collectedRevenueInr: verifiedPayments * 50,
    byRole,
  };
}

// -----------------------------------------------------------------------------
// Admin Auth Middleware
// -----------------------------------------------------------------------------
interface AuthenticatedRequest extends Request {
  adminUser?: {
    id: string;
    email: string;
  };
}

async function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7).trim();

  if (useSupabase && supabaseAdmin) {
    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
    if (userErr || !userData.user) {
      res.status(401).json({ error: 'Invalid or expired admin session' });
      return;
    }
    const { data: adminRow, error: adminErr } = await supabaseAdmin
      .from('admin_users')
      .select('id, email, is_active')
      .eq('auth_user_id', userData.user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (adminErr || !adminRow) {
      res.status(403).json({ error: 'Admin access denied' });
      return;
    }
    req.adminUser = { id: adminRow.id, email: adminRow.email };
    next();
    return;
  }

  const verified = verifySignedPayload<{ sub: string; email: string; role: string }>(token);
  if (!verified || verified.role !== 'spl_admin') {
    res.status(401).json({ error: 'Invalid or expired admin session' });
    return;
  }
  req.adminUser = { id: verified.sub, email: verified.email };
  next();
}

// -----------------------------------------------------------------------------
// Express App Setup
// -----------------------------------------------------------------------------
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB per file
    files: 2,
  },
});

// -----------------------------------------------------------------------------
// Real-Time Cross-Device Sync Hub (Server-Sent Events)
// -----------------------------------------------------------------------------
type SyncScope = 'auction' | 'registrations' | 'all';
const syncClients = new Set<Response>();
let syncVersion = Date.now();

function broadcastSync(scope: SyncScope): void {
  syncVersion += 1;
  const payload = JSON.stringify({
    scope,
    version: syncVersion,
    updatedAt: new Date().toISOString(),
  });
  const chunk = `event: sync\ndata: ${payload}\n\n`;
  for (const client of syncClients) {
    try {
      client.write(chunk);
    } catch {
      syncClients.delete(client);
    }
  }
}

setInterval(() => {
  for (const client of syncClients) {
    try {
      client.write(': ping\n\n');
    } catch {
      syncClients.delete(client);
    }
  }
}, 25000).unref();

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  syncClients.add(res);
  res.write(
    `event: connected\ndata: ${JSON.stringify({ version: syncVersion })}\n\n`
  );

  req.on('close', () => {
    syncClients.delete(res);
  });
});

// Public Config
app.get('/api/config', (_req, res) => {
  res.json({
    upiId: UPI_ID,
    upiName: UPI_NAME,
    feeAmountInr: 50,
    turnstileSiteKey: TURNSTILE_SITE_KEY || null,
    supabaseEnabled: useSupabase,
  });
});

// Signed CAPTCHA Challenge
app.get('/api/captcha', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`captcha:${ip}`, 30, 5 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many challenge requests. Please wait a minute.' });
    return;
  }
  const a = crypto.randomInt(2, 19);
  const b = crypto.randomInt(1, 12);
  const nonce = crypto.randomBytes(12).toString('hex');
  const challengeToken = signPayload({ ans: a + b, nonce }, 600);
  res.json({
    challengeToken,
    question: `Security Check: What is ${a} + ${b}?`,
  });
});

// Player Registration (Multipart Form + Private Storage + CAPTCHA + Rate Limit)
app.post(
  '/api/register',
  (req, res, next) => {
    upload.fields([
      { name: 'playerPhoto', maxCount: 1 },
      { name: 'paymentProof', maxCount: 1 },
    ])(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'File upload failed (max 5MB per image).' });
        return;
      }
      next();
    });
  },
  async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`register:${ip}`, 6, 15 * 60 * 1000)) {
      res.status(429).json({
        error: 'Rate limit exceeded. Maximum 6 registration attempts per 15 minutes.',
      });
      return;
    }

    try {
      const fullName = String(req.body.fullName || '').trim();
      const mobileNumber = String(req.body.mobileNumber || '').replace(/\s+/g, '');
      const playingRole = String(req.body.playingRole || '').trim() as PlayingRole;
      const fullAddress = String(req.body.fullAddress || '').trim();
      const paymentReference = String(req.body.paymentReference || '').trim().slice(0, 64);
      const captchaAnswer = String(req.body.captchaAnswer || '').trim();
      const captchaToken = String(req.body.captchaToken || '').trim();
      const turnstileToken = String(req.body.turnstileToken || '').trim();

      // 1. Validate CAPTCHA (Turnstile if configured, plus signed challenge)
      if (TURNSTILE_SECRET_KEY) {
        if (!turnstileToken) {
          res.status(400).json({ error: 'Please complete the Cloudflare Turnstile verification.' });
          return;
        }
        const verifyResp = await fetch(
          'https://challenges.cloudflare.com/turnstile/v0/siteverify',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              secret: TURNSTILE_SECRET_KEY,
              response: turnstileToken,
              remoteip: ip,
            }),
          }
        );
        const verifyJson = (await verifyResp.json()) as { success?: boolean };
        if (!verifyJson.success) {
          res.status(400).json({ error: 'Turnstile verification failed. Please try again.' });
          return;
        }
      }

      const verifiedCaptcha = verifySignedPayload<{ ans: number; nonce: string; exp: number }>(
        captchaToken
      );
      if (
        !verifiedCaptcha ||
        Number(captchaAnswer) !== verifiedCaptcha.ans ||
        !markNonceUsed(verifiedCaptcha.nonce, verifiedCaptcha.exp)
      ) {
        res.status(400).json({ error: 'Security answer is incorrect or expired. Please refresh.' });
        return;
      }

      // 2. Validate Fields
      if (fullName.length < 2 || fullName.length > 100) {
        res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
        return;
      }
      if (!/^[6-9][0-9]{9}$/.test(mobileNumber)) {
        res.status(400).json({
          error: 'Enter a valid 10-digit Indian mobile number starting with 6–9.',
        });
        return;
      }
      if (!VALID_ROLES.includes(playingRole)) {
        res.status(400).json({ error: 'Select a valid playing role.' });
        return;
      }
      if (fullAddress.length < 8 || fullAddress.length > 400) {
        res.status(400).json({ error: 'Full address must be between 8 and 400 characters.' });
        return;
      }

      // 3. Validate Uploaded Images via Magic Bytes
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const photoFile = files?.playerPhoto?.[0];
      const proofFile = files?.paymentProof?.[0];
      if (!photoFile || !proofFile) {
        res.status(400).json({
          error: 'Both Player Photograph and ₹50 Payment Screenshot are required.',
        });
        return;
      }

      const photoFormat = detectSafeImageFormat(photoFile.buffer);
      const proofFormat = detectSafeImageFormat(proofFile.buffer);
      if (!photoFormat) {
        res.status(400).json({
          error: 'Player photograph must be a valid JPG, PNG, or WebP image (max 5MB).',
        });
        return;
      }
      if (!proofFormat) {
        res.status(400).json({
          error: 'Payment screenshot must be a valid JPG, PNG, or WebP image (max 5MB).',
        });
        return;
      }

      const ipHashVal = hashIp(ip);
      const nowIso = new Date().toISOString();

      // 4. Persist to Supabase or Local Atomic Store
      if (useSupabase && supabaseAdmin) {
        const { data: existing } = await supabaseAdmin
          .from('registrations')
          .select('registration_id')
          .eq('mobile_number', mobileNumber)
          .neq('registration_status', 'rejected')
          .maybeSingle();

        if (existing) {
          res.status(409).json({
            error: `This mobile number is already registered (${existing.registration_id}). Check your registration status instead.`,
          });
          return;
        }

        const uniqueSuffix = crypto.randomUUID();
        const photoPath = `players/${uniqueSuffix}-photo.${photoFormat.ext}`;
        const proofPath = `payments/${uniqueSuffix}-proof.${proofFormat.ext}`;

        const [photoUpload, proofUpload] = await Promise.all([
          supabaseAdmin.storage
            .from('spl-private-media')
            .upload(photoPath, photoFile.buffer, { contentType: photoFormat.mime, upsert: false }),
          supabaseAdmin.storage
            .from('spl-private-media')
            .upload(proofPath, proofFile.buffer, { contentType: proofFormat.mime, upsert: false }),
        ]);

        if (photoUpload.error || proofUpload.error) {
          res.status(500).json({ error: 'Unable to upload verification images to private storage.' });
          return;
        }

        const { data: inserted, error: insertErr } = await supabaseAdmin
          .from('registrations')
          .insert({
            registration_id: '',
            full_name: fullName,
            mobile_number: mobileNumber,
            playing_role: playingRole,
            full_address: fullAddress,
            photo_path: photoPath,
            payment_proof_path: proofPath,
            payment_reference: paymentReference || null,
            fee_amount_inr: 50,
            payment_status: 'pending',
            registration_status: 'pending',
            ip_hash: ipHashVal,
          })
          .select('registration_id, full_name, playing_role, payment_status, registration_status, fee_amount_inr, created_at')
          .single();

        if (insertErr || !inserted) {
          res.status(500).json({ error: 'Database error while saving registration.' });
          return;
        }

        await supabaseAdmin.from('activity_logs').insert({
          actor_email: 'public-portal',
          action: 'PLAYER_REGISTERED',
          target_registration_id: inserted.registration_id,
          details: { playing_role: playingRole, fee_inr: 50 },
          ip_hash: ipHashVal,
        });

        broadcastSync('registrations');
        res.status(201).json({
          registrationId: inserted.registration_id,
          fullName: inserted.full_name,
          playingRole: inserted.playing_role,
          paymentStatus: inserted.payment_status,
          registrationStatus: inserted.registration_status,
          feeAmountInr: inserted.fee_amount_inr,
          createdAt: inserted.created_at,
        });
        return;
      }

      // Local Store Persistence
      const db = readLocalDb();
      const duplicate = db.registrations.find(
        (r) => r.mobileNumber === mobileNumber && r.registrationStatus !== 'rejected'
      );
      if (duplicate) {
        res.status(409).json({
          error: `This mobile number is already registered (${duplicate.registrationId}). Check your registration status instead.`,
        });
        return;
      }

      db.sequence += 1;
      const registrationId = `SPL-S1-${String(db.sequence).padStart(4, '0')}`;
      const recordId = crypto.randomUUID();
      const photoFileName = `${recordId}-photo.${photoFormat.ext}`;
      const proofFileName = `${recordId}-proof.${proofFormat.ext}`;

      ensureLocalStorageDirs();
      fs.writeFileSync(path.resolve(MEDIA_DIR, photoFileName), photoFile.buffer);
      fs.writeFileSync(path.resolve(MEDIA_DIR, proofFileName), proofFile.buffer);

      const newRecord: StoredRegistration = {
        id: recordId,
        registrationId,
        fullName,
        mobileNumber,
        playingRole,
        fullAddress,
        photoPath: photoFileName,
        paymentProofPath: proofFileName,
        paymentReference,
        feeAmountInr: 50,
        paymentStatus: 'pending',
        registrationStatus: 'pending',
        adminNotes: '',
        verifiedBy: null,
        verifiedAt: null,
        ipHash: ipHashVal,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      db.registrations.unshift(newRecord);
      db.activityLogs.unshift({
        id: crypto.randomUUID(),
        actorEmail: 'public-portal',
        action: 'PLAYER_REGISTERED',
        targetRegistrationId: registrationId,
        details: { playingRole, feeInr: 50 },
        createdAt: nowIso,
      });
      writeLocalDb(db);
      broadcastSync('registrations');

      res.status(201).json({
        registrationId: newRecord.registrationId,
        fullName: newRecord.fullName,
        playingRole: newRecord.playingRole,
        paymentStatus: newRecord.paymentStatus,
        registrationStatus: newRecord.registrationStatus,
        feeAmountInr: newRecord.feeAmountInr,
        createdAt: newRecord.createdAt,
      });
    } catch (err) {
      console.error('Registration error:', err);
      res.status(500).json({ error: 'Unexpected error while submitting registration.' });
    }
  }
);

// Public Masked Status Check (requires Registration ID + Last 4 digits of mobile)
app.get('/api/status', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`status:${ip}`, 25, 5 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many status lookup attempts. Please try again shortly.' });
    return;
  }

  const registrationId = String(req.query.registrationId || '').trim().toUpperCase();
  const mobileLast4 = String(req.query.mobileLast4 || '').trim();

  if (!/^SPL-S1-\d{4,}$/.test(registrationId)) {
    res.status(400).json({ error: 'Enter a valid Registration ID (e.g. SPL-S1-0001).' });
    return;
  }
  if (!/^\d{4}$/.test(mobileLast4)) {
    res.status(400).json({ error: 'Enter the last 4 digits of your registered mobile number.' });
    return;
  }

  try {
    if (useSupabase && supabaseAdmin) {
      const { data, error } = await supabaseAdmin.rpc('get_registration_status', {
        p_registration_id: registrationId,
        p_mobile_last4: mobileLast4,
      });
      if (error) {
        res.status(500).json({ error: 'Unable to fetch registration status.' });
        return;
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        res.status(404).json({ error: 'No matching registration found for those details.' });
        return;
      }
      res.json({
        registrationId: row.registration_id,
        playerNameMasked: row.player_name_masked,
        playingRole: row.playing_role,
        paymentStatus: row.payment_status,
        registrationStatus: row.registration_status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      });
      return;
    }

    const db = readLocalDb();
    const match = db.registrations.find(
      (r) =>
        r.registrationId.toUpperCase() === registrationId &&
        r.mobileNumber.slice(-4) === mobileLast4
    );

    if (!match) {
      res.status(404).json({ error: 'No matching registration found for those details.' });
      return;
    }

    res.json({
      registrationId: match.registrationId,
      playerNameMasked: maskPlayerName(match.fullName),
      playingRole: match.playingRole,
      paymentStatus: match.paymentStatus,
      registrationStatus: match.registrationStatus,
      createdAt: match.createdAt,
      updatedAt: match.updatedAt,
    });
  } catch (err) {
    console.error('Status lookup error:', err);
    res.status(500).json({ error: 'Unable to look up registration status.' });
  }
});

// -----------------------------------------------------------------------------
// Admin Auth Routes
// -----------------------------------------------------------------------------
app.get('/api/admin/auth-state', (_req, res) => {
  if (useSupabase) {
    res.json({
      mode: 'supabase',
      needsSetup: false,
      adminEmailHint: ENV_ADMIN_EMAIL,
    });
    return;
  }

  const db = readLocalDb();
  const hasEnvPasscode = ENV_ADMIN_PASSCODE.length > 0;
  const hasClaimedAdmin = Boolean(db.adminCredential);

  res.json({
    mode: 'passcode',
    needsSetup: !hasEnvPasscode && !hasClaimedAdmin,
    adminEmailHint: db.adminCredential?.email || ENV_ADMIN_EMAIL,
  });
});

// First-run Admin Setup (only active when Supabase and SPL_ADMIN_PASSCODE are unset and unclaimed)
app.post('/api/admin/setup', (req, res) => {
  if (useSupabase) {
    res.status(400).json({ error: 'Admin setup is managed through Supabase Auth.' });
    return;
  }
  if (ENV_ADMIN_PASSCODE.length > 0) {
    res.status(403).json({ error: 'Admin passcode is configured via server environment.' });
    return;
  }

  const db = readLocalDb();
  if (db.adminCredential) {
    res.status(409).json({ error: 'Admin account has already been claimed.' });
    return;
  }

  const email = String(req.body.email || ENV_ADMIN_EMAIL).trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Enter a valid admin email address.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Admin password must be at least 6 characters.' });
    return;
  }

  const { hash, salt } = hashPasswordScrypt(password);
  const nowIso = new Date().toISOString();
  db.adminCredential = {
    email,
    passwordHash: hash,
    salt,
    claimedAt: nowIso,
  };
  db.activityLogs.unshift({
    id: crypto.randomUUID(),
    actorEmail: email,
    action: 'ADMIN_CLAIMED',
    targetRegistrationId: null,
    details: { mode: 'first_run_setup' },
    createdAt: nowIso,
  });
  writeLocalDb(db);

  const token = signPayload({ sub: 'admin-1', email, role: 'spl_admin' }, 8 * 3600);
  res.status(201).json({ token, email });
});

// Admin Login
app.post('/api/admin/login', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`admin-login:${ip}`, 10, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes.' });
    return;
  }

  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  if (useSupabase && supabaseAdmin && SUPABASE_ANON_KEY) {
    const anonClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await anonClient.auth.signInWithPassword({ email, password });
    if (error || !data.session || !data.user) {
      res.status(401).json({ error: 'Invalid admin credentials.' });
      return;
    }

    const { data: adminRow } = await supabaseAdmin
      .from('admin_users')
      .select('id, email, is_active')
      .eq('auth_user_id', data.user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (!adminRow) {
      res.status(403).json({ error: 'Account is not authorized as an SPL Admin.' });
      return;
    }

    await supabaseAdmin
      .from('admin_users')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', adminRow.id);

    await supabaseAdmin.from('activity_logs').insert({
      actor_id: adminRow.id,
      actor_email: adminRow.email,
      action: 'ADMIN_LOGIN',
      details: { provider: 'supabase_auth' },
      ip_hash: hashIp(ip),
    });

    res.json({ token: data.session.access_token, email: adminRow.email });
    return;
  }

  // Local / Passcode Mode
  const db = readLocalDb();
  if (ENV_ADMIN_PASSCODE.length > 0) {
    if (email !== ENV_ADMIN_EMAIL || !timingSafeEqualStr(password, ENV_ADMIN_PASSCODE)) {
      res.status(401).json({ error: 'Invalid admin email or passcode.' });
      return;
    }
  } else {
    if (!db.adminCredential) {
      res.status(403).json({ error: 'Admin account not set up yet. Complete first-run setup.' });
      return;
    }
    const { hash } = hashPasswordScrypt(password, db.adminCredential.salt);
    if (
      email !== db.adminCredential.email ||
      !timingSafeEqualStr(hash, db.adminCredential.passwordHash)
    ) {
      res.status(401).json({ error: 'Invalid admin email or password.' });
      return;
    }
  }

  const nowIso = new Date().toISOString();
  db.activityLogs.unshift({
    id: crypto.randomUUID(),
    actorEmail: email,
    action: 'ADMIN_LOGIN',
    targetRegistrationId: null,
    details: { mode: 'server_session' },
    createdAt: nowIso,
  });
  writeLocalDb(db);

  const token = signPayload({ sub: 'admin-1', email, role: 'spl_admin' }, 8 * 3600);
  res.json({ token, email });
});

// -----------------------------------------------------------------------------
// Protected Admin Operations
// -----------------------------------------------------------------------------
app.get('/api/admin/registrations', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const search = String(req.query.search || '').trim().toLowerCase();
    const roleFilter = String(req.query.role || 'all').trim();
    const paymentFilter = String(req.query.paymentStatus || 'all').trim();
    const regFilter = String(req.query.registrationStatus || 'all').trim();

    if (useSupabase && supabaseAdmin) {
      const { data: rows, error } = await supabaseAdmin
        .from('registrations')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        res.status(500).json({ error: 'Failed to load registrations.' });
        return;
      }

      const mappedAll: Array<{
        raw: Record<string, unknown>;
        playingRole: PlayingRole;
        paymentStatus: PaymentStatus;
        registrationStatus: RegistrationStatus;
        feeAmountInr: number;
      }> = (rows || []).map((r) => ({
        raw: r,
        playingRole: r.playing_role as PlayingRole,
        paymentStatus: r.payment_status as PaymentStatus,
        registrationStatus: r.registration_status as RegistrationStatus,
        feeAmountInr: Number(r.fee_amount_inr || 50),
      }));

      const stats = computeStats(mappedAll);

      const filtered = mappedAll.filter(({ raw }) => {
        if (roleFilter !== 'all' && raw.playing_role !== roleFilter) return false;
        if (paymentFilter !== 'all' && raw.payment_status !== paymentFilter) return false;
        if (regFilter !== 'all' && raw.registration_status !== regFilter) return false;
        if (search) {
          const hay = `${raw.registration_id} ${raw.full_name} ${raw.mobile_number} ${raw.full_address} ${raw.payment_reference || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

      const hydrated: AdminRegistrationRecord[] = await Promise.all(
        filtered.map(async ({ raw }) => {
          const [photoSig, proofSig] = await Promise.all([
            supabaseAdmin!.storage
              .from('spl-private-media')
              .createSignedUrl(String(raw.photo_path), 300),
            supabaseAdmin!.storage
              .from('spl-private-media')
              .createSignedUrl(String(raw.payment_proof_path), 300),
          ]);
          return {
            id: String(raw.id),
            registrationId: String(raw.registration_id),
            fullName: String(raw.full_name),
            mobileNumber: String(raw.mobile_number),
            playingRole: raw.playing_role as PlayingRole,
            fullAddress: String(raw.full_address),
            paymentReference: String(raw.payment_reference || ''),
            feeAmountInr: Number(raw.fee_amount_inr || 50),
            paymentStatus: raw.payment_status as PaymentStatus,
            registrationStatus: raw.registration_status as RegistrationStatus,
            adminNotes: String(raw.admin_notes || ''),
            verifiedBy: raw.verified_by ? String(raw.verified_by) : null,
            verifiedAt: raw.verified_at ? String(raw.verified_at) : null,
            createdAt: String(raw.created_at),
            updatedAt: String(raw.updated_at),
            photoSignedUrl: photoSig.data?.signedUrl || '',
            paymentProofSignedUrl: proofSig.data?.signedUrl || '',
          };
        })
      );

      res.json({ stats, registrations: hydrated });
      return;
    }

    // Local Store
    const db = readLocalDb();
    const stats = computeStats(db.registrations);
    const filtered = db.registrations.filter((r) => {
      if (roleFilter !== 'all' && r.playingRole !== roleFilter) return false;
      if (paymentFilter !== 'all' && r.paymentStatus !== paymentFilter) return false;
      if (regFilter !== 'all' && r.registrationStatus !== regFilter) return false;
      if (search) {
        const hay = `${r.registrationId} ${r.fullName} ${r.mobileNumber} ${r.fullAddress} ${r.paymentReference}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const hydrated: AdminRegistrationRecord[] = filtered.map((r) => ({
      id: r.id,
      registrationId: r.registrationId,
      fullName: r.fullName,
      mobileNumber: r.mobileNumber,
      playingRole: r.playingRole,
      fullAddress: r.fullAddress,
      paymentReference: r.paymentReference,
      feeAmountInr: r.feeAmountInr,
      paymentStatus: r.paymentStatus,
      registrationStatus: r.registrationStatus,
      adminNotes: r.adminNotes,
      verifiedBy: r.verifiedBy,
      verifiedAt: r.verifiedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      photoSignedUrl: `/api/admin/media?token=${encodeURIComponent(
        signPayload({ file: r.photoPath, purpose: 'admin_media' }, 300)
      )}`,
      paymentProofSignedUrl: `/api/admin/media?token=${encodeURIComponent(
        signPayload({ file: r.paymentProofPath, purpose: 'admin_media' }, 300)
      )}`,
    }));

    res.json({ stats, registrations: hydrated });
  } catch (err) {
    console.error('Fetch registrations error:', err);
    res.status(500).json({ error: 'Unable to fetch registrations.' });
  }
});

// Serve Private Media via Short-Lived Signed URL (Strict Path Confinement)
app.get('/api/admin/media', (req, res) => {
  const token = String(req.query.token || '');
  const verified = verifySignedPayload<{ file: string; purpose: string }>(token);
  if (!verified || verified.purpose !== 'admin_media' || !verified.file) {
    res.status(403).json({ error: 'Invalid or expired media token.' });
    return;
  }

  const safeName = path.basename(verified.file);
  const resolvedPath = path.resolve(MEDIA_DIR, safeName);
  if (!resolvedPath.startsWith(MEDIA_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
    res.status(404).json({ error: 'Media file not found.' });
    return;
  }

  res.setHeader('Cache-Control', 'private, max-age=120');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(resolvedPath);
});

// Update Payment Status, Registration Status & Admin Notes
app.patch('/api/admin/registrations/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const paymentStatus = req.body.paymentStatus as PaymentStatus | undefined;
    const registrationStatus = req.body.registrationStatus as RegistrationStatus | undefined;
    const adminNotes =
      typeof req.body.adminNotes === 'string' ? req.body.adminNotes.trim().slice(0, 500) : undefined;

    if (paymentStatus && !VALID_PAYMENT_STATUSES.includes(paymentStatus)) {
      res.status(400).json({ error: 'Invalid payment status.' });
      return;
    }
    if (registrationStatus && !VALID_REGISTRATION_STATUSES.includes(registrationStatus)) {
      res.status(400).json({ error: 'Invalid registration status.' });
      return;
    }

    const adminEmail = req.adminUser?.email || 'admin';
    const nowIso = new Date().toISOString();

    if (useSupabase && supabaseAdmin) {
      const { data: current, error: fetchErr } = await supabaseAdmin
        .from('registrations')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (fetchErr || !current) {
        res.status(404).json({ error: 'Registration record not found.' });
        return;
      }

      const updates: Record<string, unknown> = {
        verified_by: req.adminUser?.id || null,
        verified_at: nowIso,
      };
      if (paymentStatus) updates.payment_status = paymentStatus;
      if (registrationStatus) updates.registration_status = registrationStatus;
      if (adminNotes !== undefined) updates.admin_notes = adminNotes;

      const { data: updated, error: updateErr } = await supabaseAdmin
        .from('registrations')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (updateErr || !updated) {
        res.status(500).json({ error: 'Failed to update registration.' });
        return;
      }

      const actions: string[] = [];
      if (paymentStatus && paymentStatus !== current.payment_status) {
        actions.push(paymentStatus === 'verified' ? 'PAYMENT_VERIFIED' : paymentStatus === 'rejected' ? 'PAYMENT_REJECTED' : 'PAYMENT_RESET');
      }
      if (registrationStatus && registrationStatus !== current.registration_status) {
        actions.push(registrationStatus === 'approved' ? 'REGISTRATION_APPROVED' : registrationStatus === 'rejected' ? 'REGISTRATION_REJECTED' : 'REGISTRATION_RESET');
      }
      if (actions.length === 0 && adminNotes !== undefined) {
        actions.push('ADMIN_NOTES_UPDATED');
      }

      await supabaseAdmin.from('activity_logs').insert({
        actor_id: req.adminUser?.id || null,
        actor_email: adminEmail,
        action: actions.join(' & ') || 'REGISTRATION_UPDATED',
        target_registration_id: updated.registration_id,
        details: {
          payment_status: updated.payment_status,
          registration_status: updated.registration_status,
          has_notes: Boolean(updated.admin_notes),
        },
      });

      broadcastSync(registrationStatus ? 'all' : 'registrations');
      res.json({ ok: true, registrationId: updated.registration_id });
      return;
    }

    // Local Store Update
    const db = readLocalDb();
    const index = db.registrations.findIndex((r) => r.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'Registration record not found.' });
      return;
    }

    const current = db.registrations[index];
    const actions: string[] = [];
    if (paymentStatus && paymentStatus !== current.paymentStatus) {
      actions.push(
        paymentStatus === 'verified'
          ? 'PAYMENT_VERIFIED'
          : paymentStatus === 'rejected'
          ? 'PAYMENT_REJECTED'
          : 'PAYMENT_RESET'
      );
      current.paymentStatus = paymentStatus;
    }
    if (registrationStatus && registrationStatus !== current.registrationStatus) {
      actions.push(
        registrationStatus === 'approved'
          ? 'REGISTRATION_APPROVED'
          : registrationStatus === 'rejected'
          ? 'REGISTRATION_REJECTED'
          : 'REGISTRATION_RESET'
      );
      current.registrationStatus = registrationStatus;
    }
    if (adminNotes !== undefined) {
      if (actions.length === 0 && adminNotes !== current.adminNotes) {
        actions.push('ADMIN_NOTES_UPDATED');
      }
      current.adminNotes = adminNotes;
    }

    current.verifiedBy = adminEmail;
    current.verifiedAt = nowIso;
    current.updatedAt = nowIso;
    db.registrations[index] = current;

    db.activityLogs.unshift({
      id: crypto.randomUUID(),
      actorEmail: adminEmail,
      action: actions.join(' & ') || 'REGISTRATION_UPDATED',
      targetRegistrationId: current.registrationId,
      details: {
        paymentStatus: current.paymentStatus,
        registrationStatus: current.registrationStatus,
        hasNotes: Boolean(current.adminNotes),
      },
      createdAt: nowIso,
    });

    writeLocalDb(db);
    broadcastSync(registrationStatus ? 'all' : 'registrations');
    res.json({ ok: true, registrationId: current.registrationId });
  } catch (err) {
    console.error('Update registration error:', err);
    res.status(500).json({ error: 'Unable to update registration record.' });
  }
});

// CSV Export (Protected + Formula Injection Sanitized)
app.get('/api/admin/export-csv', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const adminEmail = req.adminUser?.email || 'admin';
    const headers = [
      'Registration ID',
      'Full Name',
      'Mobile Number',
      'Playing Role',
      'Full Address',
      'Payment Reference',
      'Fee (INR)',
      'Payment Status',
      'Registration Status',
      'Admin Notes',
      'Verified By',
      'Registered At',
    ];

    let rows: string[][] = [];

    if (useSupabase && supabaseAdmin) {
      const { data, error } = await supabaseAdmin
        .from('registrations')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) {
        res.status(500).json({ error: 'Failed to export CSV.' });
        return;
      }
      rows = (data || []).map((r) => [
        r.registration_id,
        r.full_name,
        r.mobile_number,
        r.playing_role,
        r.full_address,
        r.payment_reference || '',
        String(r.fee_amount_inr || 50),
        r.payment_status,
        r.registration_status,
        r.admin_notes || '',
        r.verified_by || '',
        r.created_at,
      ]);

      await supabaseAdmin.from('activity_logs').insert({
        actor_id: req.adminUser?.id || null,
        actor_email: adminEmail,
        action: 'CSV_EXPORTED',
        details: { row_count: rows.length },
      });
    } else {
      const db = readLocalDb();
      rows = db.registrations.map((r) => [
        r.registrationId,
        r.fullName,
        r.mobileNumber,
        r.playingRole,
        r.fullAddress,
        r.paymentReference,
        String(r.feeAmountInr),
        r.paymentStatus,
        r.registrationStatus,
        r.adminNotes,
        r.verifiedBy || '',
        r.createdAt,
      ]);
      db.activityLogs.unshift({
        id: crypto.randomUUID(),
        actorEmail: adminEmail,
        action: 'CSV_EXPORTED',
        targetRegistrationId: null,
        details: { rowCount: rows.length },
        createdAt: new Date().toISOString(),
      });
      writeLocalDb(db);
    }

    const csvLines = [
      headers.map(sanitizeCsvCell).join(','),
      ...rows.map((row) => row.map(sanitizeCsvCell).join(',')),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="spl-season1-registrations.csv"'
    );
    res.send('\uFEFF' + csvLines.join('\r\n'));
  } catch (err) {
    console.error('CSV export error:', err);
    res.status(500).json({ error: 'Unable to generate CSV export.' });
  }
});

// Activity Logs
app.get('/api/admin/logs', requireAdmin, async (_req, res) => {
  try {
    if (useSupabase && supabaseAdmin) {
      const { data, error } = await supabaseAdmin
        .from('activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(150);

      if (error) {
        res.status(500).json({ error: 'Failed to load activity logs.' });
        return;
      }

      const logs: ActivityLogRecord[] = (data || []).map((row) => ({
        id: String(row.id),
        actorEmail: String(row.actor_email),
        action: String(row.action),
        targetRegistrationId: row.target_registration_id ? String(row.target_registration_id) : null,
        details: (row.details as Record<string, unknown>) || {},
        createdAt: String(row.created_at),
      }));
      res.json({ logs });
      return;
    }

    const db = readLocalDb();
    res.json({ logs: db.activityLogs.slice(0, 150) });
  } catch (err) {
    console.error('Activity logs error:', err);
    res.status(500).json({ error: 'Unable to fetch activity logs.' });
  }
});

// -----------------------------------------------------------------------------
// Admin Backup & Restore Points (Full Tournament Save & One-Click Restore)
// -----------------------------------------------------------------------------
app.get('/api/admin/backups', requireAdmin, (_req: AuthenticatedRequest, res) => {
  try {
    const db = readLocalDb();
    const snapshots = listBackupSnapshots();
    res.json({
      snapshots,
      lastSavedAt: db.auctionState?.updatedAt || db.activityLogs[0]?.createdAt || new Date().toISOString(),
    });
  } catch (err) {
    console.error('List backups error:', err);
    res.status(500).json({ error: 'Unable to list backup snapshots.' });
  }
});

app.post('/api/admin/backups', requireAdmin, (req: AuthenticatedRequest, res) => {
  try {
    const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 80) : '';
    const db = readLocalDb();
    const meta = saveBackupSnapshot(
      db,
      'manual',
      req.adminUser?.email || 'admin',
      label || undefined,
      true
    );
    if (!meta) {
      res.status(500).json({ error: 'Unable to create restore point.' });
      return;
    }
    db.activityLogs.unshift({
      id: crypto.randomUUID(),
      actorEmail: req.adminUser?.email || 'admin',
      action: 'BACKUP_CREATED',
      targetRegistrationId: null,
      details: { snapshotId: meta.id, label: meta.label },
      createdAt: new Date().toISOString(),
    });
    writeLocalDb(db, { skipAutoBackup: true });
    res.status(201).json({ snapshot: meta, snapshots: listBackupSnapshots() });
  } catch (err) {
    console.error('Create backup error:', err);
    res.status(500).json({ error: 'Unable to create restore point.' });
  }
});

app.get('/api/admin/backups/export', requireAdmin, (req: AuthenticatedRequest, res) => {
  try {
    const db = readLocalDb();
    const hydratedAuction = hydrateAuctionDefaults(db.auctionState);
    const exportPayload: BackupFileEnvelope = {
      version: 1,
      meta: {
        id: `snap-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        label: 'Downloaded Full Backup',
        reason: 'manual',
        createdBy: req.adminUser?.email || 'admin',
        createdAt: new Date().toISOString(),
        registrationCount: db.registrations.length,
        soldCount: hydratedAuction.sold.length,
        teamCount: hydratedAuction.teamsMeta.length,
        customPlayerCount: hydratedAuction.customPlayers.length,
        sizeBytes: 0,
      },
      data: {
        sequence: db.sequence,
        registrations: db.registrations,
        activityLogs: db.activityLogs,
        auctionState: hydratedAuction,
      },
    };
    const jsonText = JSON.stringify(exportPayload, null, 2);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="spl-season1-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(jsonText);
  } catch (err) {
    console.error('Backup export error:', err);
    res.status(500).json({ error: 'Unable to export backup file.' });
  }
});

app.post('/api/admin/backups/restore/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
  try {
    const snapshotId = String(req.params.id || '').trim();
    const safePath = resolveSafeBackupPath(snapshotId);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Restore point not found.' });
      return;
    }

    const parsed = JSON.parse(fs.readFileSync(safePath, 'utf8')) as unknown;
    const validated = validateBackupDataPayload(parsed);
    if (!validated) {
      res.status(400).json({ error: 'Backup snapshot file is invalid or corrupted.' });
      return;
    }

    const currentDb = readLocalDb();
    const adminEmail = req.adminUser?.email || 'admin';
    saveBackupSnapshot(
      currentDb,
      'before-restore',
      adminEmail,
      'Safety Backup (Before Restore)',
      true
    );

    const restoredDb: LocalDbSchema = {
      sequence: validated.sequence,
      // Always preserve active admin credentials so restoring never locks out or swaps admins
      adminCredential: currentDb.adminCredential,
      registrations: validated.registrations,
      activityLogs: [
        {
          id: crypto.randomUUID(),
          actorEmail: adminEmail,
          action: 'BACKUP_RESTORED',
          targetRegistrationId: null,
          details: { snapshotId },
          createdAt: new Date().toISOString(),
        },
        ...validated.activityLogs.slice(0, 499),
      ],
      auctionState: {
        ...validated.auctionState,
        updatedAt: new Date().toISOString(),
      },
    };
    writeLocalDb(restoredDb, { skipAutoBackup: true });
    broadcastSync('all');

    res.json({ ok: true, snapshots: listBackupSnapshots() });
  } catch (err) {
    console.error('Restore backup error:', err);
    res.status(500).json({ error: 'Unable to restore from this backup point.' });
  }
});

app.post(
  '/api/admin/backups/import',
  requireAdmin,
  express.json({ limit: '5mb' }),
  (req: AuthenticatedRequest, res) => {
    try {
      const validated = validateBackupDataPayload(req.body);
      if (!validated) {
        res.status(400).json({
          error: 'Invalid backup file. Please upload a valid SPL Season 1 JSON backup.',
        });
        return;
      }

      const currentDb = readLocalDb();
      const adminEmail = req.adminUser?.email || 'admin';
      saveBackupSnapshot(
        currentDb,
        'before-restore',
        adminEmail,
        'Safety Backup (Before File Import)',
        true
      );

      const restoredDb: LocalDbSchema = {
        sequence: validated.sequence,
        adminCredential: currentDb.adminCredential,
        registrations: validated.registrations,
        activityLogs: [
          {
            id: crypto.randomUUID(),
            actorEmail: adminEmail,
            action: 'BACKUP_IMPORTED',
            targetRegistrationId: null,
            details: {
              registrations: validated.registrations.length,
              teams: validated.auctionState.teamsMeta.length,
              sold: validated.auctionState.sold.length,
            },
            createdAt: new Date().toISOString(),
          },
          ...validated.activityLogs.slice(0, 499),
        ],
        auctionState: {
          ...validated.auctionState,
          updatedAt: new Date().toISOString(),
        },
      };
      writeLocalDb(restoredDb, { skipAutoBackup: true });
      broadcastSync('all');

      res.json({ ok: true, snapshots: listBackupSnapshots() });
    } catch (err) {
      console.error('Import backup error:', err);
      res.status(500).json({ error: 'Unable to import backup file.' });
    }
  }
);

app.delete('/api/admin/backups/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
  try {
    const snapshotId = String(req.params.id || '').trim();
    const safePath = resolveSafeBackupPath(snapshotId);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Restore point not found.' });
      return;
    }
    fs.unlinkSync(safePath);
    res.json({ ok: true, snapshots: listBackupSnapshots() });
  } catch (err) {
    console.error('Delete backup error:', err);
    res.status(500).json({ error: 'Unable to delete restore point.' });
  }
});

// -----------------------------------------------------------------------------
// Special Live Auction Room Endpoints
// -----------------------------------------------------------------------------
function makeAuctionPhotoUrl(photoPath: string): string {
  if (!photoPath) return '';
  return `/api/auction/photo?token=${encodeURIComponent(
    signPayload({ file: photoPath, purpose: 'auction_photo' }, 3600)
  )}`;
}

async function buildAuctionRoomState(): Promise<AuctionRoomState> {
  const db = readLocalDb();
  const auction = hydrateAuctionDefaults(db.auctionState);

  let registeredApproved: Array<{
    registrationId: string;
    fullName: string;
    playingRole: PlayingRole;
    photoPath: string;
    baseBid?: number;
    isCustom?: boolean;
  }> = [];

  if (useSupabase && supabaseAdmin) {
    const { data } = await supabaseAdmin
      .from('registrations')
      .select('registration_id, full_name, playing_role, photo_path')
      .eq('registration_status', 'approved')
      .order('created_at', { ascending: true });

    registeredApproved = (data || []).map((r) => ({
      registrationId: String(r.registration_id),
      fullName: String(r.full_name),
      playingRole: r.playing_role as PlayingRole,
      photoPath: String(r.photo_path || ''),
      isCustom: false,
    }));
  } else {
    registeredApproved = db.registrations
      .filter((r) => r.registrationStatus === 'approved')
      .map((r) => ({
        registrationId: r.registrationId,
        fullName: r.fullName,
        playingRole: r.playingRole,
        photoPath: r.photoPath,
        isCustom: false,
      }));
  }

  const customMapped = auction.customPlayers.map((cp) => ({
    registrationId: cp.registrationId,
    fullName: cp.fullName,
    playingRole: cp.playingRole,
    photoPath: '',
    baseBid: cp.baseBid,
    isCustom: true,
  }));

  const approvedRows = [...registeredApproved, ...customMapped];

  const soldIds = new Set(auction.sold.map((s) => s.registrationId));
  const unsoldSet = new Set(auction.unsoldIds);
  const currentId = auction.currentLot?.registrationId || null;

  const photoUrlMap = new Map<string, string>();
  if (useSupabase && supabaseAdmin) {
    await Promise.all(
      registeredApproved.map(async (row) => {
        if (!row.photoPath) return;
        const { data: sig } = await supabaseAdmin!.storage
          .from('spl-private-media')
          .createSignedUrl(row.photoPath, 900);
        photoUrlMap.set(row.registrationId, sig?.signedUrl || '');
      })
    );
  } else {
    for (const row of registeredApproved) {
      photoUrlMap.set(row.registrationId, makeAuctionPhotoUrl(row.photoPath));
    }
  }

  const toSummary = (row: (typeof approvedRows)[number]): AuctionPlayerSummary => ({
    registrationId: row.registrationId,
    fullName: row.fullName,
    playingRole: row.playingRole,
    photoUrl: photoUrlMap.get(row.registrationId) || '',
    baseBid: row.baseBid,
    isCustom: row.isCustom,
  });

  const soldHydrated: SoldAuctionPlayer[] = auction.sold.map((s) => ({
    registrationId: s.registrationId,
    fullName: s.fullName,
    playingRole: s.playingRole,
    photoUrl: photoUrlMap.get(s.registrationId) || (useSupabase ? '' : makeAuctionPhotoUrl(s.photoPath)),
    teamId: s.teamId,
    teamName: s.teamName,
    soldPrice: s.soldPrice,
    soldAt: s.soldAt,
  }));

  const teams = auction.teamsMeta.map((meta) => {
    const players = soldHydrated.filter((p) => p.teamId === meta.id);
    const spent = players.reduce((sum, p) => sum + p.soldPrice, 0);
    const teamPurse = meta.customPurse ?? auction.startingPurse;
    return {
      ...meta,
      startingPurse: teamPurse,
      remainingPurse: Math.max(0, teamPurse - spent),
      players,
    };
  });

  let currentLot: AuctionRoomState['currentLot'] = null;
  if (auction.currentLot) {
    const lotPlayer = approvedRows.find((r) => r.registrationId === auction.currentLot!.registrationId);
    if (lotPlayer) {
      const leadMeta = auction.teamsMeta.find((t) => t.id === auction.currentLot!.leadingTeamId);
      currentLot = {
        ...toSummary(lotPlayer),
        baseBid: auction.currentLot.baseBid,
        currentBid: auction.currentLot.currentBid,
        leadingTeamId: auction.currentLot.leadingTeamId,
        leadingTeamName: leadMeta?.name || null,
        bidHistory: auction.currentLot.bidHistory,
      };
    }
  }

  const waitingPool = approvedRows
    .filter((r) => !soldIds.has(r.registrationId) && !unsoldSet.has(r.registrationId) && r.registrationId !== currentId)
    .map(toSummary);

  const unsoldPool = approvedRows
    .filter((r) => !soldIds.has(r.registrationId) && unsoldSet.has(r.registrationId) && r.registrationId !== currentId)
    .map(toSummary);

  return {
    status: auction.status,
    auctionTitle: auction.auctionTitle,
    currencySymbol: auction.currencySymbol,
    startingPurse: auction.startingPurse,
    baseBid: auction.baseBid,
    maxSquadSize: auction.maxSquadSize,
    bidIncrements: auction.bidIncrements,
    currentLot,
    waitingPool,
    unsoldPool,
    sold: soldHydrated,
    teams,
    totalApprovedCount: approvedRows.length,
    updatedAt: auction.updatedAt,
  };
}

// Serve approved player portraits strictly for Auction Room
app.get('/api/auction/photo', (req, res) => {
  const token = String(req.query.token || '');
  const verified = verifySignedPayload<{ file: string; purpose: string }>(token);
  if (!verified || verified.purpose !== 'auction_photo' || !verified.file) {
    res.status(403).json({ error: 'Invalid or expired photo token.' });
    return;
  }

  const safeName = path.basename(verified.file);
  if (!safeName.includes('-photo.')) {
    res.status(403).json({ error: 'Access restricted to player portraits.' });
    return;
  }
  const resolvedPath = path.resolve(MEDIA_DIR, safeName);
  if (!resolvedPath.startsWith(MEDIA_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(resolvedPath);
});

app.get('/api/auction/state', async (_req, res) => {
  try {
    const state = await buildAuctionRoomState();
    res.json(state);
  } catch (err) {
    console.error('Auction state error:', err);
    res.status(500).json({ error: 'Unable to load auction room state.' });
  }
});

// Add Custom Player directly to Auction Pool
app.post('/api/auction/players', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const fullName = String(req.body.fullName || '').trim();
    const playingRole = String(req.body.playingRole || 'All-Rounder').trim() as PlayingRole;
    const rawBaseBid = Number(req.body.baseBid);

    if (fullName.length < 2 || fullName.length > 80) {
      res.status(400).json({ error: 'Player name must be between 2 and 80 characters.' });
      return;
    }
    if (!VALID_ROLES.includes(playingRole)) {
      res.status(400).json({ error: 'Select a valid playing role.' });
      return;
    }

    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    auction.customPlayerSeq += 1;
    const registrationId = `CUSTOM-${String(auction.customPlayerSeq).padStart(3, '0')}`;

    const newPlayer: StoredCustomPlayer = {
      registrationId,
      fullName,
      playingRole,
      ...(Number.isFinite(rawBaseBid) && rawBaseBid >= 1 ? { baseBid: Math.round(rawBaseBid) } : {}),
    };
    auction.customPlayers.push(newPlayer);
    auction.updatedAt = new Date().toISOString();
    db.auctionState = auction;
    db.activityLogs.unshift({
      id: crypto.randomUUID(),
      actorEmail: req.adminUser?.email || 'auctioneer',
      action: 'AUCTION_CUSTOM_PLAYER_ADDED',
      targetRegistrationId: registrationId,
      details: { fullName, playingRole },
      createdAt: auction.updatedAt,
    });
    writeLocalDb(db);
    broadcastSync('auction');

    res.status(201).json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Add custom player error:', err);
    res.status(500).json({ error: 'Unable to add custom player.' });
  }
});

app.delete('/api/auction/players/:registrationId', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const regId = String(req.params.registrationId || '').trim().toUpperCase();
    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    if (auction.sold.some((s) => s.registrationId === regId)) {
      res.status(409).json({ error: 'Cannot delete a player who has already been sold.' });
      return;
    }
    if (auction.currentLot?.registrationId === regId) {
      res.status(409).json({ error: 'Cannot delete the player currently on the block.' });
      return;
    }
    const before = auction.customPlayers.length;
    auction.customPlayers = auction.customPlayers.filter((p) => p.registrationId !== regId);
    if (auction.customPlayers.length === before) {
      res.status(404).json({ error: 'Custom player not found.' });
      return;
    }
    auction.unsoldIds = auction.unsoldIds.filter((id) => id !== regId);
    auction.updatedAt = new Date().toISOString();
    db.auctionState = auction;
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Delete custom player error:', err);
    res.status(500).json({ error: 'Unable to delete custom player.' });
  }
});

// Custom Franchise Teams CRUD
app.post('/api/auction/teams', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const shortCode = String(req.body.shortCode || '').trim().toUpperCase().slice(0, 4);
    const identity = String(req.body.identity || 'Franchise').trim().slice(0, 40);
    const accentColor = /^#[0-9a-fA-F]{6}$/.test(String(req.body.accentColor || ''))
      ? String(req.body.accentColor)
      : '#D4AF37';
    const rawCustomPurse = req.body.customPurse;
    const customPurse =
      rawCustomPurse !== '' && rawCustomPurse !== null && rawCustomPurse !== undefined && Number.isFinite(Number(rawCustomPurse)) && Number(rawCustomPurse) > 0
        ? Math.round(Number(rawCustomPurse))
        : null;

    if (name.length < 2 || name.length > 40) {
      res.status(400).json({ error: 'Team name must be between 2 and 40 characters.' });
      return;
    }
    const code = shortCode || name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'TM';

    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    if (auction.teamsMeta.length >= 24) {
      res.status(400).json({ error: 'Maximum 24 franchise teams allowed.' });
      return;
    }

    const id = `team-${crypto.randomBytes(4).toString('hex')}`;
    auction.teamsMeta.push({ id, shortCode: code, name, identity, accentColor, customPurse });
    auction.updatedAt = new Date().toISOString();
    db.auctionState = auction;
    db.activityLogs.unshift({
      id: crypto.randomUUID(),
      actorEmail: req.adminUser?.email || 'auctioneer',
      action: 'FRANCHISE_TEAM_ADDED',
      targetRegistrationId: null,
      details: { name, shortCode: code, customPurse },
      createdAt: auction.updatedAt,
    });
    writeLocalDb(db);
    broadcastSync('auction');

    res.status(201).json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Add team error:', err);
    res.status(500).json({ error: 'Unable to add franchise team.' });
  }
});

app.patch('/api/auction/teams/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    const team = auction.teamsMeta.find((t) => t.id === id);
    if (!team) {
      res.status(404).json({ error: 'Franchise team not found.' });
      return;
    }

    if (typeof req.body.name === 'string') {
      const n = req.body.name.trim();
      if (n.length < 2 || n.length > 40) {
        res.status(400).json({ error: 'Team name must be between 2 and 40 characters.' });
        return;
      }
      team.name = n;
      // Keep sold player team labels synced
      for (const s of auction.sold) {
        if (s.teamId === team.id) s.teamName = n;
      }
    }
    if (typeof req.body.shortCode === 'string' && req.body.shortCode.trim()) {
      team.shortCode = req.body.shortCode.trim().toUpperCase().slice(0, 4);
    }
    if (typeof req.body.identity === 'string') {
      team.identity = req.body.identity.trim().slice(0, 40) || 'Franchise';
    }
    if (typeof req.body.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.accentColor)) {
      team.accentColor = req.body.accentColor;
    }
    if (req.body.customPurse !== undefined) {
      if (req.body.customPurse === null || req.body.customPurse === '') {
        team.customPurse = null;
      } else if (Number.isFinite(Number(req.body.customPurse)) && Number(req.body.customPurse) > 0) {
        team.customPurse = Math.round(Number(req.body.customPurse));
      }
    }

    auction.updatedAt = new Date().toISOString();
    db.auctionState = auction;
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Update team error:', err);
    res.status(500).json({ error: 'Unable to update franchise team.' });
  }
});

app.delete('/api/auction/teams/:id', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    if (auction.teamsMeta.length <= 2) {
      res.status(400).json({ error: 'At least 2 franchise teams are required.' });
      return;
    }
    if (auction.sold.some((s) => s.teamId === id)) {
      res.status(409).json({ error: 'Cannot delete a team that has already bought players.' });
      return;
    }
    if (auction.currentLot?.leadingTeamId === id) {
      res.status(409).json({ error: 'Cannot delete the team currently leading a live bid.' });
      return;
    }
    const before = auction.teamsMeta.length;
    const deletedTeam = auction.teamsMeta.find((t) => t.id === id);
    if (deletedTeam) {
      saveBackupSnapshot(db, 'before-delete', req.adminUser?.email || 'auctioneer', `Before removing ${deletedTeam.name}`, true);
    }
    auction.teamsMeta = auction.teamsMeta.filter((t) => t.id !== id);
    if (auction.teamsMeta.length === before) {
      res.status(404).json({ error: 'Franchise team not found.' });
      return;
    }
    auction.updatedAt = new Date().toISOString();
    db.auctionState = auction;
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Delete team error:', err);
    res.status(500).json({ error: 'Unable to delete franchise team.' });
  }
});

app.post('/api/auction/call-player', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const registrationId = String(req.body.registrationId || '').trim().toUpperCase();
    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    const customPlayer = auction.customPlayers.find((p) => p.registrationId === registrationId);

    const requestedBaseBid = Number(req.body.baseBid);
    const baseBid =
      Number.isFinite(requestedBaseBid) && requestedBaseBid >= 1
        ? Math.round(requestedBaseBid)
        : customPlayer?.baseBid ?? auction.baseBid;

    if (!customPlayer) {
      if (useSupabase && supabaseAdmin) {
        const { data } = await supabaseAdmin
          .from('registrations')
          .select('registration_id')
          .eq('registration_id', registrationId)
          .eq('registration_status', 'approved')
          .maybeSingle();
        if (!data) {
          res.status(404).json({ error: 'Approved player not found.' });
          return;
        }
      } else {
        const exists = db.registrations.some(
          (r) => r.registrationId === registrationId && r.registrationStatus === 'approved'
        );
        if (!exists) {
          res.status(404).json({ error: 'Approved player not found.' });
          return;
        }
      }
    }

    if (auction.sold.some((s) => s.registrationId === registrationId)) {
      res.status(409).json({ error: 'Player has already been sold.' });
      return;
    }

    auction.unsoldIds = auction.unsoldIds.filter((id) => id !== registrationId);
    auction.currentLot = {
      registrationId,
      baseBid,
      currentBid: baseBid,
      leadingTeamId: null,
      bidHistory: [],
    };
    auction.status = 'live';
    auction.updatedAt = new Date().toISOString();
    db.auctionState = auction;
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Call player error:', err);
    res.status(500).json({ error: 'Unable to put player on the block.' });
  }
});

app.post('/api/auction/bid', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    const teamId = String(req.body.teamId || '').trim();
    const team = auction.teamsMeta.find((t) => t.id === teamId);
    if (!team) {
      res.status(400).json({ error: 'Select a valid franchise team.' });
      return;
    }

    if (!auction.currentLot) {
      res.status(400).json({ error: 'No player is currently on the auction block.' });
      return;
    }

    const teamBought = auction.sold.filter((s) => s.teamId === team.id);
    if (teamBought.length >= auction.maxSquadSize) {
      res.status(400).json({
        error: `${team.name} has already reached the max squad limit of ${auction.maxSquadSize}.`,
      });
      return;
    }

    const increment = Number(req.body.increment);
    const explicitAmount = Number(req.body.amount);
    const hasExplicit = Number.isFinite(explicitAmount) && explicitAmount > 0;
    const defaultInc = auction.bidIncrements[0] || 100;

    const nextBid = hasExplicit
      ? Math.round(explicitAmount)
      : auction.currentLot.leadingTeamId === null
      ? auction.currentLot.baseBid
      : auction.currentLot.currentBid + (Number.isFinite(increment) && increment > 0 ? Math.round(increment) : defaultInc);

    if (auction.currentLot.leadingTeamId === null && nextBid < auction.currentLot.baseBid) {
      res.status(400).json({ error: `Opening bid must be at least ${auction.currencySymbol}${auction.currentLot.baseBid}.` });
      return;
    }
    if (auction.currentLot.leadingTeamId !== null && nextBid <= auction.currentLot.currentBid) {
      res.status(400).json({ error: 'Bid must exceed the current highest bid.' });
      return;
    }

    const spentByTeam = teamBought.reduce((sum, s) => sum + s.soldPrice, 0);
    const teamPurse = team.customPurse ?? auction.startingPurse;
    const remainingPurse = teamPurse - spentByTeam;

    if (nextBid > remainingPurse) {
      res.status(400).json({
        error: `${team.name} only has ${auction.currencySymbol}${remainingPurse} remaining purse.`,
      });
      return;
    }

    auction.currentLot.currentBid = nextBid;
    auction.currentLot.leadingTeamId = team.id;
    auction.currentLot.bidHistory.unshift({
      teamId: team.id,
      teamName: team.name,
      amount: nextBid,
      timestamp: new Date().toISOString(),
    });
    auction.currentLot.bidHistory = auction.currentLot.bidHistory.slice(0, 30);
    auction.updatedAt = new Date().toISOString();
    db.auctionState = auction;
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Auction bid error:', err);
    res.status(500).json({ error: 'Unable to record bid.' });
  }
});

app.post('/api/auction/undo-bid', requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    if (!auction.currentLot || auction.currentLot.bidHistory.length === 0) {
      res.status(400).json({ error: 'No bids to undo.' });
      return;
    }

    auction.currentLot.bidHistory.shift();
    const latest = auction.currentLot.bidHistory[0];
    if (latest) {
      auction.currentLot.currentBid = latest.amount;
      auction.currentLot.leadingTeamId = latest.teamId;
    } else {
      auction.currentLot.currentBid = auction.currentLot.baseBid;
      auction.currentLot.leadingTeamId = null;
    }
    auction.updatedAt = new Date().toISOString();
    db.auctionState = auction;
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Undo bid error:', err);
    res.status(500).json({ error: 'Unable to undo bid.' });
  }
});

app.post('/api/auction/mark-sold', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    if (!auction.currentLot || !auction.currentLot.leadingTeamId) {
      res.status(400).json({ error: 'Place at least one team bid before marking SOLD.' });
      return;
    }

    const team = auction.teamsMeta.find((t) => t.id === auction.currentLot!.leadingTeamId);
    if (!team) {
      res.status(400).json({ error: 'Leading team not found.' });
      return;
    }

    let playerName = auction.currentLot.registrationId;
    let playingRole: PlayingRole = 'All-Rounder';
    let photoPath = '';

    const customPlayer = auction.customPlayers.find(
      (p) => p.registrationId === auction.currentLot!.registrationId
    );
    if (customPlayer) {
      playerName = customPlayer.fullName;
      playingRole = customPlayer.playingRole;
    } else if (useSupabase && supabaseAdmin) {
      const { data } = await supabaseAdmin
        .from('registrations')
        .select('full_name, playing_role, photo_path')
        .eq('registration_id', auction.currentLot.registrationId)
        .maybeSingle();
      if (data) {
        playerName = String(data.full_name);
        playingRole = data.playing_role as PlayingRole;
        photoPath = String(data.photo_path || '');
      }
    } else {
      const found = db.registrations.find(
        (r) => r.registrationId === auction.currentLot!.registrationId
      );
      if (found) {
        playerName = found.fullName;
        playingRole = found.playingRole;
        photoPath = found.photoPath;
      }
    }

    const nowIso = new Date().toISOString();
    auction.sold.unshift({
      registrationId: auction.currentLot.registrationId,
      fullName: playerName,
      playingRole,
      photoPath,
      teamId: team.id,
      teamName: team.name,
      soldPrice: auction.currentLot.currentBid,
      soldAt: nowIso,
    });

    db.activityLogs.unshift({
      id: crypto.randomUUID(),
      actorEmail: req.adminUser?.email || 'auctioneer',
      action: 'AUCTION_PLAYER_SOLD',
      targetRegistrationId: auction.currentLot.registrationId,
      details: { team: team.name, soldPrice: auction.currentLot.currentBid },
      createdAt: nowIso,
    });

    auction.currentLot = null;
    auction.status = 'idle';
    auction.updatedAt = nowIso;
    db.auctionState = auction;
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Mark sold error:', err);
    res.status(500).json({ error: 'Unable to mark player sold.' });
  }
});

app.post('/api/auction/mark-unsold', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);
    if (!auction.currentLot) {
      res.status(400).json({ error: 'No player is currently on the block.' });
      return;
    }

    const regId = auction.currentLot.registrationId;
    if (!auction.unsoldIds.includes(regId)) {
      auction.unsoldIds.push(regId);
    }

    const nowIso = new Date().toISOString();
    db.activityLogs.unshift({
      id: crypto.randomUUID(),
      actorEmail: req.adminUser?.email || 'auctioneer',
      action: 'AUCTION_PLAYER_UNSOLD',
      targetRegistrationId: regId,
      details: {},
      createdAt: nowIso,
    });

    auction.currentLot = null;
    auction.status = 'idle';
    auction.updatedAt = nowIso;
    db.auctionState = auction;
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Mark unsold error:', err);
    res.status(500).json({ error: 'Unable to mark player unsold.' });
  }
});

app.post('/api/auction/settings', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const db = readLocalDb();
    const auction = hydrateAuctionDefaults(db.auctionState);

    if (typeof req.body.auctionTitle === 'string') {
      const title = req.body.auctionTitle.trim().slice(0, 80);
      if (title.length >= 2) auction.auctionTitle = title;
    }
    if (typeof req.body.currencySymbol === 'string') {
      const cur = req.body.currencySymbol.trim().slice(0, 4);
      if (cur) auction.currencySymbol = cur;
    }
    const startingPurse = Number(req.body.startingPurse);
    if (Number.isFinite(startingPurse) && startingPurse >= 100 && startingPurse <= 100000000) {
      auction.startingPurse = Math.round(startingPurse);
    }
    const baseBid = Number(req.body.baseBid);
    if (Number.isFinite(baseBid) && baseBid >= 1 && baseBid <= 10000000) {
      auction.baseBid = Math.round(baseBid);
    }
    const maxSquadSize = Number(req.body.maxSquadSize);
    if (Number.isFinite(maxSquadSize) && maxSquadSize >= 1 && maxSquadSize <= 40) {
      auction.maxSquadSize = Math.round(maxSquadSize);
    }
    if (Array.isArray(req.body.bidIncrements)) {
      const uniqueIncrements = new Set<number>(
        req.body.bidIncrements
          .map((n: unknown) => Math.round(Number(n)))
          .filter((n: number) => Number.isFinite(n) && n >= 1 && n <= 10000000)
      );
      const cleaned = Array.from(uniqueIncrements)
        .sort((a, b) => a - b)
        .slice(0, 8);
      if (cleaned.length > 0) {
        auction.bidIncrements = cleaned;
      }
    }

    auction.updatedAt = new Date().toISOString();
    db.auctionState = auction;
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Auction settings error:', err);
    res.status(500).json({ error: 'Unable to update auction settings.' });
  }
});

app.post('/api/auction/reset', requireAdmin, async (req: AuthenticatedRequest, res) => {
  try {
    const db = readLocalDb();
    const prev = hydrateAuctionDefaults(db.auctionState);
    saveBackupSnapshot(db, 'before-reset', req.adminUser?.email || 'auctioneer', 'Safety Backup (Before Auction Reset)', true);
    db.auctionState = {
      ...prev,
      status: 'idle',
      currentLot: null,
      sold: [],
      unsoldIds: [],
      updatedAt: new Date().toISOString(),
    };
    db.activityLogs.unshift({
      id: crypto.randomUUID(),
      actorEmail: req.adminUser?.email || 'auctioneer',
      action: 'AUCTION_RESET',
      targetRegistrationId: null,
      details: {},
      createdAt: new Date().toISOString(),
    });
    writeLocalDb(db);
    broadcastSync('auction');

    res.json(await buildAuctionRoomState());
  } catch (err) {
    console.error('Auction reset error:', err);
    res.status(500).json({ error: 'Unable to reset auction.' });
  }
});

app.get('/api/auction/export-csv', requireAdmin, async (_req: AuthenticatedRequest, res) => {
  try {
    const state = await buildAuctionRoomState();
    const headers = ['Team', 'Registration ID', 'Player Name', 'Playing Role', 'Sold Price (INR)', 'Sold At'];
    const rows = state.sold.map((s) => [
      s.teamName,
      s.registrationId,
      s.fullName,
      s.playingRole,
      String(s.soldPrice),
      s.soldAt,
    ]);
    const csvLines = [
      headers.map(sanitizeCsvCell).join(','),
      ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="spl-season1-auction-squads.csv"');
    res.send('\uFEFF' + csvLines.join('\r\n'));
  } catch (err) {
    console.error('Auction CSV error:', err);
    res.status(500).json({ error: 'Unable to export auction squads CSV.' });
  }
});

// -----------------------------------------------------------------------------
// Vite Dev Middleware / Production Static Serving
// -----------------------------------------------------------------------------
async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SPL Season 1 server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SPL server:', err);
  process.exit(1);
});
