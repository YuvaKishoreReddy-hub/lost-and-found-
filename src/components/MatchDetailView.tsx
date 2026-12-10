import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { ClaimRecord, MatchRecord, PublicUser } from '../types';
import { ItemPhoto } from './ItemPhoto';
import { StatusLabel } from './StatusLabel';

interface MatchDetailViewProps {
  matchId: string;
  currentUser: PublicUser | null;
  onBack: () => void;
  onRequireAuth: () => void;
  onDataUpdated: () => void;
}

export const MatchDetailView: React.FC<MatchDetailViewProps> = ({
  matchId,
  currentUser,
  onBack,
  onRequireAuth,
  onDataUpdated,
}) => {
  const [match, setMatch] = useState<MatchRecord | null>(null);
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [rematching, setRematching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [verificationResponse, setVerificationResponse] = useState('');
  const [claimantContact, setClaimantContact] = useState(
    currentUser?.email || ''
  );
  const [notes, setNotes] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimSuccess, setClaimSuccess] = useState<string | null>(null);

  const loadMatch = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getMatch(matchId);
      setMatch(res.match);
      setClaims(res.claims);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to load match details.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMatch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, currentUser?.id, currentUser?.role]);

  useEffect(() => {
    if (currentUser?.email && !claimantContact) {
      setClaimantContact(currentUser.email);
    }
  }, [currentUser?.email, claimantContact]);

  const handleRematch = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!match) return;
    setRematching(true);
    setError(null);
    try {
      const res = await api.rematch(match.id);
      setMatch(res.match);
      onDataUpdated();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to re-evaluate match.'
      );
    } finally {
      setRematching(false);
    }
  };

  const handleClaimSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!match?.foundReport) return;

    setClaimError(null);
    setClaimSuccess(null);
    setSubmittingClaim(true);
    try {
      const res = await api.createClaim({
        matchId: match.id,
        reportId: match.foundReport.id,
        claimantContact,
        verificationResponse,
        notes,
      });
      setClaimSuccess(
        'Ownership verification submitted. An administrator will review your private answer before confirming recovery.'
      );
      setVerificationResponse('');
      setNotes('');
      setClaims((prev) => [res.claim, ...prev]);
      await loadMatch();
      onDataUpdated();
    } catch (err) {
      setClaimError(
        err instanceof ApiError ? err.message : 'Could not submit claim.'
      );
    } finally {
      setSubmittingClaim(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-44 animate-pulse rounded-lg bg-slate-800/70" />
        <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0E172A]" />
      </div>
    );
  }

  if (error || !match) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0E172A] p-8 text-center">
        <p className="text-sm text-rose-300">{error || 'Match not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Matches</span>
        </button>
      </div>
    );
  }

  const targetReport = match.foundReport || match.lostReport;
  const userPendingClaim = claims.find(
    (c) => c.claimantId === currentUser?.id && c.status === 'pending'
  );
  const canSubmitClaim =
    match.status !== 'confirmed' &&
    targetReport?.status !== 'recovered' &&
    targetReport?.status !== 'flagged' &&
    !userPendingClaim;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0E172A] px-3.5 py-2 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-slate-100 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Matches</span>
        </button>

        <button
          type="button"
          onClick={handleRematch}
          disabled={rematching}
          className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-[#0E172A] px-3.5 py-2 text-xs font-medium text-cyan-300 hover:bg-cyan-950/40 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${rematching ? 'animate-spin' : ''}`} />
          <span>{rematching ? 'Analyzing...' : 'Re-evaluate Match'}</span>
        </button>
      </div>

      {/* Match Header & Provenance */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0E172A] p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl">
            <StatusLabel status={match.status} />
            <h1 className="font-display text-2xl font-bold text-slate-100">
              {match.lostReport?.title || 'Lost Item'} ↔{' '}
              {match.foundReport?.title || 'Found Item'}
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              {match.summary}
            </p>
          </div>

          <div className="flex items-center gap-5 rounded-xl border border-slate-800 bg-[#070D1A] px-5 py-4 shrink-0">
            <div>
              <div className="text-xs text-slate-400">Match Score</div>
              <div className="font-mono-num text-3xl font-bold text-cyan-300">
                {match.score}
                <span className="text-base font-normal text-slate-500">/100</span>
              </div>
            </div>
            <div className="h-10 w-px bg-slate-800" />
            <div className="text-xs space-y-1">
              <div className="text-slate-400">Verification Rule</div>
              <div className="font-medium text-slate-200">
                {match.status === 'confirmed'
                  ? 'Admin Confirmed'
                  : 'Admin Review Required'}
              </div>
            </div>
          </div>
        </div>

        {/* Engine Provenance Notice */}
        <div className="mt-5 flex flex-col gap-2 border-t border-slate-800/80 pt-4 sm:flex-row sm:items-center sm:justify-between text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            {match.engine === 'gemini' ? (
              <>
                <Cpu className="h-4 w-4 text-cyan-400 shrink-0" />
                <span>
                  Evaluated by <strong className="text-cyan-300">Gemini Multimodal AI</strong>{' '}
                  (text, metadata &amp; visual inspection)
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  Evaluated by <strong className="text-amber-300">Deterministic Fallback Engine</strong>
                  {match.fallbackReason ? ` — ${match.fallbackReason}` : ''}
                </span>
              </>
            )}
          </div>
          <span className="font-mono-num text-slate-500">
            Case {match.id}
          </span>
        </div>

        {/* Score Breakdown + Reasoning */}
        <div className="mt-6 grid grid-cols-1 gap-6 border-t border-slate-800/80 pt-6 lg:grid-cols-2">
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Component Score Breakdown
            </h2>
            {[
              { label: 'Category Alignment', value: match.breakdown.categoryScore },
              {
                label: 'Description & Features',
                value: match.breakdown.descriptionScore,
              },
              {
                label: match.breakdown.visualAnalyzed
                  ? 'Photo Visual Comparison (AI)'
                  : 'Photo Visual Comparison (Not AI-Analyzed)',
                value: match.breakdown.visualScore,
              },
              {
                label: 'Campus Location & Date Proximity',
                value: match.breakdown.locationTimeScore,
              },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">{row.label}</span>
                  <span className="font-mono-num font-semibold text-slate-100">
                    {row.value}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-cyan-400 transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, row.value))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Evidence &amp; Match Reasoning
            </h2>
            <ul className="space-y-2">
              {match.reasons.map((reason, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-sm text-slate-300 leading-relaxed"
                >
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Side-by-Side Comparison */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {[
          { label: 'Lost Item Report', report: match.lostReport },
          { label: 'Found Item Report', report: match.foundReport },
        ].map(({ label, report }) => (
          <div
            key={label}
            className="rounded-xl border border-slate-800/90 bg-[#0E172A] p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-cyan-300">{label}</span>
              {report && <StatusLabel status={report.status} />}
            </div>

            {report ? (
              <>
                <ItemPhoto
                  src={report.imageDataUrl}
                  alt={report.title}
                  category={report.category}
                />
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-100">
                    {report.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    {report.category} · {report.location} ·{' '}
                    <span className="font-mono-num">{report.eventDate}</span>
                  </p>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {report.description}
                </p>
                {report.distinctiveFeatures && (
                  <div className="border-t border-slate-800/80 pt-3 text-xs text-slate-400">
                    <span className="font-medium text-slate-300">
                      Distinctive features:{' '}
                    </span>
                    {report.distinctiveFeatures}
                  </div>
                )}
                <div className="text-xs text-slate-500">
                  Reported by {report.reporterName}
                  {report.contactInfo ? ` · ${report.contactInfo}` : ' · Contact protected'}
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-400">Report unavailable.</p>
            )}
          </div>
        ))}
      </div>

      {/* Ownership Verification & Claim Section */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0E172A] p-6 space-y-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-cyan-400" />
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-100">
              Ownership Verification &amp; Claim Submission
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              A high AI score never confirms ownership automatically. Answer the hidden verification prompt below; your response is visible only to you and Campus Administrators.
            </p>
          </div>
        </div>

        {claims.length > 0 && (
          <div className="space-y-3 border-t border-slate-800/80 pt-4">
            <h3 className="text-xs font-semibold text-slate-300">
              Your Verification Submissions for This Match
            </h3>
            {claims.map((c) => (
              <div
                key={c.id}
                className="rounded-lg border border-slate-800 bg-[#070D1A] p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-200">
                    Claim {c.id} · Submitted{' '}
                    <span className="font-mono-num">
                      {c.createdAt.slice(0, 10)}
                    </span>
                  </span>
                  <StatusLabel status={c.status} />
                </div>
                <p className="text-xs text-slate-300">
                  <span className="text-slate-400">Your private answer: </span>
                  {c.verificationResponse}
                </p>
                {c.adminNotes && (
                  <p className="text-xs text-cyan-200">
                    <span className="text-slate-400">Admin note: </span>
                    {c.adminNotes}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {match.status === 'confirmed' || targetReport?.status === 'recovered' ? (
          <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 text-sm text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Ownership has been verified by an administrator and this item is marked Recovered.
            </span>
          </div>
        ) : !canSubmitClaim ? (
          <div className="rounded-lg border border-slate-800 bg-[#070D1A] px-4 py-3 text-xs text-slate-300">
            You already have a pending verification claim under administrator review for this item.
          </div>
        ) : (
          <form onSubmit={handleClaimSubmit} className="space-y-4 border-t border-slate-800/80 pt-4">
            <div className="rounded-lg border border-slate-800 bg-[#070D1A] p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-cyan-300">
                <Lock className="h-3.5 w-3.5" />
                <span>Private Verification Prompt</span>
              </div>
              <p className="mt-1.5 text-sm font-medium text-slate-100">
                {targetReport?.verificationQuestion}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Your Private Answer *
              </label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={verificationResponse}
                onChange={(e) => setVerificationResponse(e.target.value)}
                placeholder="Provide exact serial digits, sticker details, contents, or markings not shown publicly..."
                className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Pickup Contact Info *
                </label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={claimantContact}
                  onChange={(e) => setClaimantContact(e.target.value)}
                  placeholder="Email or campus phone"
                  className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Additional Proof Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Can present receipt or paired device at pickup"
                  className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>

            {claimError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-2.5 text-xs text-rose-200">
                {claimError}
              </div>
            )}
            {claimSuccess && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200">
                {claimSuccess}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submittingClaim}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {submittingClaim
                    ? 'Submitting Claim...'
                    : 'Submit Ownership Claim for Review'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
