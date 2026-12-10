import type { UserRole } from '../types';

interface WriteAccessState {
  role: UserRole;
  actorUid: string | null;
  ledgerUid: string | null;
}

let currentWriteAccessState: WriteAccessState = {
  role: 'owner',
  actorUid: null,
  ledgerUid: null,
};

export function setWriteAccessState(next: WriteAccessState): void {
  currentWriteAccessState = { ...next };
}

export function getWriteAccessState(): WriteAccessState {
  return currentWriteAccessState;
}

export function isWriteAllowed(): boolean {
  if (currentWriteAccessState.role === 'viewer') return false;
  if (
    currentWriteAccessState.actorUid &&
    currentWriteAccessState.ledgerUid &&
    currentWriteAccessState.actorUid !== currentWriteAccessState.ledgerUid
  ) {
    return false;
  }
  return true;
}

export function assertCanWrite(actionName = 'modify this ledger'): void {
  if (!isWriteAllowed()) {
    throw new Error(
      `Read-Only Viewer Mode: Your account does not have permission to ${actionName}.`
    );
  }
}
