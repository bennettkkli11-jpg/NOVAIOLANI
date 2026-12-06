# Nova Share Vault Firestore Security Specification

## Phase 0: Data Invariants
1. **Default-Deny Catch-All**: Every path not explicitly matched is denied (`allow read, write: if false`).
2. **Identity Integrity**:
   - Verified `VaultPolicy` writes require `request.auth != null` and `request.auth.token.email_verified == true`.
   - `SharedFile` and `FileChunk` reads/uploads for `visibility == 'vault'` are open globally to all users (authenticated users enforce `ownerUid == request.auth.uid`, and unsigned users enforce `visibility == 'vault'`, `ownerUid` matching `^anon_[a-zA-Z0-9_\-]{4,64}$`, a 64-char SHA-256 `ownerTokenHash`, and `index < chunkCount`). `private` files remain strictly restricted to `isVerifiedUser()` + `ownerUid == request.auth.uid`, and client `delete` requires verified ownership or admin.
   - Users cannot create `/admins/{uid}` documents or escalate privileges; admin override requires `email_verified == true` and either the bootstrapped admin email (`bennettkkli11@gmail.com`) or an existing `/admins/{uid}` document.
3. **Admin-Only Vault Retention Policy (`/vault_settings/{settingId}`)**:
   - Only verified admins (`isAdmin()`) may create or update `/vault_settings/{settingId}` (`retentionHours` bounded between `0` and `87600`, where default is `504` = 3 weeks).
   - Anyone may `get` `/vault_settings/{settingId}` to read active retention policy bounds, and non-admins cannot `list`, `create`, `update`, or `delete` policy documents.
4. **Anonymity Guarantee**:
   - `uploaderName` or any creator attribution field is strictly rejected (`keys().hasOnly(...)` excludes all creator fields).
5. **Master Gate & Atomicity**:
   - Every `/shared_files/{fileId}/chunks/{chunkId}` write checks `existsAfter` and `getAfter` on the parent `/shared_files/{fileId}` document to guarantee matching `ownerUid`, `visibility`, and `index < chunkCount` even inside atomic `writeBatch` operations.
6. **Temporal Integrity & Anti-Update-Gap**:
   - `createdAt == request.time` on create and immutable on update; `updatedAt == request.time` on create and update.
   - Updates are strictly partitioned into named actions (`incrementDownload`, `ownerEdit`, `adminOverride`), all gated by `isValidSharedFile(incoming())` and `affectedKeys().hasOnly(...)`.
7. **Zero-Trust Queries & Cost Protection**:
   - `allow list` never invokes `get()` or `exists()`, and always validates `resource.data.ownerUid == request.auth.uid || resource.data.visibility == 'vault'`.
   - Every string field has strict `.size()` bounds; IDs match `^[a-zA-Z0-9_\-]+$` (max 128 chars).
8. **Global User Logon Registry (`/global_users/{clientId}`)**:
   - Verified users can create/update their own logon record (`ownerUid == request.auth.uid`) or verified admins (`isAdmin()`) can manage records; `allow list` restricts collection queries to `existing().ownerUid == request.auth.uid` or bootstrapped admin email without `get()`/`exists()` cost amplification.
   - `clientId`, `ownerUid`, and `createdAt` remain immutable on `update`; PII (`email`, `ipAddress`, `location`) is excluded from `GlobalUserLog`.
9. **Moderation & Partial Block Registry (`/moderation_blocks/{blockId}`)**:
   - Strictly admin-only (`get`, `create`, `update`, `delete` require `isAdmin()`, and `allow list` is limited to the bootstrapped admin email to prevent `get()`/`exists()` cost explosions and prevent leaking `issuedBy` or `targetIp` to non-admins).
   - Every string field has strict `.size()` bounds, `blockedApps` (`<= 50`) and `blockedCapabilities` (`<= 20`) are bounded lists, and `updatedAt == request.time`.
10. **Admin Web Traffic Audit Log (`/web_traffic/{eventId}`)**:
   - Strictly admin-only (`get`, `create`, `update`, `delete` require `isAdmin()`, and `allow list` is restricted to the bootstrapped admin email without `get()`/`exists()` cost amplification) so user browsing history and IP/URL logs never leak to regular users.
   - Every string field (`id`, `dayKey`, `url`, `hostname`, `path`, `method`, `mode`, `kind`, `title`, `clientId`, `username`, `ipAddress`) enforces bounded `.size()` and valid enums, with `timestampMs` immutable on update and `updatedAt == request.time`.

## "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Create**: `{ id: "file1", ... }` when `request.auth == null` -> DENIED.
2. **Unverified Email Admin Spoof**: `request.auth.token.email == 'bennettkkli11@gmail.com'` with `email_verified == false` -> DENIED.
3. **Identity Spoofing on Create**: `ownerUid: "victim_uid"` while `auth.uid == "attacker_uid"` -> DENIED.
4. **Shadow/Ghost Field Injection (Creator Leak)**: Valid `SharedFile` payload plus `uploaderName: "Alice"` or `isAdmin: true` -> DENIED (`keys().hasOnly(...)`).
5. **Path ID Poisoning**: Document path `/shared_files/` with 1,500-char ID or invalid characters (`../bad`) -> DENIED (`isValidId`).
6. **Client-Forged Timestamp**: `createdAt` set to past/future timestamp (`!= request.time`) -> DENIED.
7. **Immutable Field Tampering**: Updating `sha256`, `ownerUid`, `createdAt`, or `chunkCount` -> DENIED (`affectedKeys().hasOnly(...)`).
8. **Type Poisoning on Allowed Update Field**: Updating `description` with an integer `12345` or 5,000-char string -> DENIED (`isValidSharedFile` gate).
9. **Orphan Chunk Write**: Creating `/shared_files/missing_parent/chunks/chunk_0` without parent in batch/DB -> DENIED (`existsAfter`).
10. **Cross-Owner Chunk Hijack**: Creating a chunk under someone else's `/shared_files/{fileId}` -> DENIED (`getAfter(...).ownerUid == request.auth.uid`).
11. **Non-Owner Delete**: Deleting another user's `SharedFile` without admin status -> DENIED.
12. **Self-Admin Escalation & Non-Admin Policy Tamper**: Non-admin user attempting to write `/admins/{uid}` or `/vault_settings/global` -> DENIED.
