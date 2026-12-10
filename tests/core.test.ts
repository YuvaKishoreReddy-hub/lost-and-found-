import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createApp, validateImageDataUrl } from '../server/app.ts';

describe('The Lost & Found Detective — Core Workflows', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void>;
  let studentToken = '';
  let adminToken = '';
  let createdLostId = '';
  let createdFoundId = '';
  let createdMatchId = '';
  let createdClaimId = '';

  before(async () => {
    const { app } = createApp({
      dbPath: ':memory:',
      forceFallbackMatcher: true,
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );

    const studentRes = await fetch(`${baseUrl}/api/auth/demo-switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'user' }),
    });
    const studentJson = (await studentRes.json()) as { token: string };
    studentToken = studentJson.token;

    const adminRes = await fetch(`${baseUrl}/api/auth/demo-switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    const adminJson = (await adminRes.json()) as { token: string };
    adminToken = adminJson.token;
  });

  after(async () => {
    await closeServer();
  });

  it('validates image MIME types and 4 MB size limits', () => {
    const validPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    assert.equal(validateImageDataUrl(validPng).valid, true);

    const invalidSvg = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';
    assert.equal(validateImageDataUrl(invalidSvg).valid, false);

    const oversized = `data:image/png;base64,${'A'.repeat(6 * 1024 * 1024)}`;
    assert.equal(validateImageDataUrl(oversized).valid, false);
  });

  it('1-3. submits lost & found reports, persists them, and strips private fields publicly', async () => {
    const lostRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`,
      },
      body: JSON.stringify({
        type: 'lost',
        title: 'Titanium Mechanical Pencil Case',
        description:
          'Matte charcoal aluminum mechanical pencil case lost near Engineering Quad room 105 with engraved initials.',
        category: 'Books & Notes',
        location: 'Engineering Quad',
        eventDate: '2026-12-09',
        distinctiveFeatures: 'Laser-etched triangle logo on lid',
        verificationQuestion: 'What initials are engraved inside the magnetic lid?',
        verificationAnswer: 'M.L. 2026 inside lid',
        contactInfo: 'maya.lin@campus.edu',
        imageDataUrl: null,
      }),
    });
    assert.equal(lostRes.status, 201);
    const lostBody = (await lostRes.json()) as { report: { id: string } };
    createdLostId = lostBody.report.id;

    // Public listing must NOT leak verificationAnswer or other users' contactInfo
    const publicRes = await fetch(`${baseUrl}/api/reports?q=Titanium`);
    assert.equal(publicRes.status, 200);
    const publicJson = (await publicRes.json()) as {
      reports: Array<Record<string, unknown>>;
    };
    assert.equal(publicJson.reports.length, 1);
    assert.equal(publicJson.reports[0].verificationAnswer, undefined);
    assert.equal(publicJson.reports[0].contactInfo, undefined);

    // Submit matching found report
    const foundRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        type: 'found',
        title: 'Charcoal Aluminum Pencil Case',
        description:
          'Found a matte charcoal titanium pencil case in Engineering Quad room 105 with a small triangle logo.',
        category: 'Books & Notes',
        location: 'Engineering Quad',
        eventDate: '2026-12-10',
        distinctiveFeatures: 'Triangle laser etching on top lid',
        verificationQuestion: 'Which initials are engraved inside the magnetic lid?',
        verificationAnswer: 'M.L. 2026',
        contactInfo: 'eng-desk@campus.edu',
        imageDataUrl: null,
      }),
    });
    assert.equal(foundRes.status, 201);
    const foundBody = (await foundRes.json()) as {
      report: { id: string };
      matchesCreated: Array<{
        id: string;
        score: number;
        status: string;
        engine: string;
        reasons: string[];
      }>;
    };
    createdFoundId = foundBody.report.id;

    // 4-5. Match generated with score 0-100, reasons, fallback label, and NEVER auto-confirmed
    assert.ok(foundBody.matchesCreated.length >= 1);
    const topMatch = foundBody.matchesCreated[0];
    createdMatchId = topMatch.id;
    assert.ok(topMatch.score >= 55 && topMatch.score <= 100);
    assert.equal(topMatch.status, 'potential');
    assert.equal(topMatch.engine, 'fallback');
    assert.ok(topMatch.reasons.length >= 2);
  });

  it('6. submits ownership claim and protects private answers from non-admins', async () => {
    const claimRes = await fetch(`${baseUrl}/api/claims`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`,
      },
      body: JSON.stringify({
        matchId: createdMatchId,
        reportId: createdFoundId,
        claimantContact: 'maya.lin@campus.edu',
        verificationResponse: 'M.L. 2026 engraved inside the magnetic lid',
        notes: 'Can show student ID at pickup',
      }),
    });
    assert.equal(claimRes.status, 201);
    const claimBody = (await claimRes.json()) as {
      claim: Record<string, unknown>;
    };
    createdClaimId = String(claimBody.claim.id);
    assert.equal(claimBody.claim.status, 'pending');
    assert.equal(claimBody.claim.expectedVerificationAnswer, undefined);

    // Duplicate pending claim should return 409
    const dupRes = await fetch(`${baseUrl}/api/claims`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`,
      },
      body: JSON.stringify({
        matchId: createdMatchId,
        reportId: createdFoundId,
        claimantContact: 'maya.lin@campus.edu',
        verificationResponse: 'M.L. 2026',
        notes: '',
      }),
    });
    assert.equal(dupRes.status, 409);

    // Regular user cannot review claims (403)
    const forbidRes = await fetch(`${baseUrl}/api/claims/${createdClaimId}/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`,
      },
      body: JSON.stringify({ decision: 'approved', adminNotes: 'Self approve' }),
    });
    assert.equal(forbidRes.status, 403);
  });

  it('7-9. admin reviews & approves claim, marks items recovered, and sends notifications', async () => {
    // Admin sees expected private answer alongside claimant answer
    const adminClaimsRes = await fetch(`${baseUrl}/api/claims`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminClaimsRes.status, 200);
    const adminClaimsJson = (await adminClaimsRes.json()) as {
      claims: Array<{ id: string; expectedVerificationAnswer?: string }>;
    };
    const target = adminClaimsJson.claims.find((c) => c.id === createdClaimId);
    assert.ok(target?.expectedVerificationAnswer?.includes('M.L. 2026'));

    const approveRes = await fetch(`${baseUrl}/api/claims/${createdClaimId}/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        decision: 'approved',
        adminNotes: 'Verified engraving matches report.',
      }),
    });
    assert.equal(approveRes.status, 200);
    const approvedJson = (await approveRes.json()) as {
      claim: { status: string };
    };
    assert.equal(approvedJson.claim.status, 'approved');

    // Match should now be confirmed & both reports recovered
    const matchRes = await fetch(`${baseUrl}/api/matches/${createdMatchId}`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    const matchJson = (await matchRes.json()) as {
      match: {
        status: string;
        lostReport: { status: string };
        foundReport: { status: string };
      };
    };
    assert.equal(matchJson.match.status, 'confirmed');
    assert.equal(matchJson.match.lostReport.status, 'recovered');
    assert.equal(matchJson.match.foundReport.status, 'recovered');

    // Claimant received claim_approved notification
    const notifRes = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    const notifJson = (await notifRes.json()) as {
      notifications: Array<{ type: string; relatedMatchId: string | null }>;
    };
    assert.ok(
      notifJson.notifications.some(
        (n) => n.type === 'claim_approved' && n.relatedMatchId === createdMatchId
      )
    );
  });

  it('admin can flag suspicious reports and reject invalid claims', async () => {
    const flagRes = await fetch(`${baseUrl}/api/reports/${createdLostId}/moderate`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ action: 'flag', reason: 'Duplicate entry test' }),
    });
    assert.equal(flagRes.status, 200);

    // Public search no longer returns flagged report
    const pubRes = await fetch(`${baseUrl}/api/reports?q=Titanium%20Mechanical`);
    const pubJson = (await pubRes.json()) as { reports: Array<{ id: string }> };
    assert.equal(
      pubJson.reports.some((r) => r.id === createdLostId),
      false
    );

    // Admin can reject pending sample claim
    const rejectRes = await fetch(`${baseUrl}/api/claims/clm_headphones_01/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        decision: 'rejected',
        adminNotes: 'Incorrect Bluetooth pairing name provided.',
      }),
    });
    assert.equal(rejectRes.status, 200);
    const rejectJson = (await rejectRes.json()) as {
      claim: { status: string };
    };
    assert.equal(rejectJson.claim.status, 'rejected');
  });
});
