/**
 * Firestore Security Rules Verification Suite (Dirty Dozen Adversarial Tests)
 * Spec matching security_spec.md and firestore.rules
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated private write', path: '/users/userA/entries/e1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unauthenticated recurring rule write', path: '/users/userA/recurringRules/r1', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-user private read', path: '/users/userA/entries/e1', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Spoofed ownerId on create', path: '/users/userB/entries/e1', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Shadow ghost field injection (isAdmin)', path: '/users/userA/entries/e1', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Negative or zero amount / invalid recurring interval', path: '/users/userA/recurringRules/r1', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Client timestamp forgery', path: '/users/userA/entries/e1', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Immutable ownerId/createdAt mutation', path: '/users/userA/recurringRules/r1', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Oversized description string (>300 chars)', path: '/users/userA/entries/e1', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Share token collection enumeration', path: '/sharedLedgers', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Viewer write escalation on shared ledger', path: '/sharedLedgers/tok1234567890abcd/entries/e1', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Read disabled share link', path: '/sharedLedgers/tok1234567890abcd', expected: 'PERMISSION_DENIED' },
  { id: 13, name: 'Cross-user university fee write', path: '/users/userA/universityFees/uf1', expected: 'PERMISSION_DENIED' },
  { id: 14, name: 'Transfer without destination account or self-transfer', path: '/users/userA/entries/e_transfer', expected: 'PERMISSION_DENIED' },
  { id: 15, name: 'Oversized attachment (>450KB) or invalid mimeType', path: '/users/userA/attachments/att1', expected: 'PERMISSION_DENIED' },
  { id: 16, name: 'University fee installment shadow field or >30 items', path: '/users/userA/universityFees/uf1', expected: 'PERMISSION_DENIED' },
  { id: 17, name: 'Authorized viewer write attempt on owner ledger', path: '/users/userA/entries/e1', expected: 'PERMISSION_DENIED' },
  { id: 18, name: 'Revoked viewer read attempt on owner ledger', path: '/users/userA/entries', expected: 'PERMISSION_DENIED' },
  { id: 19, name: 'Non-owner write or hijack on viewerAccess directory', path: '/viewerAccess/viewer@example.com', expected: 'PERMISSION_DENIED' },
] as const;

