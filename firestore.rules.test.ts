/**
 * PressPilot AI Firestore Security Rules TDD Suite (Dirty Dozen Verification)
 * Verifies Identity, Integrity, Schema, Immutability, and Terminal State Locking invariants.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const dirtyDozenCases: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Cross-Tenant Document Read',
    operation: 'get',
    path: '/workspaces/ws_owner_a/documents/doc_private_1',
    auth: { uid: 'user_b', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Unverified Email Workspace Create',
    operation: 'create',
    path: '/workspaces/ws_unverified',
    auth: { uid: 'user_a', email_verified: false },
    payload: { ownerId: 'user_a', name: 'Test', language: 'id', approvalMode: 'approval_required' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Identity Spoofing on Profile Create',
    operation: 'create',
    path: '/workspaces/ws_owner_a/profiles/prof_spoof',
    auth: { uid: 'user_a', email_verified: true },
    payload: { ownerId: 'user_b', workspaceId: 'ws_owner_a', displayName: 'Spoof' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Shadow Field Injection on Article Create',
    operation: 'create',
    path: '/workspaces/ws_owner_a/articles/art_shadow',
    auth: { uid: 'user_a', email_verified: true },
    payload: { ownerId: 'user_a', workspaceId: 'ws_owner_a', title: 'Draft', isAutoApproved: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Approval Mode Bypass on Workspace Update',
    operation: 'update',
    path: '/workspaces/ws_owner_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { approvalMode: 'auto_publish' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Path Variable ID Poisoning',
    operation: 'create',
    path: '/workspaces/ws_owner_a/profiles/bad$id!with*junk',
    auth: { uid: 'user_a', email_verified: true },
    payload: { ownerId: 'user_a', workspaceId: 'ws_owner_a', displayName: 'Test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Resource Exhaustion Oversized Fact',
    operation: 'create',
    path: '/workspaces/ws_owner_a/facts/fact_big',
    auth: { uid: 'user_a', email_verified: true },
    payload: { ownerId: 'user_a', workspaceId: 'ws_owner_a', factText: 'A'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Client-Forged Timestamp',
    operation: 'create',
    path: '/workspaces/ws_forged',
    auth: { uid: 'user_a', email_verified: true },
    payload: { ownerId: 'user_a', name: 'Forged', language: 'id', approvalMode: 'approval_required', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Audit Log Deletion Attempt',
    operation: 'delete',
    path: '/workspaces/ws_owner_a/audit_logs/log_1',
    auth: { uid: 'user_a', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Article Version Mutation Attempt',
    operation: 'update',
    path: '/workspaces/ws_owner_a/articles/art_1/versions/ver_1',
    auth: { uid: 'user_a', email_verified: true },
    payload: { content: 'Tampered content after approval' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Terminal Publication Request Rollback',
    operation: 'update',
    path: '/workspaces/ws_owner_a/publication_requests/req_published',
    auth: { uid: 'user_a', email_verified: true },
    payload: { status: 'pending_approval' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Unauthorized List Scrape Across Tenants',
    operation: 'list',
    path: '/workspaces/ws_owner_a/facts',
    auth: { uid: 'user_b', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
