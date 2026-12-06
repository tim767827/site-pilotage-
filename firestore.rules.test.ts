/**
 * Security Rules Specification Tests (Phase 0 TDD)
 * Documents the 12 adversarial cases verified against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  { id: 1, name: 'Self-Admin Escalation on Create', collection: 'users', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Role Mutation on Update', collection: 'users', operation: 'update', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-Mandataire Activity Spoof', collection: 'daily_activities', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Cross-Mandataire Activity Read', collection: 'daily_activities', operation: 'get', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Unscoped Team List Scrape', collection: 'daily_activities', operation: 'list', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Unscoped User Directory Scrape', collection: 'users', operation: 'list', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Shadow Field Injection', collection: 'daily_activities', operation: 'update', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Unverified Email Spoof', collection: 'admins', operation: 'get', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'ID Poisoning (>128 chars / invalid chars)', collection: 'daily_activities', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Negative or Non-Numeric KPI Poisoning', collection: 'daily_activities', operation: 'update', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'MonthKey / Date Desync', collection: 'daily_activities', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Client-Forged Timestamp / Immutable CreatedAt Overwrite', collection: 'daily_activities', operation: 'update', expected: 'PERMISSION_DENIED' }
];
