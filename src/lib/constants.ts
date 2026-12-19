import roster from '../data/roster.json';

export type CandidateId = string;
export type JudgeId = 'judge1' | 'judge2' | 'judge3' | 'judge4';

export interface Candidate {
  id: CandidateId;
  name: string;
  region: string;
}

export interface JudgeInfo {
  id: JudgeId;
  name: string;
  hash: string;
}

export type ScoreMap = Record<string, number>;

export interface OrganizerConfigData {
  salt: string;
  verifier: string;
  publicKeySpki: string;
  wrappedPrivateKey: string;
  wrapIv: string;
  createdAt?: unknown;
}

export interface EncryptedBallotData {
  judgeId: JudgeId;
  judgeName: string;
  judgeCipher: string;
  judgeIv: string;
  judgeSalt: string;
  organizerCipher: string;
  organizerIv: string;
  organizerWrappedKey: string;
  submittedCount: number;
  updatedAt?: unknown;
}

export interface DecryptedJudgeBallot {
  judgeId: JudgeId;
  judgeName: string;
  scores: ScoreMap;
  submittedCount: number;
}

export interface SettingsStateData {
  revealed: boolean;
  judgedCount: number;
  updatedAt?: unknown;
}

export interface StandingsPublicData {
  revealed: boolean;
  judgedCount: number;
  averages: ScoreMap;
  updatedAt?: unknown;
}

export interface StandingRow {
  candidate: Candidate;
  judgeCount: number;
  overall: number | null;
}

export const TOP_CUTOFF: number = roster.topCutoff;
export const CANDIDATES: readonly Candidate[] = roster.candidates as Candidate[];
export const CANDIDATE_IDS: readonly string[] = CANDIDATES.map((c) => c.id);
export const JUDGES: readonly JudgeInfo[] = roster.judges as JudgeInfo[];
export const JUDGE_IDS: readonly JudgeId[] = JUDGES.map((j) => j.id);

const VALID_CANDIDATES = new Set(CANDIDATE_IDS);

export function formatScore(value: number): string {
  return (Math.round(value * 100) / 100).toFixed(2);
}

export function cleanScores(raw: unknown): ScoreMap {
  const result: ScoreMap = {};
  if (!raw || typeof raw !== 'object') return result;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (
      VALID_CANDIDATES.has(k) &&
      typeof v === 'number' &&
      Number.isFinite(v) &&
      v >= 0 &&
      v <= 100
    ) {
      result[k] = Math.round(v * 10000) / 10000;
    }
  }
  return result;
}

export function computeStandingsFromScores(
  ballots: Partial<Record<JudgeId, DecryptedJudgeBallot>>
): { rows: StandingRow[]; judgedCount: number; averages: ScoreMap } {
  const averages: ScoreMap = {};
  const docsList = Object.values(ballots).filter(
    (d): d is DecryptedJudgeBallot => Boolean(d && d.scores)
  );

  const rows: StandingRow[] = CANDIDATES.map((candidate) => {
    const nums: number[] = [];
    for (const entry of docsList) {
      const val = entry.scores[candidate.id];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100) {
        nums.push(val);
      }
    }
    const overall = nums.length
      ? Math.round((nums.reduce((sum, n) => sum + n, 0) / nums.length) * 10000) / 10000
      : null;
    if (overall !== null) {
      averages[candidate.id] = overall;
    }
    return { candidate, judgeCount: nums.length, overall };
  });

  const judgedCount = docsList.filter(
    (d) => Object.keys(cleanScores(d.scores)).length > 0
  ).length;
  return { rows, judgedCount, averages };
}

export function buildRowsFromAverages(averages: ScoreMap): StandingRow[] {
  return CANDIDATES.map((candidate) => {
    const val = averages[candidate.id];
    const overall =
      typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100 ? val : null;
    return { candidate, judgeCount: overall === null ? 0 : 1, overall };
  });
}

export function sortStandingRows(rows: StandingRow[]): StandingRow[] {
  return [...rows].sort((a, b) => {
    if (a.overall === null && b.overall === null) return 0;
    if (a.overall === null) return 1;
    if (b.overall === null) return -1;
    return Math.round(b.overall * 100) - Math.round(a.overall * 100);
  });
}

export function averagesEqual(a: ScoreMap, b: ScoreMap): boolean {
  for (const id of CANDIDATE_IDS) {
    const va = typeof a[id] === 'number' ? Math.round(a[id] * 100) : null;
    const vb = typeof b[id] === 'number' ? Math.round(b[id] * 100) : null;
    if (va !== vb) return false;
  }
  return true;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /quota exceeded/i.test(msg);
}

export function isPermissionDeniedError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: string })?.code ?? '';
  return (
    code === 'permission-denied' ||
    /permission[- ]denied|insufficient permissions/i.test(msg)
  );
}
