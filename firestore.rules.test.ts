/**
 * Phase 0 / Phase 5 Security Rules Verification Spec
 * Documents the 12 "Dirty Dozen" adversarial test cases enforced by firestore.rules.
 * Run against Firebase Local Emulator Suite when @firebase/rules-unit-testing is available.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_SECURITY_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Category Create',
    path: '/categories/hacked',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { name: 'Hacked', color: 'blue', sortOrder: 0, rawText: '', itemCount: 0, isPublic: true },
  },
  {
    id: 2,
    name: 'Unverified Admin Email Spoof',
    path: '/settings/store',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { shopName: 'Spoofed Shop', hotline: '', zaloFooter: '', isPublic: true },
  },
  {
    id: 3,
    name: 'Shadow Field Injection on Category',
    path: '/categories/man-hinh',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { name: 'Màn hình', color: 'blue', sortOrder: 0, rawText: '', itemCount: 0, isPublic: true, isSuperSecret: true },
  },
  {
    id: 4,
    name: 'Shadow Update on PriceItem',
    path: '/priceItems/item-1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { discountOverride: 99 },
  },
  {
    id: 5,
    name: 'ID Poisoning on Category',
    path: '/categories/invalid$id!spaces',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Orphaned PriceItem Without Parent Category',
    path: '/priceItems/orphan-1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { categoryId: 'non-existent-category', modelName: 'iPhone 15', priceRaw: '500k', prices: ['500k'] },
  },
  {
    id: 7,
    name: 'Client Timestamp Forgery',
    path: '/categories/pin',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z', updatedAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 8,
    name: 'Immutability Violation on createdAt',
    path: '/categories/pin',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Identity Spoofing on updatedBy',
    path: '/categories/pin',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { updatedBy: 'someone-elses-uid' },
  },
  {
    id: 10,
    name: 'Array Overflow and Type Poisoning on prices',
    path: '/priceItems/item-poison',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { prices: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  },
  {
    id: 11,
    name: 'RBAC / PII List Attempt on admins',
    path: '/admins',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Self-Assigned Admin Escalation',
    path: '/admins/attacker-uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { email: 'attacker@example.com', role: 'admin' },
  },
];
