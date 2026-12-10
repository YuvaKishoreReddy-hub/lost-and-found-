import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import {
  DetectiveDatabase,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './db.ts';
import {
  evaluateReportPair,
  isGeminiConfigured,
  type PairMatchEvaluation,
} from './matcher.ts';
import type { PublicUser, Report } from '../src/types.ts';

interface AuthenticatedRequest extends Request {
  user?: PublicUser | null;
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB

export function validateImageDataUrl(
  value: unknown
): { valid: true; dataUrl: string | null } | { valid: false; error: string } {
  if (value === null || value === undefined || value === '') {
    return { valid: true, dataUrl: null };
  }
  if (typeof value !== 'string') {
    return { valid: false, error: 'Image must be a base64 data URL string.' };
  }
  const match = value.match(
    /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/
  );
  if (!match) {
    return {
      valid: false,
      error: 'Only PNG, JPEG, and WebP images are allowed.',
    };
  }
  const base64Body = match[2];
  const approxBytes = Math.floor((base64Body.length * 3) / 4);
  if (approxBytes > MAX_IMAGE_BYTES) {
    return {
      valid: false,
      error: 'Uploaded image exceeds the 4 MB size limit.',
    };
  }
  return { valid: true, dataUrl: value };
}

export interface CreateAppOptions {
  dbPath?: string;
  forceFallbackMatcher?: boolean;
  pairEvaluator?: (lost: Report, found: Report) => Promise<PairMatchEvaluation>;
}

export function createApp(options: CreateAppOptions = {}) {
  const db = new DetectiveDatabase(options.dbPath);
  const app = express();

  app.use(express.json({ limit: '6mb' }));

  // Attach authenticated user if Bearer token is valid
  app.use((req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const payload = verifySessionToken(token);
      if (payload) {
        req.user = db.getUserById(payload.userId);
      }
    }
    next();
  });

  const requireAuth = (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    next();
  };

  const requireAdmin = (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role !== 'admin') {
      res
        .status(403)
        .json({ error: 'Administrator privileges required for this action.' });
      return;
    }
    next();
  };

  const evaluatePair = async (lost: Report, found: Report) => {
    if (options.pairEvaluator) {
      return options.pairEvaluator(lost, found);
    }
    return evaluateReportPair(lost, found, {
      forceFallback: options.forceFallbackMatcher,
    });
  };

  async function runMatchingForReport(report: Report) {
    const candidates = db.getOppositeOpenReports(report.type);
    // Prioritize same-category candidates first, cap to 6 for fast interactive response
    const sortedCandidates = [...candidates]
      .sort((a, b) => {
        const aSameCat = a.category === report.category ? 1 : 0;
        const bSameCat = b.category === report.category ? 1 : 0;
        if (aSameCat !== bSameCat) return bSameCat - aSameCat;
        return b.createdAt.localeCompare(a.createdAt);
      })
      .slice(0, 6);

    const createdMatches = [];
    for (const candidate of sortedCandidates) {
      const lost = report.type === 'lost' ? report : candidate;
      const found = report.type === 'found' ? report : candidate;
      const evaluation = await evaluatePair(lost, found);
      if (evaluation.score >= 35) {
        const match = db.upsertMatch({
          lostReportId: lost.id,
          foundReportId: found.id,
          score: evaluation.score,
          summary: evaluation.summary,
          reasons: evaluation.reasons,
          breakdown: evaluation.breakdown,
          engine: evaluation.engine,
          fallbackReason: evaluation.fallbackReason,
        });
        createdMatches.push(match);

        if (evaluation.score >= 55) {
          db.createNotification({
            userId: lost.reporterId,
            title: `Potential match detected (${evaluation.score}/100)`,
            message: `Found report "${found.title}" (${found.location}) may match your lost "${lost.title}". Open match details to review and submit ownership verification.`,
            type: 'match_found',
            relatedMatchId: match.id,
            relatedReportId: lost.id,
          });
          if (found.reporterId !== lost.reporterId) {
            db.createNotification({
              userId: found.reporterId,
              title: `Potential owner report (${evaluation.score}/100)`,
              message: `Lost report "${lost.title}" matches your found item "${found.title}".`,
              type: 'match_found',
              relatedMatchId: match.id,
              relatedReportId: found.id,
            });
          }
        }
      }
    }
    return createdMatches;
  }

  // Health & config status (never exposes secrets)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      aiConfigured: isGeminiConfigured(),
      demoSwitchEnabled: process.env.ALLOW_DEMO_SWITCH !== 'false',
      timestamp: new Date().toISOString(),
    });
  });

  // Auth routes
  app.post('/api/auth/register', (req: Request, res: Response) => {
    const { name, email, password } = req.body ?? {};
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters.' });
      return;
    }
    if (
      typeof email !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    ) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const existing = db.getUserByEmail(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const user = db.createUser(name, email, password, 'user');
    const token = signSessionToken(user);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const stored = db.getUserByEmail(email);
    if (!stored || !verifyPassword(password, stored.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user: PublicUser = {
      id: stored.id,
      name: stored.name,
      email: stored.email,
      role: stored.role,
      createdAt: stored.createdAt,
    };
    const token = signSessionToken(user);
    res.json({ token, user });
  });

  app.post('/api/auth/demo-switch', (req: Request, res: Response) => {
    if (process.env.ALLOW_DEMO_SWITCH === 'false') {
      res.status(403).json({
        error: 'Demo role switching is disabled in this environment. Please sign in.',
      });
      return;
    }
    const { role, adminPasscode } = req.body ?? {};
    if (role !== 'user' && role !== 'admin') {
      res.status(400).json({ error: 'Role must be "user" or "admin".' });
      return;
    }

    if (role === 'admin' && process.env.ADMIN_PASSCODE?.trim()) {
      const expected = process.env.ADMIN_PASSCODE.trim();
      const provided = typeof adminPasscode === 'string' ? adminPasscode.trim() : '';
      if (
        !provided ||
        provided.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
      ) {
        res.status(403).json({
          error: 'Valid administrator passcode required to switch to Campus Admin.',
          requiresPasscode: true,
        });
        return;
      }
    }

    const targetEmail =
      role === 'admin' ? 'admin@campus.edu' : 'student@campus.edu';
    const stored = db.getUserByEmail(targetEmail);
    if (!stored) {
      res.status(404).json({ error: 'Demo account unavailable.' });
      return;
    }
    const user: PublicUser = {
      id: stored.id,
      name: stored.name,
      email: stored.email,
      role: stored.role,
      createdAt: stored.createdAt,
    };
    const token = signSessionToken(user);
    res.json({ token, user });
  });

  app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    res.json({ user: req.user });
  });

  // Dashboard stats
  app.get('/api/stats', (_req: Request, res: Response) => {
    res.json(db.getStats());
  });

  // Reports endpoints
  app.get('/api/reports', (req: AuthenticatedRequest, res: Response) => {
    const reports = db.listReports(
      {
        type: typeof req.query.type === 'string' ? req.query.type : undefined,
        category:
          typeof req.query.category === 'string' ? req.query.category : undefined,
        status:
          typeof req.query.status === 'string' ? req.query.status : undefined,
        location:
          typeof req.query.location === 'string' ? req.query.location : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        includeFlagged: req.user?.role === 'admin',
      },
      req.user
    );
    res.json({ reports });
  });

  app.get('/api/reports/:id', (req: AuthenticatedRequest, res: Response) => {
    const report = db.getReportById(req.params.id, { includeSecrets: true });
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const canSeePrivate =
      req.user?.role === 'admin' || req.user?.id === report.reporterId;
    if (!canSeePrivate) {
      delete report.verificationAnswer;
      delete report.contactInfo;
    }
    const matches = db.listMatches({ reportId: report.id }, req.user);
    res.json({ report, matches });
  });

  app.post('/api/reports', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const {
        type,
        title,
        description,
        category,
        location,
        eventDate,
        imageDataUrl,
        distinctiveFeatures,
        verificationQuestion,
        verificationAnswer,
        contactInfo,
      } = req.body ?? {};

      if (type !== 'lost' && type !== 'found') {
        res.status(400).json({ error: 'Report type must be "lost" or "found".' });
        return;
      }
      if (typeof title !== 'string' || title.trim().length < 3 || title.trim().length > 120) {
        res.status(400).json({ error: 'Item name must be between 3 and 120 characters.' });
        return;
      }
      if (
        typeof description !== 'string' ||
        description.trim().length < 10 ||
        description.trim().length > 2000
      ) {
        res.status(400).json({
          error: 'Detailed description must be between 10 and 2000 characters.',
        });
        return;
      }
      if (typeof category !== 'string' || category.trim().length < 2) {
        res.status(400).json({ error: 'Please select a valid item category.' });
        return;
      }
      if (typeof location !== 'string' || location.trim().length < 2) {
        res.status(400).json({ error: 'Please provide the campus location.' });
        return;
      }
      if (typeof eventDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate.trim())) {
        res.status(400).json({ error: 'Please provide a valid date (YYYY-MM-DD).' });
        return;
      }
      if (typeof contactInfo !== 'string' || contactInfo.trim().length < 4) {
        res.status(400).json({ error: 'Contact information is required.' });
        return;
      }
      if (
        typeof verificationQuestion !== 'string' ||
        verificationQuestion.trim().length < 6
      ) {
        res.status(400).json({
          error: 'Please provide a private verification question (at least 6 characters).',
        });
        return;
      }
      if (
        typeof verificationAnswer !== 'string' ||
        verificationAnswer.trim().length < 2
      ) {
        res.status(400).json({
          error: 'Please provide the expected private verification answer.',
        });
        return;
      }

      const imageCheck = validateImageDataUrl(imageDataUrl);
      if (!imageCheck.valid) {
        res.status(400).json({ error: imageCheck.error });
        return;
      }

      const created = db.createReport({
        type,
        title,
        description,
        category,
        location,
        eventDate,
        imageDataUrl: imageCheck.dataUrl,
        distinctiveFeatures:
          typeof distinctiveFeatures === 'string' ? distinctiveFeatures : '',
        verificationQuestion,
        verificationAnswer,
        contactInfo,
        reporterId: req.user!.id,
      });

      const matchesCreated = await runMatchingForReport(created);
      const refreshedReport = db.getReportById(created.id, { includeSecrets: true });

      res.status(201).json({
        report: refreshedReport,
        matchesCreated,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create report.';
      res.status(500).json({ error: msg });
    }
  });

  app.post(
    '/api/reports/:id/match',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const report = db.getReportById(req.params.id, { includeSecrets: true });
      if (!report) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      if (report.status === 'flagged' || report.status === 'recovered') {
        res.status(400).json({
          error: `Cannot run matching on a ${report.status} report.`,
        });
        return;
      }
      const matchesCreated = await runMatchingForReport(report);
      res.json({ matches: matchesCreated });
    }
  );

  app.patch(
    '/api/reports/:id/moderate',
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const report = db.getReportById(req.params.id, { includeSecrets: true });
      if (!report) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      const { action, reason } = req.body ?? {};
      if (action === 'flag') {
        const updated = db.updateReportStatus(
          report.id,
          'flagged',
          typeof reason === 'string' && reason.trim()
            ? reason.trim()
            : 'Flagged as suspicious or duplicate by Campus Admin.'
        );
        res.json({ report: updated });
        return;
      }
      if (action === 'restore') {
        const updated = db.updateReportStatus(report.id, 'open', null);
        res.json({ report: updated });
        return;
      }
      if (action === 'mark_recovered') {
        const updated = db.updateReportStatus(report.id, 'recovered', null);
        res.json({ report: updated });
        return;
      }
      res.status(400).json({ error: 'Invalid moderation action.' });
    }
  );

  // Matches endpoints
  app.get('/api/matches', (req: AuthenticatedRequest, res: Response) => {
    const matches = db.listMatches(
      {
        reportId:
          typeof req.query.reportId === 'string' ? req.query.reportId : undefined,
        status:
          typeof req.query.status === 'string' ? req.query.status : undefined,
        minScore:
          typeof req.query.minScore === 'string'
            ? Number(req.query.minScore)
            : undefined,
      },
      req.user
    );
    res.json({ matches });
  });

  app.get('/api/matches/:id', (req: AuthenticatedRequest, res: Response) => {
    const match = db.getMatchById(req.params.id, req.user);
    if (!match) {
      res.status(404).json({ error: 'Match record not found.' });
      return;
    }
    const claims = req.user ? db.listClaimsForMatch(match.id, req.user) : [];
    res.json({ match, claims });
  });

  app.post(
    '/api/matches/:id/rematch',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const existing = db.getMatchById(req.params.id, req.user);
      if (!existing) {
        res.status(404).json({ error: 'Match record not found.' });
        return;
      }
      const lost = db.getReportById(existing.lostReportId, { includeSecrets: true });
      const found = db.getReportById(existing.foundReportId, { includeSecrets: true });
      if (!lost || !found) {
        res.status(404).json({ error: 'Linked reports not found.' });
        return;
      }
      const evaluation = await evaluatePair(lost, found);
      const updated = db.upsertMatch({
        lostReportId: lost.id,
        foundReportId: found.id,
        score: evaluation.score,
        summary: evaluation.summary,
        reasons: evaluation.reasons,
        breakdown: evaluation.breakdown,
        engine: evaluation.engine,
        fallbackReason: evaluation.fallbackReason,
      });
      res.json({ match: db.getMatchById(updated.id, req.user) });
    }
  );

  // Ownership Claims endpoints
  app.get('/api/claims', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const claims = db.listClaims(req.user!);
    res.json({ claims });
  });

  app.post('/api/claims', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const { matchId, reportId, claimantContact, verificationResponse, notes } =
      req.body ?? {};

    if (typeof reportId !== 'string' || !reportId.trim()) {
      res.status(400).json({ error: 'Target report ID is required.' });
      return;
    }
    const report = db.getReportById(reportId.trim(), { includeSecrets: true });
    if (!report) {
      res.status(404).json({ error: 'Target report not found.' });
      return;
    }
    if (report.status === 'recovered' || report.status === 'flagged') {
      res.status(400).json({
        error: `This item is already ${report.status} and cannot accept new claims.`,
      });
      return;
    }
    if (
      typeof verificationResponse !== 'string' ||
      verificationResponse.trim().length < 3
    ) {
      res.status(400).json({
        error: 'Please provide a specific answer to the verification question.',
      });
      return;
    }
    if (typeof claimantContact !== 'string' || claimantContact.trim().length < 4) {
      res.status(400).json({ error: 'Contact details are required for handoff.' });
      return;
    }

    const resolvedMatchId =
      typeof matchId === 'string' && matchId.trim() ? matchId.trim() : null;
    if (resolvedMatchId) {
      const match = db.getMatchById(resolvedMatchId);
      if (!match) {
        res.status(404).json({ error: 'Linked match record not found.' });
        return;
      }
    }

    if (
      db.hasDuplicatePendingClaim(req.user!.id, report.id, resolvedMatchId)
    ) {
      res.status(409).json({
        error: 'You already have a pending ownership claim under review for this item.',
      });
      return;
    }

    const created = db.createClaim({
      matchId: resolvedMatchId,
      reportId: report.id,
      claimantId: req.user!.id,
      claimantContact,
      verificationResponse,
      notes: typeof notes === 'string' ? notes : '',
    });

    // Notify admins of new claim awaiting verification
    for (const adminId of db.getAdminUserIds()) {
      db.createNotification({
        userId: adminId,
        title: 'Ownership claim awaiting review',
        message: `${req.user!.name} submitted private verification details for "${report.title}".`,
        type: 'claim_submitted',
        relatedMatchId: resolvedMatchId,
        relatedReportId: report.id,
      });
    }

    // Strip expected answer from response if non-admin
    const safeClaim = { ...created };
    if (req.user!.role !== 'admin') {
      delete safeClaim.expectedVerificationAnswer;
    }
    res.status(201).json({ claim: safeClaim });
  });

  app.post(
    '/api/claims/:id/review',
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const { decision, adminNotes } = req.body ?? {};
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'Decision must be "approved" or "rejected".' });
        return;
      }

      const existing = db.getClaimById(req.params.id, true);
      if (!existing) {
        res.status(404).json({ error: 'Claim not found.' });
        return;
      }
      if (existing.status !== 'pending') {
        res.status(400).json({
          error: `Claim has already been ${existing.status}.`,
        });
        return;
      }

      const updated = db.reviewClaim(
        existing.id,
        decision,
        typeof adminNotes === 'string' ? adminNotes : '',
        req.user!.name
      );

      if (!updated) {
        res.status(500).json({ error: 'Failed to update claim.' });
        return;
      }

      // Notify claimant
      db.createNotification({
        userId: updated.claimantId,
        title:
          decision === 'approved'
            ? 'Ownership claim approved'
            : 'Ownership claim rejected',
        message:
          decision === 'approved'
            ? `Your verification for "${updated.reportTitle}" was approved by ${req.user!.name}. Item is marked Recovered—visit Campus Safety Desk for handoff.`
            : `Your claim for "${updated.reportTitle}" was rejected.${updated.adminNotes ? ` Note: ${updated.adminNotes}` : ''}`,
        type: decision === 'approved' ? 'claim_approved' : 'claim_rejected',
        relatedMatchId: updated.matchId,
        relatedReportId: updated.reportId,
      });

      // Notify original reporter(s) if different from claimant
      const targetReport = db.getReportById(updated.reportId);
      if (targetReport && targetReport.reporterId !== updated.claimantId) {
        db.createNotification({
          userId: targetReport.reporterId,
          title:
            decision === 'approved'
              ? 'Item recovery confirmed'
              : 'Claim review completed',
          message:
            decision === 'approved'
              ? `"${targetReport.title}" has been verified and marked Recovered.`
              : `A pending claim for "${targetReport.title}" was declined after verification review.`,
          type: decision === 'approved' ? 'claim_approved' : 'claim_rejected',
          relatedMatchId: updated.matchId,
          relatedReportId: updated.reportId,
        });
      }

      res.json({ claim: updated });
    }
  );

  // Notifications endpoints
  app.get(
    '/api/notifications',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const notifications = db.listNotifications(req.user!.id);
      const unreadCount = notifications.filter((n) => !n.isRead).length;
      res.json({ notifications, unreadCount });
    }
  );

  app.patch(
    '/api/notifications/:id/read',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      db.markNotificationRead(req.params.id, req.user!.id);
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/notifications/read-all',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      db.markAllNotificationsRead(req.user!.id);
      res.json({ ok: true });
    }
  );

  return { app, db };
}
