import { DuplicateMatch, FinancialDocument } from '../types';
import type { DuplicatePair } from '../types/intelligence';

export interface DuplicateCandidate {
  id?: string;
  documentHash?: string;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number;
  currency: string;
  descriptionText?: string;
}

function normalize(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function tokenize(value: string | undefined): Set<string> {
  const words = (value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const w of a) {
    if (b.has(w)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function daysBetweenIso(a: string | undefined, b: string | undefined): number | null {
  if (!a || !b) return null;
  const msA = Date.parse(a);
  const msB = Date.parse(b);
  if (Number.isNaN(msA) || Number.isNaN(msB)) return null;
  return Math.abs(Math.round((msA - msB) / 86_400_000));
}

function docDescriptionText(doc: FinancialDocument): string {
  const parts = [doc.vendorName, doc.fileName, doc.notes ?? ''];
  if (Array.isArray(doc.lineItems)) {
    parts.push(...doc.lineItems.map((li) => li.description));
  }
  return parts.join(' ');
}

function scorePair(
  candidate: DuplicateCandidate,
  doc: FinancialDocument
): { score: number; classification: 'exact' | 'possible'; reasons: string[] } | null {
  let score = 0;
  let exact = false;
  const reasons: string[] = [];

  if (candidate.documentHash && doc.documentHash && candidate.documentHash === doc.documentHash) {
    score = 100;
    exact = true;
    reasons.push('Identical file content (SHA-256 hash)');
  }

  const normVendor = normalize(candidate.vendorName);
  const docVendor = normalize(doc.vendorName);
  const normRef = normalize(candidate.invoiceNumber);
  const docRef = normalize(doc.invoiceNumber);

  const sameVendor = Boolean(normVendor && docVendor && normVendor === docVendor);
  const sameRef = Boolean(normRef && docRef && normRef === docRef);
  const sameDate = Boolean(candidate.invoiceDate && doc.invoiceDate === candidate.invoiceDate);
  const dayGap = daysBetweenIso(candidate.invoiceDate, doc.invoiceDate);
  const sameCurrency = candidate.currency.toUpperCase() === doc.currency.toUpperCase();
  const sameAmount =
    sameCurrency &&
    Math.abs(candidate.totalAmount - doc.totalAmount) <= 0.05 &&
    candidate.totalAmount > 0;

  if (sameRef && sameVendor) {
    score = Math.max(score, 95);
    exact = true;
    reasons.push('Same vendor and invoice/receipt number');
  } else if (sameRef && normRef.length >= 4) {
    score = Math.max(score, 72);
    reasons.push('Matching invoice/receipt number');
  }

  if (sameVendor && sameDate && sameAmount) {
    score = Math.max(score, 92);
    exact = true;
    reasons.push('Same vendor, date, and total amount');
  } else if (sameVendor && sameAmount && dayGap !== null && dayGap <= 14) {
    score = Math.max(score, 70);
    reasons.push(`Same vendor and amount within ${dayGap} day${dayGap === 1 ? '' : 's'}`);
  } else if (sameVendor && sameAmount) {
    score = Math.max(score, 58);
    reasons.push('Same vendor and total amount');
  }

  if (candidate.descriptionText) {
    const sim = jaccardSimilarity(
      tokenize(candidate.descriptionText),
      tokenize(docDescriptionText(doc))
    );
    if (sameVendor && sim >= 0.65 && sameCurrency && Math.abs(candidate.totalAmount - doc.totalAmount) <= Math.max(1, doc.totalAmount * 0.02)) {
      score = Math.max(score, 68);
      reasons.push(`Similar line-item descriptions (${Math.round(sim * 100)}% overlap)`);
    } else if (!sameVendor && sim >= 0.78 && sameAmount) {
      score = Math.max(score, 60);
      reasons.push(`High description similarity (${Math.round(sim * 100)}% overlap) with matching amount`);
    }
  }

  if (score < 55) return null;
  return {
    score: Math.min(100, score),
    classification: exact || score >= 90 ? 'exact' : 'possible',
    reasons,
  };
}

/**
 * Deterministic duplicate detector comparing content hash, invoice/receipt reference,
 * vendor name, document date, total amount, and description similarity.
 * Never auto-deletes or merges records.
 */
export function detectDuplicates(
  candidate: DuplicateCandidate,
  existingDocuments: FinancialDocument[]
): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];

  for (const doc of existingDocuments) {
    if (candidate.id && doc.id === candidate.id) continue;
    const result = scorePair(candidate, doc);
    if (!result) continue;

    matches.push({
      documentId: doc.id,
      fileName: doc.fileName,
      vendorName: doc.vendorName,
      invoiceNumber: doc.invoiceNumber,
      invoiceDate: doc.invoiceDate,
      totalAmount: doc.totalAmount,
      currency: doc.currency,
      score: result.score,
      reasons: result.reasons,
    });
  }

  return matches.sort((a, b) => b.score - a.score);
}

/**
 * Workspace-wide duplicate intelligence returning side-by-side pairs
 * differentiated as 'exact' vs 'possible'. Never mutates or deletes records.
 */
export function detectDuplicatePairs(documents: FinancialDocument[]): DuplicatePair[] {
  const pairs: DuplicatePair[] = [];
  const sorted = [...documents].sort((a, b) => {
    const cmp = a.invoiceDate.localeCompare(b.invoiceDate);
    return cmp !== 0 ? cmp : a.createdAt.localeCompare(b.createdAt);
  });

  for (let i = 0; i < sorted.length; i += 1) {
    const original = sorted[i];
    const originalDesc = docDescriptionText(original);
    for (let j = i + 1; j < sorted.length; j += 1) {
      const candidate = sorted[j];
      const result = scorePair(
        {
          id: candidate.id,
          documentHash: candidate.documentHash,
          vendorName: candidate.vendorName,
          invoiceNumber: candidate.invoiceNumber,
          invoiceDate: candidate.invoiceDate,
          totalAmount: candidate.totalAmount,
          currency: candidate.currency,
          descriptionText: docDescriptionText(candidate),
        },
        {
          ...original,
          notes: originalDesc,
        }
      );

      if (!result) continue;
      pairs.push({
        id: `dup-${original.id}-${candidate.id}`,
        classification: result.classification,
        score: result.score,
        originalDocId: original.id,
        duplicateDocId: candidate.id,
        original,
        duplicate: candidate,
        reasons: result.reasons,
      });
    }
  }

  return pairs.sort((a, b) => {
    if (a.classification !== b.classification) {
      return a.classification === 'exact' ? -1 : 1;
    }
    return b.score - a.score;
  });
}
