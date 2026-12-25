export type CaseState =
  'OPEN' | 'IN_REVIEW' | 'REPAIRED' | 'VERIFIED' | 'CLOSED';

/** The only list of allowed case state changes. */
const allowedChanges: Record<CaseState, readonly CaseState[]> = {
  OPEN: ['REPAIRED', 'IN_REVIEW', 'CLOSED'],
  IN_REVIEW: ['REPAIRED', 'CLOSED'],
  REPAIRED: ['VERIFIED', 'IN_REVIEW'],
  VERIFIED: [],
  CLOSED: [],
};

export function canChangeCaseState(from: CaseState, to: CaseState): boolean {
  return allowedChanges[from].includes(to);
}
