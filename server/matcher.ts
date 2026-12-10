import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import type {
  MatchEngine,
  MatchReasonBreakdown,
  Report,
} from '../src/types.ts';

export interface PairMatchEvaluation {
  score: number;
  summary: string;
  reasons: string[];
  breakdown: MatchReasonBreakdown;
  engine: MatchEngine;
  fallbackReason: string | null;
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'near', 'my', 'is', 'was', 'left', 'found', 'lost',
  'item', 'that', 'this', 'it', 'has', 'have', 'had', 'around', 'after',
]);

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function dateProximityScore(dateA: string, dateB: string): { score: number; daysDiff: number } {
  const tA = Date.parse(dateA);
  const tB = Date.parse(dateB);
  if (Number.isNaN(tA) || Number.isNaN(tB)) {
    return { score: 50, daysDiff: 999 };
  }
  const daysDiff = Math.abs(tA - tB) / (1000 * 60 * 60 * 24);
  if (daysDiff <= 1) return { score: 100, daysDiff };
  if (daysDiff <= 3) return { score: 85, daysDiff };
  if (daysDiff <= 7) return { score: 65, daysDiff };
  if (daysDiff <= 14) return { score: 40, daysDiff };
  return { score: 15, daysDiff };
}

export function computeFallbackMatch(
  lost: Report,
  found: Report,
  fallbackReason: string
): PairMatchEvaluation {
  const categoryExact = lost.category.toLowerCase() === found.category.toLowerCase();
  const categoryScore = categoryExact ? 100 : 20;

  const lostTokens = tokenize(
    `${lost.title} ${lost.description} ${lost.distinctiveFeatures}`
  );
  const foundTokens = tokenize(
    `${found.title} ${found.description} ${found.distinctiveFeatures}`
  );
  const overlapRatio = jaccardSimilarity(lostTokens, foundTokens);
  const descriptionScore = Math.min(100, Math.round(overlapRatio * 145));

  const sameLocation =
    lost.location.toLowerCase().trim() === found.location.toLowerCase().trim();
  const { score: timeScore, daysDiff } = dateProximityScore(
    lost.eventDate,
    found.eventDate
  );
  const locationScore = sameLocation ? 100 : 35;
  const locationTimeScore = Math.round(locationScore * 0.55 + timeScore * 0.45);

  const bothHaveImages = Boolean(lost.imageDataUrl && found.imageDataUrl);
  const sameAssetPath =
    bothHaveImages && lost.imageDataUrl === found.imageDataUrl;
  const visualScore = sameAssetPath ? 90 : 0;

  const weighted = bothHaveImages && sameAssetPath
    ? categoryScore * 0.22 +
      descriptionScore * 0.42 +
      locationTimeScore * 0.22 +
      visualScore * 0.14
    : categoryScore * 0.25 + descriptionScore * 0.48 + locationTimeScore * 0.27;

  const score = Math.max(0, Math.min(100, Math.round(weighted)));

  const sharedTerms = [...lostTokens].filter((t) => foundTokens.has(t)).slice(0, 6);
  const reasons: string[] = [];

  if (categoryExact) {
    reasons.push(`Category match: Both reports are classified under ${lost.category}.`);
  } else {
    reasons.push(
      `Category mismatch: Lost item is ${lost.category} while found item is ${found.category}.`
    );
  }

  if (sharedTerms.length > 0) {
    reasons.push(
      `Description & feature overlap (${descriptionScore}%): Shared descriptors include ${sharedTerms.join(', ')}.`
    );
  } else {
    reasons.push('Limited keyword overlap between item titles and descriptions.');
  }

  if (sameLocation) {
    reasons.push(
      `Campus location match: Both incidents occurred at ${lost.location} (${daysDiff.toFixed(0)} day(s) apart).`
    );
  } else {
    reasons.push(
      `Different campus buildings (${lost.location} vs. ${found.location}), ${daysDiff <= 30 ? `${daysDiff.toFixed(0)} day(s) apart` : 'dates widely separated'}.`
    );
  }

  if (bothHaveImages) {
    reasons.push(
      'Note: Fallback heuristic engine cannot run visual photo inspection; connect Gemini AI for multimodal image comparison.'
    );
  }

  const summary =
    score >= 70
      ? `Strong deterministic alignment (${score}/100) across ${categoryExact ? 'category, ' : ''}keywords, and campus proximity. Human verification required.`
      : `Partial deterministic overlap (${score}/100) evaluated by fallback matcher. Review details carefully.`;

  return {
    score,
    summary,
    reasons,
    breakdown: {
      categoryScore,
      descriptionScore,
      visualScore,
      locationTimeScore,
      visualAnalyzed: false,
    },
    engine: 'fallback',
    fallbackReason,
  };
}

