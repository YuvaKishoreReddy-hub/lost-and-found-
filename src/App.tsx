import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Compass,
  FolderSearch,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  PlusCircle,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { AdminView } from './components/AdminView';
import { AuthModal } from './components/AuthModal';
import { ItemPhoto } from './components/ItemPhoto';
import { MatchDetailView } from './components/MatchDetailView';
import { NotificationsView } from './components/NotificationsView';
import { ReportForm } from './components/ReportForm';
import { StatusLabel } from './components/StatusLabel';
import { ApiError, api, setAuthToken } from './lib/api';
import {
  CAMPUS_LOCATIONS,
  ITEM_CATEGORIES,
  type ClaimRecord,
  type DashboardStats,
  type MatchRecord,
  type NotificationRecord,
  type PublicUser,
  type Report,
  type ReportType,
  type UserRole,
} from './types';

type ActiveView =
  | 'overview'
  | 'feed'
  | 'matches'
  | 'match-detail'
  | 'report'
  | 'notifications'
  | 'admin';

export default function App() {
  const [view, setView] = useState<ActiveView>('overview');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [reportDefaultType, setReportDefaultType] = useState<ReportType>('lost');

  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean>(false);
  const [demoSwitchEnabled, setDemoSwitchEnabled] = useState<boolean>(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<
    'login' | 'register' | 'admin-passcode'
  >('login');

  const [stats, setStats] = useState<DashboardStats>({
    openLost: 0,
    openFound: 0,
    potentialMatches: 0,
    pendingClaims: 0,
    recoveredItems: 0,
    flaggedReports: 0,
  });
  const [reports, setReports] = useState<Report[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [loading, setLoading] = useState(true);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [matchingReportId, setMatchingReportId] = useState<string | null>(null);

  // Feed filters
  const [feedType, setFeedType] = useState<'all' | 'lost' | 'found'>('all');
  const [feedCategory, setFeedCategory] = useState<string>('all');
  const [feedLocation, setFeedLocation] = useState<string>('all');
  const [feedStatus, setFeedStatus] = useState<string>('all');
  const [feedSearch, setFeedSearch] = useState<string>('');
  const [matchFilter, setMatchFilter] = useState<string>('all');

  // Direct Claim Modal (for standalone found reports without an active match)
  const [claimTargetReport, setClaimTargetReport] = useState<Report | null>(null);
  const [directAnswer, setDirectAnswer] = useState('');
  const [directContact, setDirectContact] = useState('');
  const [directNotes, setDirectNotes] = useState('');
  const [directClaimError, setDirectClaimError] = useState<string | null>(null);
  const [directClaimBusy, setDirectClaimBusy] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  const fetchAllData = useCallback(async (userOverride?: PublicUser | null) => {
    try {
      setGlobalError(null);
      const activeUser =
        userOverride !== undefined ? userOverride : currentUser;

      const [healthRes, statsRes, reportsRes, matchesRes] = await Promise.all([
        api.health(),
        api.getStats(),
        api.listReports(),
        api.listMatches(),
      ]);

      setAiConfigured(healthRes.aiConfigured);
      setDemoSwitchEnabled(healthRes.demoSwitchEnabled);
      setStats(statsRes);
      setReports(reportsRes.reports);
      setMatches(matchesRes.matches);

      if (activeUser) {
        const [claimsRes, notifRes] = await Promise.all([
          api.listClaims(),
          api.listNotifications(),
        ]);
        setClaims(claimsRes.claims);
        setNotifications(notifRes.notifications);
        setUnreadCount(notifRes.unreadCount);
      } else {
        setClaims([]);
        setNotifications([]);
        setUnreadCount(0);
      }
    } catch (err) {
      setGlobalError(
        err instanceof ApiError ? err.message : 'Unable to load workspace data.'
      );
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  // Initialize workspace with Student Claimant demo session when allowed
  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const health = await api.health();
        if (!mounted) return;
        setAiConfigured(health.aiConfigured);
        setDemoSwitchEnabled(health.demoSwitchEnabled);

        if (health.demoSwitchEnabled) {
          const auth = await api.demoSwitch('user');
          if (!mounted) return;
          setAuthToken(auth.token);
          setCurrentUser(auth.user);
          await fetchAllData(auth.user);
        } else {
          await fetchAllData(null);
        }
      } catch {
        if (mounted) await fetchAllData(null);
      }
    }
    init();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuthenticated = async (token: string, user: PublicUser) => {
    setAuthToken(token);
    setCurrentUser(user);
    await fetchAllData(user);
    showToast(`Signed in as ${user.name}`);
  };

  const handleSwitchRole = async (role: UserRole) => {
    try {
      const res = await api.demoSwitch(role);
      setAuthToken(res.token);
      setCurrentUser(res.user);
      await fetchAllData(res.user);
      showToast(
        role === 'admin'
          ? 'Switched to Campus Safety Desk Admin'
          : 'Switched to Student Claimant (Maya Lin)'
      );
    } catch (err) {
      if (err instanceof ApiError && err.requiresPasscode) {
        setAuthModalMode('admin-passcode');
        setAuthModalOpen(true);
        return;
      }
      showToast(err instanceof ApiError ? err.message : 'Role switch failed.');
    }
  };

  const handleSignOut = async () => {
    setAuthToken(null);
    setCurrentUser(null);
    await fetchAllData(null);
    if (view === 'admin') setView('overview');
    showToast('Signed out of workspace');
  };

  const openMatchDetail = (matchId: string) => {
    setSelectedMatchId(matchId);
    setView('match-detail');
  };

  const openReportForm = (type: ReportType) => {
    setReportDefaultType(type);
    setView('report');
  };

  const handleRunReportMatch = async (report: Report) => {
    if (!currentUser) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }
    setMatchingReportId(report.id);
    try {
      const res = await api.runReportMatching(report.id);
      await fetchAllData();
      if (res.matches.length > 0) {
        showToast(
          `Found ${res.matches.length} potential match(es) for "${report.title}".`
        );
        openMatchDetail(res.matches[0].id);
      } else {
        showToast(`No matches scored >= 35/100 for "${report.title}" yet.`);
      }
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Matching check failed.'
      );
    } finally {
      setMatchingReportId(null);
    }
  };

  const handleDirectClaimSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }
    if (!claimTargetReport) return;

    setDirectClaimBusy(true);
    setDirectClaimError(null);
    try {
      await api.createClaim({
        matchId: null,
        reportId: claimTargetReport.id,
        claimantContact: directContact || currentUser.email,
        verificationResponse: directAnswer,
        notes: directNotes,
      });
      setClaimTargetReport(null);
      setDirectAnswer('');
      setDirectNotes('');
      await fetchAllData();
      showToast('Ownership claim submitted for administrator review.');
    } catch (err) {
      setDirectClaimError(
        err instanceof ApiError ? err.message : 'Failed to submit claim.'
      );
    } finally {
      setDirectClaimBusy(false);
    }
  };

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (feedType !== 'all' && r.type !== feedType) return false;
      if (feedCategory !== 'all' && r.category !== feedCategory) return false;
      if (feedLocation !== 'all' && r.location !== feedLocation) return false;
      if (feedStatus !== 'all' && r.status !== feedStatus) return false;
      if (feedSearch.trim()) {
        const q = feedSearch.toLowerCase();
        const hay =
          `${r.title} ${r.description} ${r.distinctiveFeatures} ${r.location} ${r.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, feedType, feedCategory, feedLocation, feedStatus, feedSearch]);

  const filteredMatches = useMemo(() => {
    return matches.filter((m) => {
      if (matchFilter !== 'all' && m.status !== matchFilter) return false;
      return true;
    });
  }, [matches, matchFilter]);

  const navItems: Array<{
    id: ActiveView;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', shortLabel: 'Home', icon: LayoutDashboard },
    { id: 'feed', label: 'Lost & Found Feed', shortLabel: 'Feed', icon: FolderSearch },
    { id: 'matches', label: 'AI Matches', shortLabel: 'Matches', icon: Sparkles, badge: stats.potentialMatches },
    { id: 'report', label: 'Report Item', shortLabel: 'Report', icon: PlusCircle },
    { id: 'notifications', label: 'Notifications', shortLabel: 'Alerts', icon: Bell, badge: unreadCount },
    { id: 'admin', label: 'Admin Console', shortLabel: 'Admin', icon: ShieldCheck, badge: currentUser?.role === 'admin' ? stats.pendingClaims : undefined },
  ];

  return (
    <div className="min-h-screen bg-[#070D1A] text-slate-100 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-slate-800/80 bg-[#0A1120]">
        <div className="flex h-16 items-center px-6 border-b border-slate-800/80">
          <button
            type="button"
            onClick={() => setView('overview')}
            className="font-display text-sm font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 text-left"
          >
            Lost &amp; Found Detective
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              view === item.id ||
              (item.id === 'matches' && view === 'match-detail');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`w-full flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#13203A] text-cyan-300'
                    : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="font-mono-num text-xs font-semibold text-cyan-300">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Account & Demo Role Switcher inside Sidebar */}
        <div className="border-t border-slate-800/80 p-4 space-y-3">
          {currentUser ? (
            <div className="space-y-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {currentUser.name}
                </div>
                <div className="text-xs text-slate-400 truncate">
                  {currentUser.role === 'admin'
                    ? 'Campus Admin Reviewer'
                    : 'Student Claimant'}{' '}
                  · {currentUser.email}
                </div>
              </div>

              {demoSwitchEnabled && (
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-800 bg-[#070D1A] p-1">
                  <button
                    type="button"
                    onClick={() => handleSwitchRole('user')}
                    className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      currentUser.role === 'user'
                        ? 'bg-[#16223C] text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Claimant
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchRole('admin')}
                    className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      currentUser.role === 'admin'
                        ? 'bg-[#16223C] text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Admin
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthModalMode('login');
                    setAuthModalOpen(true);
                  }}
                  className="text-xs text-slate-400 hover:text-cyan-300 whitespace-nowrap"
                >
                  Switch Account
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-300 whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAuthModalMode('login');
                setAuthModalOpen(true);
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Sign In / Register</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0 pb-20 md:pb-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 md:h-16 items-center justify-between gap-6 border-b border-slate-800/80 bg-[#070D1A]/95 px-4 sm:px-8 backdrop-blur">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setView('overview')}
              className="md:hidden font-display text-sm font-bold text-slate-100 whitespace-nowrap shrink-0"
            >
              Lost &amp; Found Detective
            </button>
            <span className="hidden md:inline text-sm font-medium text-slate-300 truncate">
              {view === 'overview'
                ? 'Campus Recovery Overview'
                : view === 'feed'
                  ? 'Lost & Found Registry'
                  : view === 'matches'
                    ? 'AI Potential Matches'
                    : view === 'match-detail'
                      ? 'Match Investigation & Verification'
                      : view === 'report'
                        ? 'New Item Intake'
                        : view === 'notifications'
                          ? 'Notifications & My Claims'
                          : 'Administrator Triage Console'}
            </span>
          </div>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-400">
            <button
              type="button"
              onClick={() => setView('overview')}
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                view === 'overview' ? 'text-cyan-300' : ''
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setView('feed')}
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                view === 'feed' ? 'text-cyan-300' : ''
              }`}
            >
              Registry
            </button>
            <button
              type="button"
              onClick={() => setView('matches')}
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                view === 'matches' || view === 'match-detail'
                  ? 'text-cyan-300'
                  : ''
              }`}
            >
              Matches
            </button>
            <button
              type="button"
              onClick={() => setView('notifications')}
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                view === 'notifications' ? 'text-cyan-300' : ''
              }`}
            >
              Alerts
            </button>
            <button
              type="button"
              onClick={() => setView('admin')}
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                view === 'admin' ? 'text-cyan-300' : ''
              }`}
            >
              Admin
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => openReportForm('lost')}
              className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0"
            >
              Report Item
            </button>
          </div>
        </header>

        {/* Mobile Role Strip */}
        <div className="md:hidden flex items-center justify-between gap-3 border-b border-slate-800/80 bg-[#0A1120] px-4 py-2 text-xs">
          {currentUser ? (
            <>
              <span className="text-slate-300 truncate">
                {currentUser.name} ({currentUser.role})
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {demoSwitchEnabled && (
                  <button
                    type="button"
                    onClick={() =>
                      handleSwitchRole(
                        currentUser.role === 'admin' ? 'user' : 'admin'
                      )
                    }
                    className="rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-cyan-300"
                  >
                    Switch to {currentUser.role === 'admin' ? 'Claimant' : 'Admin'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="text-slate-400 hover:text-rose-300"
                >
                  Sign Out
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAuthModalMode('login');
                setAuthModalOpen(true);
              }}
              className="text-cyan-300 font-medium"
            >
              Sign In / Register
            </button>
          )}
        </div>

        {/* Toast & Global Error */}
        {toast && (
          <div className="mx-4 mt-4 sm:mx-8 rounded-lg border border-cyan-500/40 bg-[#0E1B33] px-4 py-3 text-xs text-cyan-100 flex items-center justify-between gap-4">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-cyan-300 hover:text-white"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {globalError && (
          <div className="mx-4 mt-4 sm:mx-8 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{globalError}</span>
          </div>
        )}

        {/* Active View Content */}
        <main className="flex-1 px-4 py-6 sm:px-8 sm:py-8 max-w-[1240px] w-full mx-auto">
          {loading ? (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-24 animate-pulse rounded-xl border border-slate-800 bg-[#0E172A]"
                  />
                ))}
              </div>
              <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0E172A]" />
            </div>
          ) : (
            <motion.div
              key={view + (selectedMatchId || '')}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {/* OVERVIEW */}
              {view === 'overview' && (
                <div className="space-y-8">
                  <section className="rounded-xl border border-slate-800/90 bg-[#0E172A] p-6 sm:p-8">
                    <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                      <div className="max-w-2xl space-y-2.5">
                        <p className="text-xs font-medium text-cyan-300">
                          University Campus Recovery Network ·{' '}
                          {aiConfigured
                            ? 'Gemini Multimodal AI Active'
                            : 'Deterministic Fallback Matcher Active'}
                        </p>
                        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
                          Intelligent matching and verified return for campus belongings
                        </h1>
                        <p className="text-sm text-slate-300 leading-relaxed">
                          Report lost or found items with photos, inspect ranked potential matches with transparent reasoning, and protect ownership through private verification questions reviewed by campus staff.
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => openReportForm('lost')}
                          className="rounded-lg bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
                        >
                          Report Lost Item
                        </button>
                        <button
                          type="button"
                          onClick={() => openReportForm('found')}
                          className="rounded-lg border border-slate-700 bg-[#070D1A] px-4 py-2.5 text-xs font-semibold text-slate-100 hover:border-cyan-400/60 hover:text-cyan-200 whitespace-nowrap"
                        >
                          Report Found Item
                        </button>
                      </div>
                    </div>
                  </section>

                  {/* 4-Column KPI Strip */}
                  <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    {[
                      {
                        label: 'Open Lost Reports',
                        value: stats.openLost,
                        sub: 'Active searches',
                      },
                      {
                        label: 'Found Inventory',
                        value: stats.openFound,
                        sub: 'Logged on campus',
                      },
                      {
                        label: 'Potential Matches',
                        value: stats.potentialMatches,
                        sub: `${stats.pendingClaims} claims pending review`,
                      },
                      {
                        label: 'Items Recovered',
                        value: stats.recoveredItems,
                        sub: 'Verified & returned',
                      },
                    ].map((kpi) => (
                      <div
                        key={kpi.label}
                        className="rounded-xl border border-slate-800/90 bg-[#0E172A] p-5 space-y-1.5"
                      >
                        <div className="text-xs font-medium text-slate-400">
                          {kpi.label}
                        </div>
                        <div className="font-mono-num text-3xl font-bold text-slate-100">
                          {kpi.value}
                        </div>
                        <div className="text-xs text-slate-400">{kpi.sub}</div>
                      </div>
                    ))}
                  </section>

                  {/* Top Potential Matches */}
                  <section className="space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <h2 className="font-display text-lg font-semibold text-slate-100">
                          Ranked Potential Matches
                        </h2>
                        <p className="text-xs text-slate-400">
                          High match scores indicate likely pairs—human verification is always required before ownership is confirmed.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setView('matches')}
                        className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 whitespace-nowrap shrink-0"
                      >
                        <span>All Matches</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {matches.length === 0 ? (
                      <div className="rounded-xl border border-slate-800 bg-[#0E172A] p-8 text-center text-sm text-slate-400">
                        No potential matches generated yet. Submit a lost or found report to run automated matching.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                        {matches.slice(0, 3).map((m) => (
                          <div
                            key={m.id}
                            className="flex flex-col justify-between rounded-xl border border-slate-800/90 bg-[#0E172A] p-5 space-y-4"
                          >
                            <div className="space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <StatusLabel status={m.status} />
                                <span className="font-mono-num text-base font-bold text-cyan-300">
                                  {m.score}/100
                                </span>
                              </div>
                              <ItemPhoto
                                src={
                                  m.foundReport?.imageDataUrl ||
                                  m.lostReport?.imageDataUrl ||
                                  null
                                }
                                alt={m.foundReport?.title || 'Matched item'}
                                category={
                                  m.foundReport?.category ||
                                  m.lostReport?.category ||
                                  'Other'
                                }
                              />
                              <div>
                                <h3 className="font-display text-base font-semibold text-slate-100 line-clamp-1">
                                  {m.lostReport?.title}
                                </h3>
                                <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">
                                  Matched with: {m.foundReport?.title}
                                </p>
                              </div>
                              <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                                {m.summary}
                              </p>
                            </div>

                            <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                              <span className="text-xs text-slate-400">
                                {m.engine === 'gemini'
                                  ? 'Gemini AI'
                                  : 'Fallback Engine'}
                              </span>
                              <button
                                type="button"
                                onClick={() => openMatchDetail(m.id)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
                              >
                                <span>Inspect Match</span>
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Recent Registry Preview */}
                  <section className="space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <h2 className="font-display text-lg font-semibold text-slate-100">
                        Recent Campus Reports
                      </h2>
                      <button
                        type="button"
                        onClick={() => setView('feed')}
                        className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 whitespace-nowrap shrink-0"
                      >
                        <span>Browse Full Registry</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      {reports.slice(0, 4).map((r) => (
                        <div
                          key={r.id}
                          className="rounded-xl border border-slate-800/90 bg-[#0E172A] p-4 space-y-3 flex flex-col justify-between"
                        >
                          <div className="space-y-3">
                            <ItemPhoto
                              src={r.imageDataUrl}
                              alt={r.title}
                              category={r.category}
                            />
                            <div>
                              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                                <span
                                  className={
                                    r.type === 'lost'
                                      ? 'font-semibold text-amber-300'
                                      : 'font-semibold text-cyan-300'
                                  }
                                >
                                  {r.type === 'lost' ? 'Lost' : 'Found'}
                                </span>
                                <span className="font-mono-num">{r.eventDate}</span>
                              </div>
                              <h3 className="mt-1 font-display text-sm font-semibold text-slate-100 line-clamp-1">
                                {r.title}
                              </h3>
                              <p className="mt-0.5 text-xs text-slate-400 truncate">
                                {r.category} · {r.location}
                              </p>
                            </div>
                          </div>

                          <div className="border-t border-slate-800/80 pt-2.5 flex items-center justify-between gap-2">
                            <StatusLabel status={r.status} />
                            <button
                              type="button"
                              onClick={() => setView('feed')}
                              className="text-xs font-medium text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
                            >
                              Details
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              )}

              {/* LOST & FOUND REGISTRY FEED */}
              {view === 'feed' && (
                <div className="space-y-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <h1 className="font-display text-2xl font-bold text-slate-100">
                        Lost &amp; Found Registry
                      </h1>
                      <p className="mt-1 text-sm text-slate-400">
                        Search campus reports, trigger AI matching on open items, or submit ownership verification on found belongings.
                      </p>
                    </div>

                    <div className="inline-flex rounded-lg border border-slate-800 bg-[#0E172A] p-1 self-start">
                      {[
                        { id: 'all' as const, label: 'All Reports' },
                        { id: 'lost' as const, label: 'Lost' },
                        { id: 'found' as const, label: 'Found' },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFeedType(tab.id)}
                          className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            feedType === tab.id
                              ? 'bg-[#16223C] text-cyan-300'
                              : 'text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Filter Bar */}
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800/90 bg-[#0E172A] p-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        value={feedSearch}
                        onChange={(e) => setFeedSearch(e.target.value)}
                        placeholder="Search item, brand, features..."
                        className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                      />
                    </div>

                    <select
                      value={feedCategory}
                      onChange={(e) => setFeedCategory(e.target.value)}
                      className="rounded-lg border border-slate-700/80 bg-[#070D1A] px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                    >
                      <option value="all">All Categories</option>
                      {ITEM_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>

                    <select
                      value={feedLocation}
                      onChange={(e) => setFeedLocation(e.target.value)}
                      className="rounded-lg border border-slate-700/80 bg-[#070D1A] px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                    >
                      <option value="all">All Campus Locations</option>
                      {CAMPUS_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>

                    <select
                      value={feedStatus}
                      onChange={(e) => setFeedStatus(e.target.value)}
                      className="rounded-lg border border-slate-700/80 bg-[#070D1A] px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                    >
                      <option value="all">All Statuses</option>
                      <option value="open">Open Case</option>
                      <option value="matched">Potential Match</option>
                      <option value="recovered">Recovered</option>
                    </select>
                  </div>

                  {filteredReports.length === 0 ? (
                    <div className="rounded-xl border border-slate-800 bg-[#0E172A] p-10 text-center space-y-3">
                      <Compass className="mx-auto h-8 w-8 text-slate-500" />
                      <p className="text-sm text-slate-300">
                        No campus reports match your current filters.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setFeedType('all');
                          setFeedCategory('all');
                          setFeedLocation('all');
                          setFeedStatus('all');
                          setFeedSearch('');
                        }}
                        className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                      >
                        Reset Filters
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                      {filteredReports.map((report) => {
                        const linkedMatch = matches.find(
                          (m) =>
                            m.lostReportId === report.id ||
                            m.foundReportId === report.id
                        );
                        return (
                          <div
                            key={report.id}
                            className="flex flex-col justify-between rounded-xl border border-slate-800/90 bg-[#0E172A] p-5 space-y-4"
                          >
                            <div className="space-y-3">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span
                                  className={
                                    report.type === 'lost'
                                      ? 'font-semibold text-amber-300'
                                      : 'font-semibold text-cyan-300'
                                  }
                                >
                                  {report.type === 'lost'
                                    ? 'Lost Report'
                                    : 'Found Report'}
                                </span>
                                <StatusLabel status={report.status} />
                              </div>

                              <ItemPhoto
                                src={report.imageDataUrl}
                                alt={report.title}
                                category={report.category}
                              />

                              <div>
                                <h2 className="font-display text-base font-semibold text-slate-100">
                                  {report.title}
                                </h2>
                                <p className="mt-1 text-xs text-slate-400">
                                  {report.category} · {report.location} ·{' '}
                                  <span className="font-mono-num">
                                    {report.eventDate}
                                  </span>
                                </p>
                              </div>

                              <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">
                                {report.description}
                              </p>

                              {report.distinctiveFeatures && (
                                <p className="text-xs text-slate-400 line-clamp-1">
                                  Features: {report.distinctiveFeatures}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                              {linkedMatch ? (
                                <button
                                  type="button"
                                  onClick={() => openMatchDetail(linkedMatch.id)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
                                >
                                  <Sparkles className="h-3.5 w-3.5" />
                                  <span>
                                    View Match ({linkedMatch.score}/100)
                                  </span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={
                                    matchingReportId === report.id ||
                                    report.status === 'recovered'
                                  }
                                  onClick={() => handleRunReportMatch(report)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-950/30 disabled:opacity-40 whitespace-nowrap"
                                >
                                  <Sparkles className="h-3.5 w-3.5" />
                                  <span>
                                    {matchingReportId === report.id
                                      ? 'Matching...'
                                      : 'Run AI Match'}
                                  </span>
                                </button>
                              )}

                              {report.type === 'found' &&
                                report.status !== 'recovered' &&
                                report.status !== 'flagged' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (linkedMatch) {
                                        openMatchDetail(linkedMatch.id);
                                      } else {
                                        if (!currentUser) {
                                          setAuthModalMode('login');
                                          setAuthModalOpen(true);
                                          return;
                                        }
                                        setDirectContact(currentUser.email);
                                        setClaimTargetReport(report);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 hover:bg-slate-800 whitespace-nowrap"
                                  >
                                    <UserCheck className="h-3.5 w-3.5" />
                                    <span>Claim Item</span>
                                  </button>
                                )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* AI MATCHES LIST */}
              {view === 'matches' && (
                <div className="space-y-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                      <h1 className="font-display text-2xl font-bold text-slate-100">
                        AI Ranked Potential Matches
                      </h1>
                      <p className="mt-1 text-sm text-slate-400">
                        Pairs ranked 0–100 by semantic description, category, photo comparison, and campus proximity.
                      </p>
                    </div>

                    <div className="inline-flex rounded-lg border border-slate-800 bg-[#0E172A] p-1 self-start">
                      {[
                        { id: 'all', label: 'All' },
                        { id: 'potential', label: 'Potential' },
                        { id: 'claimed', label: 'Claimed' },
                        { id: 'confirmed', label: 'Confirmed' },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setMatchFilter(t.id)}
                          className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            matchFilter === t.id
                              ? 'bg-[#16223C] text-cyan-300'
                              : 'text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredMatches.length === 0 ? (
                    <div className="rounded-xl border border-slate-800 bg-[#0E172A] p-10 text-center space-y-3">
                      <Sparkles className="mx-auto h-8 w-8 text-slate-500" />
                      <p className="text-sm text-slate-300">
                        No matches found for this filter.
                      </p>
                      <button
                        type="button"
                        onClick={() => setView('report')}
                        className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                      >
                        Report Lost or Found Item
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {filteredMatches.map((m) => (
                        <div
                          key={m.id}
                          className="rounded-xl border border-slate-800/90 bg-[#0E172A] p-5 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between"
                        >
                          <div className="flex flex-col sm:flex-row gap-4 min-w-0 flex-1">
                            <div className="w-full sm:w-44 shrink-0">
                              <ItemPhoto
                                src={
                                  m.foundReport?.imageDataUrl ||
                                  m.lostReport?.imageDataUrl ||
                                  null
                                }
                                alt={m.foundReport?.title || 'Match item'}
                                category={
                                  m.foundReport?.category ||
                                  m.lostReport?.category ||
                                  'Other'
                                }
                              />
                            </div>

                            <div className="space-y-2 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <StatusLabel status={m.status} />
                                <span className="text-slate-600">·</span>
                                <span className="text-slate-400">
                                  {m.engine === 'gemini'
                                    ? 'Gemini Multimodal AI'
                                    : 'Deterministic Fallback'}
                                </span>
                                <span className="text-slate-600">·</span>
                                <span className="text-slate-400">
                                  {m.lostReport?.location}
                                </span>
                              </div>

                              <h2 className="font-display text-lg font-semibold text-slate-100">
                                {m.lostReport?.title} ↔ {m.foundReport?.title}
                              </h2>
                              <p className="text-xs text-slate-300 leading-relaxed">
                                {m.summary}
                              </p>

                              {m.reasons.length > 0 && (
                                <p className="text-xs text-slate-400">
                                  Key signal: {m.reasons[0]}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between lg:flex-col lg:items-end gap-4 shrink-0 border-t border-slate-800/80 pt-4 lg:border-t-0 lg:pt-0">
                            <div className="lg:text-right">
                              <div className="text-xs text-slate-400">
                                Match Score
                              </div>
                              <div className="font-mono-num text-2xl font-bold text-cyan-300">
                                {m.score}
                                <span className="text-sm font-normal text-slate-500">
                                  /100
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openMatchDetail(m.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
                            >
                              <span>Open Match Details</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* MATCH DETAILS PAGE */}
              {view === 'match-detail' && selectedMatchId && (
                <MatchDetailView
                  matchId={selectedMatchId}
                  currentUser={currentUser}
                  onBack={() => setView('matches')}
                  onRequireAuth={() => {
                    setAuthModalMode('login');
                    setAuthModalOpen(true);
                  }}
                  onDataUpdated={() => {
                    fetchAllData();
                  }}
                />
              )}

              {/* REPORT LOST / FOUND FORM */}
              {view === 'report' && (
                <ReportForm
                  currentUser={currentUser}
                  defaultType={reportDefaultType}
                  onRequireAuth={() => {
                    setAuthModalMode('login');
                    setAuthModalOpen(true);
                  }}
                  onReportCreated={() => {
                    fetchAllData();
                  }}
                  onOpenMatch={(matchId) => openMatchDetail(matchId)}
                />
              )}

              {/* NOTIFICATIONS & MY CLAIMS */}
              {view === 'notifications' && (
                <NotificationsView
                  currentUser={currentUser}
                  notifications={notifications}
                  myClaims={claims}
                  onMarkRead={async (id) => {
                    await api.markNotificationRead(id);
                    await fetchAllData();
                  }}
                  onMarkAllRead={async () => {
                    await api.markAllNotificationsRead();
                    await fetchAllData();
                  }}
                  onOpenMatch={(matchId) => openMatchDetail(matchId)}
                  onRequireAuth={() => {
                    setAuthModalMode('login');
                    setAuthModalOpen(true);
                  }}
                />
              )}

              {/* ADMIN DASHBOARD */}
              {view === 'admin' && (
                <AdminView
                  currentUser={currentUser}
                  claims={claims}
                  reports={reports}
                  matches={matches}
                  onSwitchToAdmin={() => handleSwitchRole('admin')}
                  onOpenMatch={(matchId) => openMatchDetail(matchId)}
                  onRefresh={() => fetchAllData()}
                />
              )}
            </motion.div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation (height <= 56px, well within 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 flex h-14 items-center justify-around border-t border-slate-800 bg-[#0A1120]/95 backdrop-blur px-1"
      >
        {navItems.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const active =
            view === item.id ||
            (item.id === 'matches' && view === 'match-detail');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 px-2 py-1 min-w-[52px] min-h-[44px] text-[11px] font-medium ${
                active ? 'text-cyan-300' : 'text-slate-400'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{item.shortLabel}</span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="absolute top-1 right-2 font-mono-num text-[10px] font-bold text-cyan-300">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setView('admin')}
          className={`flex flex-col items-center justify-center gap-0.5 px-2 py-1 min-w-[52px] min-h-[44px] text-[11px] font-medium ${
            view === 'admin' ? 'text-cyan-300' : 'text-slate-400'
          }`}
        >
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          <span>Admin</span>
        </button>
      </nav>

      {/* Direct Claim Modal (for standalone found reports) */}
      {claimTargetReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#0E172A] p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-100">
                  Verify Ownership: {claimTargetReport.title}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {claimTargetReport.category} · {claimTargetReport.location}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClaimTargetReport(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                aria-label="Close claim dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#070D1A] p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-cyan-300">
                <Lock className="h-3.5 w-3.5" />
                <span>Private Verification Question</span>
              </div>
              <p className="mt-1 text-sm text-slate-100">
                {claimTargetReport.verificationQuestion}
              </p>
            </div>

            <form onSubmit={handleDirectClaimSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Your Private Answer *
                </label>
                <textarea
                  required
                  minLength={3}
                  rows={3}
                  value={directAnswer}
                  onChange={(e) => setDirectAnswer(e.target.value)}
                  placeholder="Enter distinctive details not shown publicly..."
                  className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Contact Information *
                </label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={directContact}
                  onChange={(e) => setDirectContact(e.target.value)}
                  className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Additional Notes (Optional)
                </label>
                <input
                  type="text"
                  value={directNotes}
                  onChange={(e) => setDirectNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              {directClaimError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2 text-xs text-rose-200">
                  {directClaimError}
                </div>
              )}

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setClaimTargetReport(null)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={directClaimBusy}
                  className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {directClaimBusy ? 'Submitting...' : 'Submit Claim'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
