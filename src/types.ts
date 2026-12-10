export type UserRole = 'user' | 'admin';

export type ReportType = 'lost' | 'found';

export type ReportStatus = 'open' | 'matched' | 'recovered' | 'flagged';

export type MatchStatus = 'potential' | 'dismissed' | 'claimed' | 'confirmed';

export type MatchEngine = 'gemini' | 'fallback';

export type ClaimStatus = 'pending' | 'approved' | 'rejected';

export type NotificationType =
  | 'match_found'
  | 'claim_submitted'
  | 'claim_approved'
  | 'claim_rejected';

export const ITEM_CATEGORIES = [
  'Electronics',
  'Wallets & IDs',
  'Keys & Badges',
  'Bags & Backpacks',
  'Accessories & Bottles',
  'Books & Notes',
  'Clothing',
  'Other',
] as const;

export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export const CAMPUS_LOCATIONS = [
  'Main Library',
  'Student Union',
  'Science Hall',
  'Engineering Quad',
  'Campus Recreation Center',
  'Central Quad',
  'North Dining Commons',
  'Oak Residence Hall',
  'Arts & Media Center',
  'Transit Hub & Bus Loop',
] as const;

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface Report {
  id: string;
  type: ReportType;
  title: string;
  description: string;
  category: string;
  location: string;
  eventDate: string;
  imageDataUrl: string | null;
  distinctiveFeatures: string;
  verificationQuestion: string;
  verificationAnswer?: string;
  contactInfo?: string;
  status: ReportStatus;
  flagReason: string | null;
  reporterId: string;
  reporterName: string;
  createdAt: string;
}

export interface MatchReasonBreakdown {
  categoryScore: number;
  descriptionScore: number;
  visualScore: number;
  locationTimeScore: number;
  visualAnalyzed: boolean;
}

export interface MatchRecord {
  id: string;
  lostReportId: string;
  foundReportId: string;
  score: number;
  summary: string;
  reasons: string[];
  breakdown: MatchReasonBreakdown;
  engine: MatchEngine;
  fallbackReason: string | null;
  status: MatchStatus;
  createdAt: string;
  lostReport?: Report;
  foundReport?: Report;
}

export interface ClaimRecord {
  id: string;
  matchId: string | null;
  reportId: string;
  claimantId: string;
  claimantName: string;
  claimantEmail: string;
  claimantContact: string;
  verificationResponse: string;
  notes: string;
  status: ClaimStatus;
  adminNotes: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  reportTitle?: string;
  reportType?: ReportType;
  reportCategory?: string;
  reportLocation?: string;
  verificationQuestion?: string;
  expectedVerificationAnswer?: string;
  matchScore?: number | null;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  relatedMatchId: string | null;
  relatedReportId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface DashboardStats {
  openLost: number;
  openFound: number;
  potentialMatches: number;
  pendingClaims: number;
  recoveredItems: number;
  flaggedReports: number;
}
