import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Flag,
  Lock,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  ClaimRecord,
  MatchRecord,
  PublicUser,
  Report,
} from '../types';
import { StatusLabel } from './StatusLabel';

interface AdminViewProps {
  currentUser: PublicUser | null;
  claims: ClaimRecord[];
  reports: Report[];
  matches: MatchRecord[];
  onSwitchToAdmin: () => void;
  onOpenMatch: (matchId: string) => void;
  onRefresh: () => Promise<void>;
}

export const AdminView: React.FC<AdminViewProps> = ({
  currentUser,
  claims,
  reports,
  matches,
  onSwitchToAdmin,
  onOpenMatch,
  onRefresh,
}) => {
  const [tab, setTab] = useState<'claims' | 'reports' | 'matches'>('claims');
  const [notesByClaim, setNotesByClaim] = useState<Record<string, string>>({});
  const [flagReasons, setFlagReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  if (!currentUser || currentUser.role !== 'admin') {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-slate-800 bg-[#0E172A] p-8 text-center space-y-4">
        <Lock className="mx-auto h-9 w-9 text-cyan-400" />
        <div>
          <h1 className="font-display text-xl font-bold text-slate-100">
            Campus Administrator Access Required
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Private verification answers, claim approval controls, and report moderation are restricted to authorized campus desk administrators.
          </p>
        </div>
        <button
          type="button"
          onClick={onSwitchToAdmin}
          className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-5 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
        >
          <ShieldCheck className="h-4 w-4" />
          <span>Switch to Campus Admin (Demo)</span>
        </button>
      </div>
    );
  }

  const handleReviewClaim = async (
    claimId: string,
    decision: 'approved' | 'rejected'
  ) => {
    setBusyId(claimId);
    setActionError(null);
    setActionMessage(null);
    try {
      await api.reviewClaim(claimId, decision, notesByClaim[claimId] || '');
      setActionMessage(
        decision === 'approved'
          ? 'Claim approved. Linked items marked Recovered and claimant notified.'
          : 'Claim rejected and claimant notified.'
      );
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to process claim decision.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleModerateReport = async (
    reportId: string,
    action: 'flag' | 'restore' | 'mark_recovered'
  ) => {
    setBusyId(reportId);
    setActionError(null);
    setActionMessage(null);
    try {
      await api.moderateReport(reportId, action, flagReasons[reportId]);
      setActionMessage(
        action === 'flag'
          ? 'Report flagged and hidden from the public feed.'
          : action === 'restore'
            ? 'Report restored to Open status.'
            : 'Report marked Recovered.'
      );
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Moderation update failed.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = claims.filter((c) => c.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-100">
            Campus Admin Triage Console
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Compare private ownership answers, approve or reject claims, moderate flagged reports, and track recovered items.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-[#0E172A] p-1 self-start">
          {[
            { id: 'claims' as const, label: `Claims (${pendingCount} pending)` },
            { id: 'reports' as const, label: `Reports (${reports.length})` },
            { id: 'matches' as const, label: `Matches (${matches.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-[#16223C] text-cyan-300'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
          {actionError}
        </div>
      )}
      {actionMessage && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
          {actionMessage}
        </div>
      )}

      {/* TAB 1: CLAIMS REVIEW */}
      {tab === 'claims' && (
        <div className="space-y-4">
          {claims.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0E172A] p-8 text-center text-sm text-slate-400">
              No ownership claims submitted yet.
            </div>
          ) : (
            claims.map((claim) => (
              <div
                key={claim.id}
                className="rounded-xl border border-slate-800/90 bg-[#0E172A] p-5 space-y-4"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <StatusLabel status={claim.status} />
                      <span className="text-slate-600">·</span>
                      <span className="font-mono-num text-slate-400">
                        {claim.id}
                      </span>
                      {claim.matchScore !== null && claim.matchScore !== undefined && (
                        <>
                          <span className="text-slate-600">·</span>
                          <span className="font-mono-num text-cyan-300">
                            Match {claim.matchScore}/100
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="mt-1 font-display text-lg font-semibold text-slate-100">
                      {claim.reportTitle || claim.reportId}
                    </h2>
                    <p className="text-xs text-slate-400">
                      Claimant: <span className="text-slate-200">{claim.claimantName}</span> ({claim.claimantContact})
                    </p>
                  </div>

                  {claim.matchId && (
                    <button
                      type="button"
                      onClick={() => onOpenMatch(claim.matchId!)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200 self-start whitespace-nowrap shrink-0"
                    >
                      <span>Inspect Match</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Private Verification Comparison */}
                <div className="grid grid-cols-1 gap-4 border-t border-slate-800/80 pt-4 md:grid-cols-2">
                  <div className="rounded-lg border border-slate-800 bg-[#070D1A] p-4 space-y-1.5">
                    <div className="text-xs font-semibold text-cyan-300">
                      Expected Private Answer (Original Report)
                    </div>
                    <p className="text-xs text-slate-400">
                      Prompt: {claim.verificationQuestion}
                    </p>
                    <p className="text-sm font-medium text-slate-100">
                      {claim.expectedVerificationAnswer || 'Not recorded'}
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#070D1A] p-4 space-y-1.5">
                    <div className="text-xs font-semibold text-amber-300">
                      Claimant&apos;s Verification Answer
                    </div>
                    <p className="text-sm font-medium text-slate-100">
                      {claim.verificationResponse}
                    </p>
                    {claim.notes && (
                      <p className="text-xs text-slate-400">
                        Proof note: {claim.notes}
                      </p>
                    )}
                  </div>
                </div>

                {claim.status === 'pending' ? (
                  <div className="flex flex-col gap-3 border-t border-slate-800/80 pt-4 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={notesByClaim[claim.id] || ''}
                      onChange={(e) =>
                        setNotesByClaim((prev) => ({
                          ...prev,
                          [claim.id]: e.target.value,
                        }))
                      }
                      placeholder="Optional pickup instructions or rejection reason..."
                      className="flex-1 rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === claim.id}
                        onClick={() => handleReviewClaim(claim.id, 'rejected')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-950/60 disabled:opacity-50 whitespace-nowrap"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Reject Claim</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === claim.id}
                        onClick={() => handleReviewClaim(claim.id, 'approved')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve &amp; Mark Recovered</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="border-t border-slate-800/80 pt-3 text-xs text-slate-400">
                    Reviewed by {claim.reviewedBy || 'Admin'}
                    {claim.reviewedAt ? ` on ${claim.reviewedAt.slice(0, 10)}` : ''}
                    {claim.adminNotes ? ` · Note: ${claim.adminNotes}` : ''}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: REPORTS MODERATION */}
      {tab === 'reports' && (
        <div className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#0E172A]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#0A1222] text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Type &amp; Item</th>
                  <th className="px-4 py-3 font-medium">Location &amp; Date</th>
                  <th className="px-4 py-3 font-medium">Reporter</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Moderation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {reports.map((report) => (
                  <tr key={report.id} className="hover:bg-slate-800/20">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-100">
                        {report.title}
                      </div>
                      <div className="text-slate-400">
                        {report.type.toUpperCase()} · {report.category}
                      </div>
                      {report.flagReason && (
                        <div className="mt-1 text-rose-300">
                          Flagged: {report.flagReason}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      <div>{report.location}</div>
                      <div className="font-mono-num text-slate-400">
                        {report.eventDate}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      <div>{report.reporterName}</div>
                      <div className="text-slate-400">{report.contactInfo}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusLabel status={report.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-2">
                        {report.status !== 'flagged' ? (
                          <>
                            <input
                              type="text"
                              value={flagReasons[report.id] || ''}
                              onChange={(e) =>
                                setFlagReasons((prev) => ({
                                  ...prev,
                                  [report.id]: e.target.value,
                                }))
                              }
                              placeholder="Flag reason..."
                              className="w-32 rounded border border-slate-700 bg-[#070D1A] px-2 py-1 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={busyId === report.id}
                              onClick={() => handleModerateReport(report.id, 'flag')}
                              className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-950/40 whitespace-nowrap"
                            >
                              <Flag className="h-3 w-3" />
                              <span>Flag</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === report.id}
                            onClick={() =>
                              handleModerateReport(report.id, 'restore')
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Restore</span>
                          </button>
                        )}
                        {report.status !== 'recovered' && (
                          <button
                            type="button"
                            disabled={busyId === report.id}
                            onClick={() =>
                              handleModerateReport(report.id, 'mark_recovered')
                            }
                            className="inline-flex items-center gap-1 rounded border border-emerald-500/40 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-950/40 whitespace-nowrap"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Mark Recovered</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: AI MATCHES QUEUE */}
      {tab === 'matches' && (
        <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800/90 bg-[#0E172A]">
          {matches.map((m) => (
            <div
              key={m.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono-num font-bold text-cyan-300">
                    {m.score}/100
                  </span>
                  <span className="text-slate-600">·</span>
                  <StatusLabel status={m.status} />
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-400">
                    {m.engine === 'gemini' ? 'Gemini AI' : 'Fallback Engine'}
                  </span>
                </div>
                <div className="font-display text-sm font-semibold text-slate-100">
                  {m.lostReport?.title} ↔ {m.foundReport?.title}
                </div>
                <p className="text-xs text-slate-400">{m.summary}</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenMatch(m.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 self-start sm:self-center whitespace-nowrap shrink-0"
              >
                <span>Open Match</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
