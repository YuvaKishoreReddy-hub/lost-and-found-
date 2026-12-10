import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ClaimRecord,
  DashboardStats,
  MatchEngine,
  MatchReasonBreakdown,
  MatchRecord,
  MatchStatus,
  NotificationRecord,
  NotificationType,
  PublicUser,
  Report,
  ReportStatus,
  ReportType,
  UserRole,
} from '../src/types.ts';

export interface StoredUser extends PublicUser {
  passwordHash: string;
}

const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface SessionPayload {
  userId: string;
  role: UserRole;
  exp: number;
}

export function signSessionToken(user: PublicUser): string {
  const payload: SessionPayload = {
    userId: user.id,
    role: user.role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (!parsed.userId || !parsed.role || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export class DetectiveDatabase {
  public db: Database.Database;

  constructor(dbPath?: string) {
    const resolvedPath =
      dbPath || process.env.DB_PATH || path.resolve(process.cwd(), 'data', 'detective.sqlite');
    if (resolvedPath !== ':memory:') {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }
    this.db = new Database(resolvedPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.initSchema();
    this.seedInitialData();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('user', 'admin')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK(type IN ('lost', 'found')),
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT NOT NULL,
        location TEXT NOT NULL,
        event_date TEXT NOT NULL,
        image_data_url TEXT,
        distinctive_features TEXT NOT NULL DEFAULT '',
        verification_question TEXT NOT NULL,
        verification_answer TEXT NOT NULL,
        contact_info TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('open', 'matched', 'recovered', 'flagged')),
        flag_reason TEXT,
        reporter_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (reporter_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        lost_report_id TEXT NOT NULL,
        found_report_id TEXT NOT NULL,
        score INTEGER NOT NULL,
        summary TEXT NOT NULL,
        reasons_json TEXT NOT NULL,
        breakdown_json TEXT NOT NULL,
        engine TEXT NOT NULL CHECK(engine IN ('gemini', 'fallback')),
        fallback_reason TEXT,
        status TEXT NOT NULL CHECK(status IN ('potential', 'dismissed', 'claimed', 'confirmed')),
        created_at TEXT NOT NULL,
        UNIQUE(lost_report_id, found_report_id),
        FOREIGN KEY (lost_report_id) REFERENCES reports(id),
        FOREIGN KEY (found_report_id) REFERENCES reports(id)
      );

      CREATE TABLE IF NOT EXISTS claims (
        id TEXT PRIMARY KEY,
        match_id TEXT,
        report_id TEXT NOT NULL,
        claimant_id TEXT NOT NULL,
        claimant_contact TEXT NOT NULL,
        verification_response TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected')),
        admin_notes TEXT,
        reviewed_by TEXT,
        reviewed_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (match_id) REFERENCES matches(id),
        FOREIGN KEY (report_id) REFERENCES reports(id),
        FOREIGN KEY (claimant_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('match_found', 'claim_submitted', 'claim_approved', 'claim_rejected')),
        related_match_id TEXT,
        related_report_id TEXT,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id)
      );
    `);
  }

  private seedInitialData(): void {
    const existingUsers = this.db
      .prepare('SELECT COUNT(*) as count FROM users')
      .get() as { count: number };
    if (existingUsers.count > 0) return;

    const now = Date.now();
    const iso = (hoursAgo: number) =>
      new Date(now - hoursAgo * 3600 * 1000).toISOString();
    const dayStr = (daysAgo: number) =>
      new Date(now - daysAgo * 86400 * 1000).toISOString().slice(0, 10);

    const studentUser = {
      id: 'usr_student_maya',
      name: 'Maya Lin',
      email: 'student@campus.edu',
      passwordHash: hashPassword('CampusDemo2026!'),
      role: 'user' as UserRole,
      createdAt: iso(120),
    };
    const finderUser = {
      id: 'usr_student_devon',
      name: 'Devon Brooks',
      email: 'devon@campus.edu',
      passwordHash: hashPassword('CampusDemo2026!'),
      role: 'user' as UserRole,
      createdAt: iso(110),
    };
    const adminUser = {
      id: 'usr_admin_campus',
      name: 'Campus Safety Desk',
      email: 'admin@campus.edu',
      passwordHash: hashPassword('AdminDesk2026!'),
      role: 'admin' as UserRole,
      createdAt: iso(150),
    };

    const insertUser = this.db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const u of [studentUser, finderUser, adminUser]) {
      insertUser.run(u.id, u.name, u.email, u.passwordHash, u.role, u.createdAt);
    }

    const sampleReports = [
      {
        id: 'rep_lost_headphones',
        type: 'lost',
        title: 'Sony WH-1000XM4 Wireless Headphones',
        description:
          'Matte black over-ear noise-canceling headphones left on a study table on the 3rd floor quiet zone of Main Library. Has a diagonal scuff across the left earcup shell.',
        category: 'Electronics',
        location: 'Main Library',
        eventDate: dayStr(2),
        imageDataUrl: '/src/assets/images/campus_headphones_1796901854542.jpg',
        distinctiveFeatures: 'Diagonal scratch on left cup, silver star decal inside right hinge',
        verificationQuestion:
          'What Bluetooth device name is paired and what tiny sticker sits inside the hinge?',
        verificationAnswer: 'Maya-Study-XM4 and a small silver star sticker inside the right hinge',
        contactInfo: 'maya.lin@campus.edu · Ext. 4412',
        status: 'matched',
        flagReason: null,
        reporterId: studentUser.id,
        createdAt: iso(46),
      },
      {
        id: 'rep_found_headphones',
        type: 'found',
        title: 'Matte Black Over-Ear Sony Headphones',
        description:
          'Found unattended on a dark wooden table near the 3rd floor study carrels at Main Library. Visible scuff marks on the left outer earcup; turned in to the Reference Desk.',
        category: 'Electronics',
        location: 'Main Library',
        eventDate: dayStr(1),
        imageDataUrl: '/src/assets/images/campus_headphones_1796901854542.jpg',
        distinctiveFeatures: 'Scuffed left outer earcup, black leatherette earpads',
        verificationQuestion:
          'What paired Bluetooth name or inside-hinge sticker identifies this headset?',
        verificationAnswer: 'Maya-Study-XM4 and silver star sticker inside right hinge',
        contactInfo: 'Main Library Front Desk · desk@campus.edu',
        status: 'matched',
        flagReason: null,
        reporterId: finderUser.id,
        createdAt: iso(30),
      },
      {
        id: 'rep_lost_wallet',
        type: 'lost',
        title: 'Navy Pebbled Leather Bifold Wallet',
        description:
          'Slim navy blue genuine leather bifold wallet misplaced near the Student Union north terrace seating around noon. Slight wear on the top right corner.',
        category: 'Wallets & IDs',
        location: 'Student Union',
        eventDate: dayStr(3),
        imageDataUrl: '/src/assets/images/campus_leather_wallet_1796901855039.jpg',
        distinctiveFeatures: 'Embossed GENUINE LEATHER stamp on lower front edge, worn top corner',
        verificationQuestion:
          'Name two non-ID cards or transit passes stored in the inner left pocket.',
        verificationAnswer: 'Metro Blue Tap Card and campus meal card ending 4419',
        contactInfo: 'maya.lin@campus.edu · (555) 234-8891',
        status: 'matched',
        flagReason: null,
        reporterId: studentUser.id,
        createdAt: iso(70),
      },
      {
        id: 'rep_found_wallet',
        type: 'found',
        title: 'Navy Blue Leather Wallet (T1 Lobby)',
        description:
          'Pebbled navy leather wallet picked up outside Student Union lobby doors and logged at the info desk. Contains transit and dining cards.',
        category: 'Wallets & IDs',
        location: 'Student Union',
        eventDate: dayStr(2),
        imageDataUrl: '/src/assets/images/campus_leather_wallet_1796901855039.jpg',
        distinctiveFeatures: 'Genuine leather imprint, small corner scuff',
        verificationQuestion:
          'Which transit card and dining card ending digits are inside the wallet?',
        verificationAnswer: 'Metro Blue Tap Card and dining card ending 4419',
        contactInfo: 'Student Union Lost Desk · union@campus.edu',
        status: 'matched',
        flagReason: null,
        reporterId: adminUser.id,
        createdAt: iso(52),
      },
      {
        id: 'rep_lost_laptop',
        type: 'lost',
        title: 'Silver Dell 14-inch Ultrabook',
        description:
          'Left my silver aluminum Dell 14-inch laptop in Science Hall lecture room after Physics 101. Lid has a blue mountain range sticker and white wireframe hexagon sticker.',
        category: 'Electronics',
        location: 'Science Hall',
        eventDate: dayStr(1),
        imageDataUrl: '/src/assets/images/campus_silver_laptop_1796901856485.jpg',
        distinctiveFeatures: 'Blue mountain decal and white hexagon geometry decal on lid corner',
        verificationQuestion:
          'What robotics club asset tag code is affixed to the bottom aluminum plate?',
        verificationAnswer: 'Robotics Club asset tag RC-208',
        contactInfo: 'devon@campus.edu · (555) 391-1204',
        status: 'matched',
        flagReason: null,
        reporterId: finderUser.id,
        createdAt: iso(24),
      },
      {
        id: 'rep_found_laptop',
        type: 'found',
        title: 'Silver 14-inch Laptop with Lid Stickers',
        description:
          'Found closed on desk Row F 12 in Science Hall lecture theater following afternoon lecture. Silver chassis with two geometric decals on the top lid.',
        category: 'Electronics',
        location: 'Science Hall',
        eventDate: dayStr(1),
        imageDataUrl: '/src/assets/images/campus_silver_laptop_1796901856485.jpg',
        distinctiveFeatures: 'Mountain silhouette sticker and geometric web hexagon sticker',
        verificationQuestion:
          'Provide the robotics asset tag ID on the underside or lock-screen image.',
        verificationAnswer: 'RC-208 underside tag and blue aurora wallpaper',
        contactInfo: 'Science Hall Facilities · sci-desk@campus.edu',
        status: 'matched',
        flagReason: null,
        reporterId: adminUser.id,
        createdAt: iso(20),
      },
      {
        id: 'rep_found_bottle',
        type: 'found',
        title: 'Cobalt Blue Campus Rec Insulated Bottle',
        description:
          'Matte cobalt blue stainless steel water bottle with black chug cap and silver carabiner clip left on the wooden bleachers inside Campus Recreation Center.',
        category: 'Accessories & Bottles',
        location: 'Campus Recreation Center',
        eventDate: dayStr(0),
        imageDataUrl: '/src/assets/images/campus_steel_bottle_1796901857089.jpg',
        distinctiveFeatures: 'CAMPUS REC print on side, silver D-ring carabiner on cap loop',
        verificationQuestion:
          'What initials are lightly scratched on the underside base rim?',
        verificationAnswer: 'J.K. etched near the bottom rim',
        contactInfo: 'Rec Center Equipment Counter · rec@campus.edu',
        status: 'open',
        flagReason: null,
        reporterId: finderUser.id,
        createdAt: iso(8),
      },
      {
        id: 'rep_lost_lanyard',
        type: 'lost',
        title: 'Navy University Lanyard & Brass Dorm Key',
        description:
          'Dropped my woven dark navy campus lanyard near the stone benches on Central Quad. Clear vertical ID sleeve attached alongside a Yale brass key.',
        category: 'Keys & Badges',
        location: 'Central Quad',
        eventDate: dayStr(1),
        imageDataUrl: '/src/assets/images/campus_student_lanyard_1796901856589.jpg',
        distinctiveFeatures: 'Woven EST. 1888 university strap, brass Yale A4 key',
        verificationQuestion:
          'What dorm room number is printed on the student badge back or key collar?',
        verificationAnswer: 'Oak Hall 312B and Biology major badge',
        contactInfo: 'maya.lin@campus.edu · Ext. 4412',
        status: 'open',
        flagReason: null,
        reporterId: studentUser.id,
        createdAt: iso(14),
      },
    ];

    const insertReport = this.db.prepare(
      `INSERT INTO reports (
        id, type, title, description, category, location, event_date,
        image_data_url, distinctive_features, verification_question,
        verification_answer, contact_info, status, flag_reason, reporter_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const r of sampleReports) {
      insertReport.run(
        r.id,
        r.type,
        r.title,
        r.description,
        r.category,
        r.location,
        r.eventDate,
        r.imageDataUrl,
        r.distinctiveFeatures,
        r.verificationQuestion,
        r.verificationAnswer,
        r.contactInfo,
        r.status,
        r.flagReason,
        r.reporterId,
        r.createdAt
      );
    }

    const insertMatch = this.db.prepare(
      `INSERT INTO matches (
        id, lost_report_id, found_report_id, score, summary,
        reasons_json, breakdown_json, engine, fallback_reason, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const sampleMatches = [
      {
        id: 'm_headphones_01',
        lostReportId: 'rep_lost_headphones',
        foundReportId: 'rep_found_headphones',
        score: 94,
        summary:
          'Strong alignment across Sony over-ear model, matte black finish, left earcup scuffing, and Main Library 3rd-floor proximity within 24 hours.',
        reasons: [
          'Category & product match: Both identify matte black Sony over-ear wireless headphones.',
          'Distinctive wear alignment: Both note visible diagonal scuffing on the left outer earcup.',
          'Location & timeline: Lost on Main Library 3rd Floor and turned in to Main Library Reference Desk the following day.',
          'Photo comparison: Visual silhouettes, matte earcup texture, and library table context align closely.',
        ],
        breakdown: {
          categoryScore: 100,
          descriptionScore: 95,
          visualScore: 93,
          locationTimeScore: 90,
          visualAnalyzed: true,
        } satisfies MatchReasonBreakdown,
        engine: 'fallback' as MatchEngine,
        fallbackReason: 'Pre-seeded campus baseline evaluation (run AI Re-Match to evaluate live with Gemini)',
        status: 'claimed' as MatchStatus,
        createdAt: iso(29),
      },
      {
        id: 'm_wallet_02',
        lostReportId: 'rep_lost_wallet',
        foundReportId: 'rep_found_wallet',
        score: 91,
        summary:
          'High semantic and visual match for a slim navy pebbled leather bifold wallet reported at Student Union within 1 day.',
        reasons: [
          'Category & material match: Both describe a navy blue pebbled genuine leather bifold wallet.',
          'Distinctive mark: Both mention the embossed genuine leather stamp and corner wear.',
          'Campus location: Lost on Student Union North Terrace and turned in at Student Union T1 Lobby.',
        ],
        breakdown: {
          categoryScore: 100,
          descriptionScore: 90,
          visualScore: 91,
          locationTimeScore: 86,
          visualAnalyzed: true,
        } satisfies MatchReasonBreakdown,
        engine: 'fallback' as MatchEngine,
        fallbackReason: 'Pre-seeded campus baseline evaluation (run AI Re-Match to evaluate live with Gemini)',
        status: 'potential' as MatchStatus,
        createdAt: iso(50),
      },
      {
        id: 'm_laptop_03',
        lostReportId: 'rep_lost_laptop',
        foundReportId: 'rep_found_laptop',
        score: 96,
        summary:
          'Very close match on Dell silver 14-inch ultrabook, Science Hall lecture room timing, and identical lid sticker descriptions.',
        reasons: [
          'Distinctive lid stickers: Both cite a blue mountain silhouette sticker and white geometric hexagon decal.',
          'Location & timing: Lost in Science Hall after Physics 101 and recovered from Row F 12 the same day.',
          'Hardware profile: Both specify a 14-inch silver aluminum Dell chassis.',
        ],
        breakdown: {
          categoryScore: 100,
          descriptionScore: 97,
          visualScore: 95,
          locationTimeScore: 94,
          visualAnalyzed: true,
        } satisfies MatchReasonBreakdown,
        engine: 'fallback' as MatchEngine,
        fallbackReason: 'Pre-seeded campus baseline evaluation (run AI Re-Match to evaluate live with Gemini)',
        status: 'potential' as MatchStatus,
        createdAt: iso(19),
      },
    ];

    for (const m of sampleMatches) {
      insertMatch.run(
        m.id,
        m.lostReportId,
        m.foundReportId,
        m.score,
        m.summary,
        JSON.stringify(m.reasons),
        JSON.stringify(m.breakdown),
        m.engine,
        m.fallbackReason,
        m.status,
        m.createdAt
      );
    }

    this.db
      .prepare(
        `INSERT INTO claims (
          id, match_id, report_id, claimant_id, claimant_contact,
          verification_response, notes, status, admin_notes, reviewed_by, reviewed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'clm_headphones_01',
        'm_headphones_01',
        'rep_found_headphones',
        studentUser.id,
        'maya.lin@campus.edu · Ext. 4412',
        'Bluetooth device name is Maya-Study-XM4 and there is a small silver star sticker inside the right hinge.',
        'I can bring my phone to show the paired Bluetooth history at pickup.',
        'pending',
        null,
        null,
        null,
        iso(18)
      );

    const insertNotif = this.db.prepare(
      `INSERT INTO notifications (
        id, user_id, title, message, type, related_match_id, related_report_id, is_read, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    insertNotif.run(
      'ntf_01',
      studentUser.id,
      'Potential match detected (91/100)',
      'A Navy Blue Leather Wallet turned in at Student Union closely matches your lost wallet report. Answer the verification question to submit a claim.',
      'match_found',
      'm_wallet_02',
      'rep_lost_wallet',
      0,
      iso(49)
    );
    insertNotif.run(
      'ntf_02',
      studentUser.id,
      'Claim submitted for review',
      'Your ownership claim for Matte Black Over-Ear Sony Headphones is queued for Campus Safety Desk review.',
      'claim_submitted',
      'm_headphones_01',
      'rep_found_headphones',
      1,
      iso(18)
    );
    insertNotif.run(
      'ntf_03',
      finderUser.id,
      'Potential match detected (96/100)',
      'Science Hall Facilities logged a Silver 14-inch Laptop with Lid Stickers matching your lost ultrabook.',
      'match_found',
      'm_laptop_03',
      'rep_lost_laptop',
      0,
      iso(19)
    );
    insertNotif.run(
      'ntf_04',
      adminUser.id,
      'Ownership claim awaiting review',
      'Maya Lin submitted private verification details for Matte Black Over-Ear Sony Headphones (94/100 match).',
      'claim_submitted',
      'm_headphones_01',
      'rep_found_headphones',
      0,
      iso(18)
    );
  }

  public getUserByEmail(email: string): StoredUser | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE lower(email) = lower(?)')
      .get(email.trim()) as
      | {
          id: string;
          name: string;
          email: string;
          password_hash: string;
          role: UserRole;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role,
      createdAt: row.created_at,
    };
  }

  public getUserById(id: string): PublicUser | null {
    const row = this.db
      .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
      .get(id) as
      | { id: string; name: string; email: string; role: UserRole; created_at: string }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      createdAt: row.created_at,
    };
  }

  public createUser(name: string, email: string, password: string, role: UserRole = 'user'): PublicUser {
    const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
    const createdAt = new Date().toISOString();
    const passwordHash = hashPassword(password);
    this.db
      .prepare(
        `INSERT INTO users (id, name, email, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, name.trim(), email.trim().toLowerCase(), passwordHash, role, createdAt);
    return { id, name: name.trim(), email: email.trim().toLowerCase(), role, createdAt };
  }

  private mapReportRow(
    row: Record<string, unknown>,
    options: { includeSecrets?: boolean } = {}
  ): Report {
    const report: Report = {
      id: String(row.id),
      type: row.type as ReportType,
      title: String(row.title),
      description: String(row.description),
      category: String(row.category),
      location: String(row.location),
      eventDate: String(row.event_date),
      imageDataUrl: row.image_data_url ? String(row.image_data_url) : null,
      distinctiveFeatures: String(row.distinctive_features || ''),
      verificationQuestion: String(row.verification_question),
      status: row.status as ReportStatus,
      flagReason: row.flag_reason ? String(row.flag_reason) : null,
      reporterId: String(row.reporter_id),
      reporterName: String(row.reporter_name || 'Campus Member'),
      createdAt: String(row.created_at),
    };
    if (options.includeSecrets) {
      report.verificationAnswer = String(row.verification_answer || '');
      report.contactInfo = String(row.contact_info || '');
    }
    return report;
  }

  public listReports(
    filters: {
      type?: string;
      category?: string;
      status?: string;
      location?: string;
      q?: string;
      includeFlagged?: boolean;
    } = {},
    caller?: PublicUser | null
  ): Report[] {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filters.type && (filters.type === 'lost' || filters.type === 'found')) {
      clauses.push('r.type = ?');
      params.push(filters.type);
    }
    if (filters.category && filters.category !== 'all') {
      clauses.push('r.category = ?');
      params.push(filters.category);
    }
    if (filters.location && filters.location !== 'all') {
      clauses.push('r.location = ?');
      params.push(filters.location);
    }
    if (filters.status && filters.status !== 'all') {
      clauses.push('r.status = ?');
      params.push(filters.status);
    } else if (!filters.includeFlagged && caller?.role !== 'admin') {
      clauses.push("r.status != 'flagged'");
    }
    if (filters.q && filters.q.trim()) {
      const pattern = `%${filters.q.trim()}%`;
      clauses.push(
        '(r.title LIKE ? OR r.description LIKE ? OR r.distinctive_features LIKE ? OR r.location LIKE ?)'
      );
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT r.*, u.name as reporter_name
         FROM reports r
         JOIN users u ON u.id = r.reporter_id
         ${whereSql}
         ORDER BY r.created_at DESC`
      )
      .all(...params) as Record<string, unknown>[];

    return rows.map((row) =>
      this.mapReportRow(row, {
        includeSecrets:
          caller?.role === 'admin' || caller?.id === String(row.reporter_id),
      })
    );
  }

  public getReportById(
    id: string,
    options: { includeSecrets?: boolean } = {}
  ): Report | null {
    const row = this.db
      .prepare(
        `SELECT r.*, u.name as reporter_name
         FROM reports r
         JOIN users u ON u.id = r.reporter_id
         WHERE r.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapReportRow(row, options);
  }

  public getOppositeOpenReports(type: ReportType): Report[] {
    const opposite = type === 'lost' ? 'found' : 'lost';
    const rows = this.db
      .prepare(
        `SELECT r.*, u.name as reporter_name
         FROM reports r
         JOIN users u ON u.id = r.reporter_id
         WHERE r.type = ? AND r.status IN ('open', 'matched')
         ORDER BY r.created_at DESC`
      )
      .all(opposite) as Record<string, unknown>[];
    return rows.map((row) => this.mapReportRow(row, { includeSecrets: true }));
  }

  public createReport(input: {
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
    reporterId: string;
  }): Report {
    const id = `rep_${crypto.randomBytes(6).toString('hex')}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO reports (
          id, type, title, description, category, location, event_date,
          image_data_url, distinctive_features, verification_question,
          verification_answer, contact_info, status, flag_reason, reporter_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, ?, ?)`
      )
      .run(
        id,
        input.type,
        input.title.trim(),
        input.description.trim(),
        input.category.trim(),
        input.location.trim(),
        input.eventDate.trim(),
        input.imageDataUrl,
        input.distinctiveFeatures.trim(),
        input.verificationQuestion.trim(),
        input.verificationAnswer.trim(),
        input.contactInfo.trim(),
        input.reporterId,
        createdAt
      );
    return this.getReportById(id, { includeSecrets: true })!;
  }

  public updateReportStatus(
    id: string,
    status: ReportStatus,
    flagReason: string | null = null
  ): Report | null {
    this.db
      .prepare('UPDATE reports SET status = ?, flag_reason = ? WHERE id = ?')
      .run(status, flagReason, id);
    return this.getReportById(id, { includeSecrets: true });
  }

  public upsertMatch(input: {
    lostReportId: string;
    foundReportId: string;
    score: number;
    summary: string;
    reasons: string[];
    breakdown: MatchReasonBreakdown;
    engine: MatchEngine;
    fallbackReason: string | null;
  }): MatchRecord {
    const existing = this.db
      .prepare(
        'SELECT id, status FROM matches WHERE lost_report_id = ? AND found_report_id = ?'
      )
      .get(input.lostReportId, input.foundReportId) as
      | { id: string; status: MatchStatus }
      | undefined;

    const now = new Date().toISOString();
    if (existing) {
      this.db
        .prepare(
          `UPDATE matches
           SET score = ?, summary = ?, reasons_json = ?, breakdown_json = ?, engine = ?, fallback_reason = ?
           WHERE id = ?`
        )
        .run(
          input.score,
          input.summary,
          JSON.stringify(input.reasons),
          JSON.stringify(input.breakdown),
          input.engine,
          input.fallbackReason,
          existing.id
        );
      return this.getMatchById(existing.id)!;
    }

    const id = `m_${crypto.randomBytes(6).toString('hex')}`;
    this.db
      .prepare(
        `INSERT INTO matches (
          id, lost_report_id, found_report_id, score, summary,
          reasons_json, breakdown_json, engine, fallback_reason, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'potential', ?)`
      )
      .run(
        id,
        input.lostReportId,
        input.foundReportId,
        input.score,
        input.summary,
        JSON.stringify(input.reasons),
        JSON.stringify(input.breakdown),
        input.engine,
        input.fallbackReason,
        now
      );

    // Mark open reports as matched while keeping potential verification required
    this.db
      .prepare(
        `UPDATE reports SET status = 'matched' WHERE id IN (?, ?) AND status = 'open'`
      )
      .run(input.lostReportId, input.foundReportId);

    return this.getMatchById(id)!;
  }

  private mapMatchRow(
    row: Record<string, unknown>,
    caller?: PublicUser | null
  ): MatchRecord {
    const lostReport = this.getReportById(String(row.lost_report_id), {
      includeSecrets: caller?.role === 'admin',
    });
    const foundReport = this.getReportById(String(row.found_report_id), {
      includeSecrets: caller?.role === 'admin',
    });
    if (lostReport && caller && caller.id === lostReport.reporterId) {
      const full = this.getReportById(lostReport.id, { includeSecrets: true });
      if (full) {
        lostReport.contactInfo = full.contactInfo;
        lostReport.verificationAnswer = full.verificationAnswer;
      }
    }
    if (foundReport && caller && caller.id === foundReport.reporterId) {
      const full = this.getReportById(foundReport.id, { includeSecrets: true });
      if (full) {
        foundReport.contactInfo = full.contactInfo;
        foundReport.verificationAnswer = full.verificationAnswer;
      }
    }

    return {
      id: String(row.id),
      lostReportId: String(row.lost_report_id),
      foundReportId: String(row.found_report_id),
      score: Number(row.score),
      summary: String(row.summary),
      reasons: JSON.parse(String(row.reasons_json || '[]')) as string[],
      breakdown: JSON.parse(
        String(row.breakdown_json || '{}')
      ) as MatchReasonBreakdown,
      engine: row.engine as MatchEngine,
      fallbackReason: row.fallback_reason ? String(row.fallback_reason) : null,
      status: row.status as MatchStatus,
      createdAt: String(row.created_at),
      lostReport: lostReport || undefined,
      foundReport: foundReport || undefined,
    };
  }

  public listMatches(
    filters: { reportId?: string; status?: string; minScore?: number } = {},
    caller?: PublicUser | null
  ): MatchRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filters.reportId) {
      clauses.push('(m.lost_report_id = ? OR m.found_report_id = ?)');
      params.push(filters.reportId, filters.reportId);
    }
    if (filters.status && filters.status !== 'all') {
      clauses.push('m.status = ?');
      params.push(filters.status);
    }
    if (typeof filters.minScore === 'number') {
      clauses.push('m.score >= ?');
      params.push(filters.minScore);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT m.* FROM matches m ${whereSql} ORDER BY m.score DESC, m.created_at DESC`)
      .all(...params) as Record<string, unknown>[];

    return rows.map((row) => this.mapMatchRow(row, caller));
  }

  public getMatchById(id: string, caller?: PublicUser | null): MatchRecord | null {
    const row = this.db
      .prepare('SELECT * FROM matches WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapMatchRow(row, caller);
  }

  public updateMatchStatus(id: string, status: MatchStatus): void {
    this.db.prepare('UPDATE matches SET status = ? WHERE id = ?').run(status, id);
  }

  public createClaim(input: {
    matchId: string | null;
    reportId: string;
    claimantId: string;
    claimantContact: string;
    verificationResponse: string;
    notes: string;
  }): ClaimRecord {
    const id = `clm_${crypto.randomBytes(6).toString('hex')}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO claims (
          id, match_id, report_id, claimant_id, claimant_contact,
          verification_response, notes, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(
        id,
        input.matchId,
        input.reportId,
        input.claimantId,
        input.claimantContact.trim(),
        input.verificationResponse.trim(),
        input.notes.trim(),
        createdAt
      );

    if (input.matchId) {
      this.updateMatchStatus(input.matchId, 'claimed');
    }
    return this.getClaimById(id, true)!;
  }

  private mapClaimRow(
    row: Record<string, unknown>,
    includeExpectedAnswer: boolean
  ): ClaimRecord {
    const record: ClaimRecord = {
      id: String(row.id),
      matchId: row.match_id ? String(row.match_id) : null,
      reportId: String(row.report_id),
      claimantId: String(row.claimant_id),
      claimantName: String(row.claimant_name || ''),
      claimantEmail: String(row.claimant_email || ''),
      claimantContact: String(row.claimant_contact),
      verificationResponse: String(row.verification_response),
      notes: String(row.notes || ''),
      status: row.status as ClaimRecord['status'],
      adminNotes: row.admin_notes ? String(row.admin_notes) : null,
      reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
      reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
      createdAt: String(row.created_at),
      reportTitle: row.report_title ? String(row.report_title) : undefined,
      reportType: row.report_type ? (String(row.report_type) as ReportType) : undefined,
      reportCategory: row.report_category ? String(row.report_category) : undefined,
      reportLocation: row.report_location ? String(row.report_location) : undefined,
      verificationQuestion: row.verification_question
        ? String(row.verification_question)
        : undefined,
      matchScore: row.match_score !== null && row.match_score !== undefined
        ? Number(row.match_score)
        : null,
    };
    if (includeExpectedAnswer) {
      record.expectedVerificationAnswer = row.expected_verification_answer
        ? String(row.expected_verification_answer)
        : undefined;
    }
    return record;
  }

  public getClaimById(id: string, includeExpectedAnswer = false): ClaimRecord | null {
    const row = this.db
      .prepare(
        `SELECT c.*, u.name as claimant_name, u.email as claimant_email,
                r.title as report_title, r.type as report_type, r.category as report_category,
                r.location as report_location, r.verification_question,
                r.verification_answer as expected_verification_answer,
                m.score as match_score
         FROM claims c
         JOIN users u ON u.id = c.claimant_id
         JOIN reports r ON r.id = c.report_id
         LEFT JOIN matches m ON m.id = c.match_id
         WHERE c.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return this.mapClaimRow(row, includeExpectedAnswer);
  }

  public hasDuplicatePendingClaim(
    claimantId: string,
    reportId: string,
    matchId: string | null
  ): boolean {
    const row = this.db
      .prepare(
        `SELECT id FROM claims
         WHERE claimant_id = ? AND report_id = ? AND status = 'pending'
           AND ((? IS NULL AND match_id IS NULL) OR match_id = ?)`
      )
      .get(claimantId, reportId, matchId, matchId);
    return Boolean(row);
  }

  public listClaims(caller: PublicUser): ClaimRecord[] {
    const isAdmin = caller.role === 'admin';
    const sql = `
      SELECT c.*, u.name as claimant_name, u.email as claimant_email,
             r.title as report_title, r.type as report_type, r.category as report_category,
             r.location as report_location, r.verification_question,
             r.verification_answer as expected_verification_answer,
             m.score as match_score
      FROM claims c
      JOIN users u ON u.id = c.claimant_id
      JOIN reports r ON r.id = c.report_id
      LEFT JOIN matches m ON m.id = c.match_id
      ${isAdmin ? '' : 'WHERE c.claimant_id = ?'}
      ORDER BY CASE c.status WHEN 'pending' THEN 0 ELSE 1 END, c.created_at DESC
    `;
    const rows = (
      isAdmin ? this.db.prepare(sql).all() : this.db.prepare(sql).all(caller.id)
    ) as Record<string, unknown>[];

    return rows.map((row) => this.mapClaimRow(row, isAdmin));
  }

  public listClaimsForMatch(matchId: string, caller: PublicUser): ClaimRecord[] {
    const isAdmin = caller.role === 'admin';
    const rows = (
      isAdmin
        ? this.db
            .prepare(
              `SELECT c.*, u.name as claimant_name, u.email as claimant_email,
                      r.title as report_title, r.type as report_type, r.category as report_category,
                      r.location as report_location, r.verification_question,
                      r.verification_answer as expected_verification_answer,
                      m.score as match_score
               FROM claims c
               JOIN users u ON u.id = c.claimant_id
               JOIN reports r ON r.id = c.report_id
               LEFT JOIN matches m ON m.id = c.match_id
               WHERE c.match_id = ?
               ORDER BY c.created_at DESC`
            )
            .all(matchId)
        : this.db
            .prepare(
              `SELECT c.*, u.name as claimant_name, u.email as claimant_email,
                      r.title as report_title, r.type as report_type, r.category as report_category,
                      r.location as report_location, r.verification_question,
                      m.score as match_score
               FROM claims c
               JOIN users u ON u.id = c.claimant_id
               JOIN reports r ON r.id = c.report_id
               LEFT JOIN matches m ON m.id = c.match_id
               WHERE c.match_id = ? AND c.claimant_id = ?
               ORDER BY c.created_at DESC`
            )
            .all(matchId, caller.id)
    ) as Record<string, unknown>[];
    return rows.map((row) => this.mapClaimRow(row, isAdmin));
  }

  public reviewClaim(
    claimId: string,
    decision: 'approved' | 'rejected',
    adminNotes: string,
    reviewerName: string
  ): ClaimRecord | null {
    const claim = this.getClaimById(claimId, true);
    if (!claim) return null;

    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE claims
           SET status = ?, admin_notes = ?, reviewed_by = ?, reviewed_at = ?
           WHERE id = ?`
        )
        .run(decision, adminNotes.trim() || null, reviewerName, now, claimId);

      if (decision === 'approved') {
        this.db
          .prepare(`UPDATE reports SET status = 'recovered' WHERE id = ?`)
          .run(claim.reportId);

        if (claim.matchId) {
          const match = this.getMatchById(claim.matchId);
          if (match) {
            this.db
              .prepare(`UPDATE matches SET status = 'confirmed' WHERE id = ?`)
              .run(match.id);
            this.db
              .prepare(`UPDATE reports SET status = 'recovered' WHERE id IN (?, ?)`)
              .run(match.lostReportId, match.foundReportId);
          }
        }

        // Reject competing pending claims on the same report
        this.db
          .prepare(
            `UPDATE claims
             SET status = 'rejected',
                 admin_notes = COALESCE(admin_notes, 'Item confirmed to another verified owner.'),
                 reviewed_by = ?,
                 reviewed_at = ?
             WHERE report_id = ? AND id != ? AND status = 'pending'`
          )
          .run(reviewerName, now, claim.reportId, claimId);
      } else if (claim.matchId) {
        const remainingPending = this.db
          .prepare(
            `SELECT COUNT(*) as count FROM claims WHERE match_id = ? AND status = 'pending'`
          )
          .get(claim.matchId) as { count: number };
        if (remainingPending.count === 0) {
          this.db
            .prepare(`UPDATE matches SET status = 'potential' WHERE id = ? AND status = 'claimed'`)
            .run(claim.matchId);
        }
      }
    });

    tx();
    return this.getClaimById(claimId, true);
  }

  public createNotification(input: {
    userId: string;
    title: string;
    message: string;
    type: NotificationType;
    relatedMatchId?: string | null;
    relatedReportId?: string | null;
  }): NotificationRecord {
    const id = `ntf_${crypto.randomBytes(6).toString('hex')}`;
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO notifications (
          id, user_id, title, message, type, related_match_id, related_report_id, is_read, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        id,
        input.userId,
        input.title,
        input.message,
        input.type,
        input.relatedMatchId || null,
        input.relatedReportId || null,
        createdAt
      );
    return {
      id,
      userId: input.userId,
      title: input.title,
      message: input.message,
      type: input.type,
      relatedMatchId: input.relatedMatchId || null,
      relatedReportId: input.relatedReportId || null,
      isRead: false,
      createdAt,
    };
  }

  public getAdminUserIds(): string[] {
    const rows = this.db
      .prepare(`SELECT id FROM users WHERE role = 'admin'`)
      .all() as { id: string }[];
    return rows.map((r) => r.id);
  }

  public listNotifications(userId: string): NotificationRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`
      )
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      message: String(r.message),
      type: r.type as NotificationType,
      relatedMatchId: r.related_match_id ? String(r.related_match_id) : null,
      relatedReportId: r.related_report_id ? String(r.related_report_id) : null,
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at),
    }));
  }

  public markNotificationRead(id: string, userId: string): boolean {
    const result = this.db
      .prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
      .run(id, userId);
    return result.changes > 0;
  }

  public markAllNotificationsRead(userId: string): void {
    this.db
      .prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?')
      .run(userId);
  }

  public getStats(): DashboardStats {
    const openLost = (
      this.db
        .prepare(
          `SELECT COUNT(*) as count FROM reports WHERE type = 'lost' AND status IN ('open', 'matched')`
        )
        .get() as { count: number }
    ).count;
    const openFound = (
      this.db
        .prepare(
          `SELECT COUNT(*) as count FROM reports WHERE type = 'found' AND status IN ('open', 'matched')`
        )
        .get() as { count: number }
    ).count;
    const potentialMatches = (
      this.db
        .prepare(
          `SELECT COUNT(*) as count FROM matches WHERE status IN ('potential', 'claimed')`
        )
        .get() as { count: number }
    ).count;
    const pendingClaims = (
      this.db
        .prepare(`SELECT COUNT(*) as count FROM claims WHERE status = 'pending'`)
        .get() as { count: number }
    ).count;
    const recoveredItems = (
      this.db
        .prepare(`SELECT COUNT(*) as count FROM reports WHERE status = 'recovered'`)
        .get() as { count: number }
    ).count;
    const flaggedReports = (
      this.db
        .prepare(`SELECT COUNT(*) as count FROM reports WHERE status = 'flagged'`)
        .get() as { count: number }
    ).count;

    return {
      openLost,
      openFound,
      potentialMatches,
      pendingClaims,
      recoveredItems,
      flaggedReports,
    };
  }
}
