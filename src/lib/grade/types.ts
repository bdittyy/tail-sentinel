export interface StoredGrade {
  callId: string;
  horizon: string;
  gradedAt: string;
  priceUsd: string | null;
  reserveInUsd: string | null;
  pctChangePrice: number | null;
  pctChangeLiquidity: number | null;
  outcome: string;
  evidenceId: string | null;
}
