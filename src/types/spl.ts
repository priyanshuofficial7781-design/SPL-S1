export type PlayingRole = 'Batsman' | 'Bowler' | 'All-Rounder' | 'Wicket-Keeper';

export type PaymentStatus = 'pending' | 'verified' | 'rejected';

export type RegistrationStatus = 'pending' | 'approved' | 'rejected';

export interface PublicRegistrationReceipt {
  registrationId: string;
  fullName: string;
  playingRole: PlayingRole;
  paymentStatus: PaymentStatus;
  registrationStatus: RegistrationStatus;
  feeAmountInr: number;
  createdAt: string;
}

export interface MaskedRegistrationStatus {
  registrationId: string;
  playerNameMasked: string;
  playingRole: PlayingRole;
  paymentStatus: PaymentStatus;
  registrationStatus: RegistrationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminRegistrationRecord {
  id: string;
  registrationId: string;
  fullName: string;
  mobileNumber: string;
  playingRole: PlayingRole;
  fullAddress: string;
  paymentReference: string;
  feeAmountInr: number;
  paymentStatus: PaymentStatus;
  registrationStatus: RegistrationStatus;
  adminNotes: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  photoSignedUrl: string;
  paymentProofSignedUrl: string;
}

export interface DashboardStats {
  totalRegistrations: number;
  pendingPayments: number;
  verifiedPayments: number;
  rejectedPayments: number;
  approvedPlayers: number;
  pendingApprovals: number;
  rejectedRegistrations: number;
  collectedRevenueInr: number;
  byRole: Record<PlayingRole, number>;
}

export interface ActivityLogRecord {
  id: string;
  actorEmail: string;
  action: string;
  targetRegistrationId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface PublicAppConfig {
  upiId: string;
  upiName: string;
  feeAmountInr: number;
  turnstileSiteKey: string | null;
  supabaseEnabled: boolean;
}

export interface CaptchaChallenge {
  challengeToken: string;
  question: string;
}

export interface AdminAuthState {
  mode: 'supabase' | 'passcode';
  needsSetup: boolean;
  adminEmailHint: string;
}

export interface AuctionPlayerSummary {
  registrationId: string;
  fullName: string;
  playingRole: PlayingRole;
  photoUrl: string;
  baseBid?: number;
  isCustom?: boolean;
}

export interface SoldAuctionPlayer extends AuctionPlayerSummary {
  teamId: string;
  teamName: string;
  soldPrice: number;
  soldAt: string;
}

export interface AuctionTeamState {
  id: string;
  shortCode: string;
  name: string;
  identity: string;
  accentColor: string;
  customPurse: number | null;
  startingPurse: number;
  remainingPurse: number;
  players: SoldAuctionPlayer[];
}

export interface AuctionBidEntry {
  teamId: string;
  teamName: string;
  amount: number;
  timestamp: string;
}

export interface AuctionCurrentLot extends AuctionPlayerSummary {
  baseBid: number;
  currentBid: number;
  leadingTeamId: string | null;
  leadingTeamName: string | null;
  bidHistory: AuctionBidEntry[];
}

export interface AuctionRoomState {
  status: 'idle' | 'live' | 'completed';
  auctionTitle: string;
  currencySymbol: string;
  startingPurse: number;
  baseBid: number;
  maxSquadSize: number;
  bidIncrements: number[];
  currentLot: AuctionCurrentLot | null;
  waitingPool: AuctionPlayerSummary[];
  unsoldPool: AuctionPlayerSummary[];
  sold: SoldAuctionPlayer[];
  teams: AuctionTeamState[];
  totalApprovedCount: number;
  updatedAt: string;
}

export interface BackupSnapshotMeta {
  id: string;
  label: string;
  reason: 'auto' | 'manual' | 'before-restore' | 'before-reset' | 'before-delete';
  createdBy: string;
  createdAt: string;
  registrationCount: number;
  soldCount: number;
  teamCount: number;
  customPlayerCount: number;
  sizeBytes: number;
}
