import React from 'react';
import {
  ArrowRight,
  Bell,
  CheckCheck,
  Info,
  ShieldCheck,
} from 'lucide-react';
import type { ClaimRecord, NotificationRecord, PublicUser } from '../types';
import { StatusLabel } from './StatusLabel';

interface NotificationsViewProps {
  currentUser: PublicUser | null;
  notifications: NotificationRecord[];
  myClaims: ClaimRecord[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenMatch: (matchId: string) => void;
  onRequireAuth: () => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  currentUser,
  notifications,
  myClaims,
  onMarkRead,
  onMarkAllRead,
  onOpenMatch,
  onRequireAuth,
}) => {
  if (!currentUser) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0E172A] p-10 text-center space-y-4">
        <Bell className="mx-auto h-8 w-8 text-cyan-400" />
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Sign in to view your notifications &amp; claims
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Match alerts and ownership review updates are tied to your campus account.
          </p>
        </div>
        <button
          type="button"
          onClick={onRequireAuth}
          className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
        >
          Sign In
        </button>
      </div>
    );
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-100">
            Notifications &amp; Claim Status
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Real-time in-app alerts when potential matches or admin claim decisions occur.
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0E172A] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200 self-start whitespace-nowrap shrink-0"
          >
            <CheckCheck className="h-3.5 w-3.5 text-cyan-400" />
            <span>Mark all read ({unreadCount})</span>
          </button>
        )}
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-slate-800 bg-[#0E172A] px-4 py-3 text-xs text-slate-400">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
        <span>
          Notification delivery is in-app only inside this workspace. External email and SMS gateways are not connected.
        </span>
      </div>

      {/* Notifications List */}
      <div className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          In-App Alerts
        </h2>
        {notifications.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0E172A] p-8 text-center text-sm text-slate-400">
            No notifications yet. Alerts appear here automatically when a matching item is reported or a claim is reviewed.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800/90 bg-[#0E172A]">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between transition-colors ${
                  n.isRead ? 'bg-[#0E172A]' : 'bg-[#12203B]'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        n.isRead ? 'text-slate-300' : 'text-cyan-300'
                      }`}
                    >
                      {n.isRead ? 'Read' : 'Unread'}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="font-mono-num text-slate-400">
                      {n.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <h3 className="font-display text-sm font-semibold text-slate-100">
                    {n.title}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {n.message}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => onMarkRead(n.id)}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap"
                    >
                      Mark Read
                    </button>
                  )}
                  {n.relatedMatchId && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.isRead) onMarkRead(n.id);
                        onOpenMatch(n.relatedMatchId!);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
                    >
                      <span>View Match</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* User's Claims */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-cyan-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Submitted Ownership Claims
          </h2>
        </div>

        {myClaims.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0E172A] p-8 text-center text-sm text-slate-400">
            You have not submitted any ownership verification claims yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800/90 bg-[#0E172A]">
            {myClaims.map((claim) => (
              <div
                key={claim.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusLabel status={claim.status} />
                    <span className="text-slate-600">·</span>
                    <span className="text-xs text-slate-400">
                      {claim.reportCategory} · {claim.reportLocation}
                    </span>
                  </div>
                  <h3 className="font-display text-sm font-semibold text-slate-100">
                    {claim.reportTitle || claim.reportId}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Submitted answer: <span className="text-slate-300">{claim.verificationResponse}</span>
                  </p>
                  {claim.adminNotes && (
                    <p className="text-xs text-cyan-300">
                      Admin review note: {claim.adminNotes}
                    </p>
                  )}
                </div>

                {claim.matchId && (
                  <button
                    type="button"
                    onClick={() => onOpenMatch(claim.matchId!)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200 self-start sm:self-center whitespace-nowrap shrink-0"
                  >
                    <span>Open Match</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
