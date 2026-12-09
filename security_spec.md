# Security Specification: ExpTracker Personal Income & Expense Tracker

## 1. Data Invariants
1. **Owner-Only Private Ledger**: Documents under `/users/{userId}` and its subcollections (`entries`, `categories`, `accounts`, `monthlyConfigs`, `waqasLoans`, `recurringRules`) can only be read, queried, created, updated, or deleted when `request.auth != null` and `request.auth.uid == userId`.
2. **PII Isolation**: User email addresses and account identifiers live strictly in `/users/{userId}` and are never stored on `/sharedLedgers/{shareToken}` or `/sharedLedgers/{shareToken}/entries/{entryId}`.
3. **Capability-Token Read-Only Share**: `/sharedLedgers` has `allow list: if false` so tokens cannot be enumerated. Single-document `get` requires `enabled == true`. Subcollection `entries` requires `shareEnabled == true && resource.data.shareToken == shareToken` for reads, and all writes require verified ownership via `get(/databases/$(database)/documents/sharedLedgers/$(shareToken)).data.ownerId == request.auth.uid`.
4. **Immutable Ownership & Temporal Integrity**: `ownerId` / `uid` and `createdAt` are immutable after creation. `createdAt == request.time` on create and `updatedAt == request.time` on update.
5. **Strict Key & Value Boundaries**: Every entity enforces `keys().hasAll(...) && keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, positive finite numeric `amount`, enum `type` (`income` | `expense`) and `frequency` (`daily` | `weekly` | `monthly`), bounded `interval` (1..365) and `forecastMonths` (1..12), regex-validated `date` (`YYYY-MM-DD`) and `monthKey` (`YYYY-MM`), and bounded string/list lengths.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Private Write**: `create /users/userA/entries/e1` with `auth == null` -> `PERMISSION_DENIED`.
2. **Unauthenticated Recurring Rule Write**: `create /users/userA/recurringRules/r1` with `auth == null` -> `PERMISSION_DENIED`.
3. **Cross-User Private Read**: `get /users/userA/entries/e1` or `/users/userA/recurringRules/r1` with `auth.uid == 'userB'` -> `PERMISSION_DENIED`.
4. **Cross-User Spoofed OwnerId**: `create /users/userB/entries/e1` with `auth.uid == 'userB'` and `ownerId: 'userA'` -> `PERMISSION_DENIED`.
5. **Shadow Ghost Field Injection**: `create /users/userA/entries/e1` or `/users/userA/recurringRules/r1` with valid fields plus `isAdmin: true` -> `PERMISSION_DENIED`.
6. **Negative or Zero Amount / Interval Poisoning**: `create /users/userA/entries/e1` with `amount: -50`, or `recurringRules/r1` with `interval: 0` or `forecastMonths: 99` -> `PERMISSION_DENIED`.
7. **Client Timestamp Forgery**: `create /users/userA/entries/e1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
8. **Immutable Field Mutation**: `update /users/userA/entries/e1` or `/users/userA/recurringRules/r1` attempting to mutate `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
9. **Oversized String DoS**: `create /users/userA/entries/e1` with 500-char `description` (> 300 maxLength) -> `PERMISSION_DENIED`.
10. **Share Token Enumeration**: `list /sharedLedgers` by anonymous or non-owner user -> `PERMISSION_DENIED`.
11. **Viewer Write Escalation on Share**: `create` / `update` / `delete` `/sharedLedgers/tok123.../entries/e1` by anonymous user or `userB` -> `PERMISSION_DENIED`.
12. **Disabled Share Link Read**: `get /sharedLedgers/tok123...` when `enabled == false` -> `PERMISSION_DENIED`.

