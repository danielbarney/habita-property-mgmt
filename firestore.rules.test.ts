/**
 * Phase 0 Security Rules Test Suite Specification for PropVault.
 * Verifies all 12 "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED
 * against firestore.rules when executed with @firebase/rules-unit-testing & Firestore Emulator.
 */

export interface AdversarialTestCase {
  id: number;
  name: string;
  actor: { uid: string; email: string; emailVerified: boolean };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Cross-Tenant Read across properties',
    actor: { uid: 'user-a', email: 'a@example.com', emailVerified: true },
    operation: 'list',
    path: 'properties/oakwood-lofts-other/units',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on Ticket Create',
    actor: { uid: 'tenant-3b', email: 'tenant@example.com', emailVerified: true },
    operation: 'create',
    path: 'properties/oakwood-1/tickets/t-ghost',
    payload: {
      title: 'Leaky pipe',
      description: 'Under sink',
      category: 'Plumbing',
      priority: 'high',
      status: 'open',
      unitNumber: '3B',
      createdBy: 'tenant-3b',
      createdByName: 'Tenant',
      isApproved: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Spoofing on Invite',
    actor: { uid: 'spoof-uid', email: 'victim@example.com', emailVerified: false },
    operation: 'get',
    path: 'propertyInvites/inv-1',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'PII Blanket Read on another user profile',
    actor: { uid: 'user-a', email: 'a@example.com', emailVerified: true },
    operation: 'get',
    path: 'users/user-b',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Privilege Escalation on existing property member',
    actor: { uid: 'tenant-3b', email: 'tenant@example.com', emailVerified: true },
    operation: 'update',
    path: 'properties/oakwood-1/members/tenant-3b',
    payload: { role: 'admin' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Invite Role Tampering during acceptance',
    actor: { uid: 'invitee-1', email: 'invitee@example.com', emailVerified: true },
    operation: 'create',
    path: 'properties/sunset-1/members/invitee-1',
    payload: {
      uid: 'invitee-1',
      name: 'Invitee',
      email: 'invitee@example.com',
      role: 'admin',
      unitNumber: '101',
      status: 'active',
      inviteId: 'inv-tenant-role',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Tenant Ticket Identity Spoofing',
    actor: { uid: 'tenant-3b', email: 'tenant@example.com', emailVerified: true },
    operation: 'create',
    path: 'properties/oakwood-1/tickets/t-spoof',
    payload: {
      title: 'Fake',
      description: 'Spoofed creator',
      category: 'General',
      priority: 'low',
      status: 'resolved',
      unitNumber: '4A',
      createdBy: 'other-uid',
      createdByName: 'Other',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Unfiltered Cross-Unit Listing by Tenant',
    actor: { uid: 'tenant-3b', email: 'tenant@example.com', emailVerified: true },
    operation: 'list',
    path: 'properties/oakwood-1/units',
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Terminal State Mutation on Resolved Ticket by Staff',
    actor: { uid: 'staff-1', email: 'staff@example.com', emailVerified: true },
    operation: 'update',
    path: 'properties/sunset-1/tickets/t-resolved',
    payload: { status: 'open' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immortal Field Overwrite on Property',
    actor: { uid: 'admin-1', email: 'admin@example.com', emailVerified: true },
    operation: 'update',
    path: 'properties/sunset-1',
    payload: { createdBy: 'attacker-uid' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Resource Poisoning with Oversized Document ID',
    actor: { uid: 'admin-1', email: 'admin@example.com', emailVerified: true },
    operation: 'create',
    path: `properties/${'x'.repeat(200)}`,
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Client Timestamp Forgery on Announcement',
    actor: { uid: 'admin-1', email: 'admin@example.com', emailVerified: true },
    operation: 'create',
    path: 'properties/sunset-1/announcements/a-backdated',
    payload: {
      title: 'Backdated notice',
      body: 'Forged timestamp',
      pinned: false,
      authorName: 'Admin',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
];