function loadImageInlinePart(
  imageDataUrl: string | null
): { inlineData: { mimeType: string; data: string } } | null {
  if (!imageDataUrl) return null;

  if (imageDataUrl.startsWith('data:image/')) {
    const match = imageDataUrl.match(
      /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/
    );
    if (!match) return null;
    const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
    return {
      inlineData: {
        mimeType,
        data: match[2],
      },
    };
  }

  if (imageDataUrl.startsWith('/src/assets/images/')) {
    const filename = path.basename(imageDataUrl);
    if (!/^[a-z0-9_.-]+\.(jpg|jpeg|png|webp)$/i.test(filename)) {
      return null;
    }
    const candidateDirs = [
      path.resolve(process.cwd(), 'src', 'assets', 'images'),
      path.resolve(process.cwd(), 'dist', 'src', 'assets', 'images'),
    ];
    for (const baseDir of candidateDirs) {
      const resolved = path.resolve(baseDir, filename);
      if (
        resolved.startsWith(baseDir + path.sep) &&
        fs.existsSync(resolved)
      ) {
        const bytes = fs.readFileSync(resolved);
        const ext = path.extname(filename).toLowerCase();
        const mimeType =
          ext === '.png'
            ? 'image/png'
            : ext === '.webp'
              ? 'image/webp'
              : 'image/jpeg';
        return {
          inlineData: {
            mimeType,
            data: bytes.toString('base64'),
          },
        };
      }
    }
  }

  return null;
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export async function evaluateReportPair(
  lost: Report,
  found: Report,
  options: { forceFallback?: boolean } = {}
): Promise<PairMatchEvaluation> {
  if (options.forceFallback || !isGeminiConfigured()) {
    return computeFallbackMatch(
      lost,
      found,
      options.forceFallback
        ? 'Deterministic fallback mode requested.'
        : 'GEMINI_API_KEY is not configured; evaluated with deterministic similarity fallback.'
    );
  }

  try {
    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const lostImage = loadImageInlinePart(lost.imageDataUrl);
    const foundImage = loadImageInlinePart(found.imageDataUrl);

    const promptText = `You are a careful Lost & Found detective evaluating whether a LOST item report and a FOUND item report could refer to the same physical belonging on a university campus.
Compare category, item descriptions, distinctive marks, dates, campus locations, and any attached photographs.
Be conservative and honest: never assume two items are the same just because they share a broad category (e.g., laptop vs water bottle is 0-10; different colors/brands lower the score).
Remember: even a 95/100 score is a POTENTIAL match awaiting human ownership verification, never a confirmed match.

LOST REPORT:
- Title: ${lost.title}
- Category: ${lost.category}
- Location Lost: ${lost.location}
- Date Lost: ${lost.eventDate}
- Description: ${lost.description}
- Distinctive Features: ${lost.distinctiveFeatures || 'None specified'}
- Image Attached: ${lostImage ? 'Yes (first image below)' : 'No'}

FOUND REPORT:
- Title: ${found.title}
- Category: ${found.category}
- Location Found: ${found.location}
- Date Found: ${found.eventDate}
- Description: ${found.description}
- Distinctive Features: ${found.distinctiveFeatures || 'None specified'}
- Image Attached: ${foundImage ? `Yes (${lostImage ? 'second' : 'first'} image below)` : 'No'}

Return structured JSON with:
- score: overall 0-100 match confidence integer
- summary: concise 1-2 sentence explanation noting key evidence and missing info if any
- reasons: 2-4 concise bullet reasons explaining why they might or might not match
- categoryScore: 0-100
- descriptionScore: 0-100
- visualScore: 0-100 (0 if fewer than 2 photos or visual analysis not possible)
- locationTimeScore: 0-100
- visualAnalyzed: boolean indicating whether both photos or a photo vs description were visually inspected`;

    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [{ text: promptText }];
    if (lostImage) parts.push(lostImage);
    if (foundImage) parts.push(foundImage);

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            summary: { type: Type.STRING },
            reasons: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            categoryScore: { type: Type.INTEGER },
            descriptionScore: { type: Type.INTEGER },
            visualScore: { type: Type.INTEGER },
            locationTimeScore: { type: Type.INTEGER },
            visualAnalyzed: { type: Type.BOOLEAN },
          },
          required: [
            'score',
            'summary',
            'reasons',
            'categoryScore',
            'descriptionScore',
            'visualScore',
            'locationTimeScore',
            'visualAnalyzed',
          ],
        },
      },
    });

    const raw = (response.text ?? '').trim();
    if (!raw) {
      throw new Error('Empty JSON response from Gemini model');
    }
    const parsed = JSON.parse(raw) as {
      score: number;
      summary: string;
      reasons: string[];
      categoryScore: number;
      descriptionScore: number;
      visualScore: number;
      locationTimeScore: number;
      visualAnalyzed: boolean;
    };

    const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));

    return {
      score: clamp(parsed.score),
      summary: String(parsed.summary || 'AI evaluation complete.'),
      reasons: Array.isArray(parsed.reasons)
        ? parsed.reasons.slice(0, 5).map(String)
        : ['Evaluated semantically by Gemini multimodal matcher.'],
      breakdown: {
        categoryScore: clamp(parsed.categoryScore),
        descriptionScore: clamp(parsed.descriptionScore),
        visualScore: clamp(parsed.visualScore),
        locationTimeScore: clamp(parsed.locationTimeScore),
        visualAnalyzed: Boolean(parsed.visualAnalyzed && (lostImage || foundImage)),
      },
      engine: 'gemini',
      fallbackReason: null,
    };
  } catch (err) {
    const reason =
      err instanceof Error ? err.message : 'Gemini AI service error';
    return computeFallbackMatch(
      lost,
      found,
      `Gemini AI unavailable (${reason.slice(0, 120)}); evaluated with deterministic similarity fallback.`
    );
  }
}
