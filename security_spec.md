# PressPilot AI Security Specification (Phase 0: Payload-First Security TDD)

## 1. Data Invariants
1. **Strict Workspace Tenant Isolation**: Every document inside `/workspaces/{workspaceId}/...` MUST belong to a valid workspace owned by `request.auth.uid`, and `request.auth.token.email_verified == true`.
2. **Immutable Ownership & Timestamps**: `ownerId`, `workspaceId`, and `createdAt` can never be mutated after document creation. `createdAt == request.time` on create; `updatedAt == request.time` on update.
3. **Immutable Audit Trail**: Documents in `audit_logs` and `article_versions` are append-only (`update` and `delete` are unconditionally denied).
4. **Approval Mode Lock**: `workspaces.approvalMode` is strictly locked to `'approval_required'`.
5. **Terminal Publication Lock**: Once a `publication_requests` document reaches `status == 'published'` or `status == 'cancelled'`, its terminal outcome and `publishedUrl` cannot be overwritten.
6. **Zero Secret Leakage**: Raw connector API keys, OAuth tokens, and passwords are never written to Firestore (`connected_accounts` stores metadata only).
7. **Strict Schema Enforcement**: Every write is validated by a dedicated `isValid[Entity]()` helper enforcing allowed keys (`hasAll`/`hasOnly`), exact types, string `.size()` limits, bounded list sizes, and valid ID regexes.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Cross-Tenant Read**: User B attempts `get` on `/workspaces/ws-user-a/documents/doc-1`.
2. **Unverified Email Write**: User A with `email_verified: false` attempts `create` on `/workspaces/ws-1`.
3. **Identity Spoofing**: User A attempts to create a `Profile` with `ownerId: "user-b-uid"`.
4. **Shadow Field Injection**: User A creates an `Article` with an unlisted field `isAutoApproved: true`.
5. **Approval Mode Bypass**: User A updates `/workspaces/ws-1` setting `approvalMode: "auto_publish"`.
6. **ID Poisoning**: User A attempts `create` at `/workspaces/ws-1/profiles/invalid!id$with*spaces`.
7. **Resource Exhaustion (1MB String)**: User A submits a `KnowledgeFact` with `factText` exceeding 2000 characters.
8. **Timestamp Forgery**: User A creates a `Workspace` with client-backdated `createdAt`.
9. **Audit Log Tampering**: User A attempts `update` or `delete` on `/workspaces/ws-1/audit_logs/log-1`.
10. **Article Version Tampering**: User A attempts `update` on `/workspaces/ws-1/articles/art-1/versions/v1`.
11. **Terminal State Overwrite**: User A attempts to change a `published` `PublicationRequest` back to `pending_approval`.
12. **Unscoped List Query**: User B queries `/workspaces/ws-user-a/facts` without owning `resource.data.ownerId`.
