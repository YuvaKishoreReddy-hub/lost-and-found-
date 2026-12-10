import type {
  ClaimRecord,
  DashboardStats,
  MatchRecord,
  NotificationRecord,
  PublicUser,
  Report,
  ReportType,
  UserRole,
} from '../types';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export class ApiError extends Error {
  public status: number;
  public requiresPasscode?: boolean;

  constructor(message: string, status: number, requiresPasscode?: boolean) {
    super(message);
    this.status = status;
    this.requiresPasscode = requiresPasscode;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string'
        ? data.error
        : `Request failed with status ${res.status}`,
      res.status,
      Boolean(data.requiresPasscode)
    );
  }

  return data as T;
}

export const api = {
  health: () =>
    request<{
      status: string;
      aiConfigured: boolean;
      demoSwitchEnabled: boolean;
      timestamp: string;
    }>('/api/health'),

  demoSwitch: (role: UserRole, adminPasscode?: string) =>
    request<{ token: string; user: PublicUser }>('/api/auth/demo-switch', {
      method: 'POST',
      body: JSON.stringify({ role, adminPasscode }),
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (name: string, email: string, password: string) =>
    request<{ token: string; user: PublicUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),

  me: () => request<{ user: PublicUser }>('/api/auth/me'),

  getStats: () => request<DashboardStats>('/api/stats'),

  listReports: (params?: {
    type?: string;
    category?: string;
    status?: string;
    location?: string;
    q?: string;
  }) => {
    const sp = new URLSearchParams();
    if (params?.type && params.type !== 'all') sp.set('type', params.type);
    if (params?.category && params.category !== 'all') sp.set('category', params.category);
    if (params?.status && params.status !== 'all') sp.set('status', params.status);
    if (params?.location && params.location !== 'all') sp.set('location', params.location);
    if (params?.q?.trim()) sp.set('q', params.q.trim());
    const qs = sp.toString();
    return request<{ reports: Report[] }>(`/api/reports${qs ? `?${qs}` : ''}`);
  },

  getReport: (id: string) =>
    request<{ report: Report; matches: MatchRecord[] }>(`/api/reports/${id}`),

  createReport: (payload: {
    type: ReportType;
    title: string;
    description: string;
    category: string;
    location: string;
    eventDate: string;
    imageDataUrl: string | null;
    distinctiveFeatures: string;
    verificationQuestion: string;
    verificationAnswer: string;
    contactInfo: string;
  }) =>
    request<{ report: Report; matchesCreated: MatchRecord[] }>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runReportMatching: (id: string) =>
    request<{ matches: MatchRecord[] }>(`/api/reports/${id}/match`, {
      method: 'POST',
    }),

  moderateReport: (
    id: string,
    action: 'flag' | 'restore' | 'mark_recovered',
    reason?: string
  ) =>
    request<{ report: Report }>(`/api/reports/${id}/moderate`, {
      method: 'PATCH',
      body: JSON.stringify({ action, reason }),
    }),

  listMatches: (params?: { status?: string; reportId?: string; minScore?: number }) => {
    const sp = new URLSearchParams();
    if (params?.status && params.status !== 'all') sp.set('status', params.status);
    if (params?.reportId) sp.set('reportId', params.reportId);
    if (typeof params?.minScore === 'number') sp.set('minScore', String(params.minScore));
    const qs = sp.toString();
    return request<{ matches: MatchRecord[] }>(`/api/matches${qs ? `?${qs}` : ''}`);
  },

  getMatch: (id: string) =>
    request<{ match: MatchRecord; claims: ClaimRecord[] }>(`/api/matches/${id}`),

  rematch: (id: string) =>
    request<{ match: MatchRecord }>(`/api/matches/${id}/rematch`, {
      method: 'POST',
    }),

  listClaims: () => request<{ claims: ClaimRecord[] }>('/api/claims'),

  createClaim: (payload: {
    matchId: string | null;
    reportId: string;
    claimantContact: string;
    verificationResponse: string;
    notes: string;
  }) =>
    request<{ claim: ClaimRecord }>('/api/claims', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reviewClaim: (
    id: string,
    decision: 'approved' | 'rejected',
    adminNotes: string
  ) =>
    request<{ claim: ClaimRecord }>(`/api/claims/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, adminNotes }),
    }),

  listNotifications: () =>
    request<{ notifications: NotificationRecord[]; unreadCount: number }>(
      '/api/notifications'
    ),

  markNotificationRead: (id: string) =>
    request<{ ok: boolean }>(`/api/notifications/${id}/read`, {
      method: 'PATCH',
    }),

  markAllNotificationsRead: () =>
    request<{ ok: boolean }>('/api/notifications/read-all', {
      method: 'POST',
    }),
};
