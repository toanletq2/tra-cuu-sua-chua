# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Data Invariants
1. **Default Deny**: All unmatched paths are unconditionally denied (`allow read, write: if false`).
2. **3-Tier Access Control (`/access_settings/config`)**: The singleton `/access_settings/config` document stores the shared Staff password, Sub-Admin list, and SHA-256 derived `sub_admin_keys`. Writes (`create`, `update`) are strictly restricted to verified Primary Admins (`isAdmin()`), never Sub-Admins or Staff; `list` and `delete` are unconditionally denied.
3. **Primary Admin & Verified Sub-Admin Writes**: All `create`, `update`, and `delete` operations across `/settings`, `/categories`, `/priceItems`, `/wholesaleSuppliers`, and `/wholesaleItems` require either a verified Primary Admin (`isAdmin()` via Google Auth with `email_verified == true`) or a non-revoked Sub-Admin key matching `/access_settings/config.sub_admin_keys` (with atomic `/settings/store` batch timestamp validation on deletes). Revoking or changing a Sub-Admin's password immediately invalidates both their client session and server-side Firestore write key.
4. **Relational Integrity (Atomicity)**: A `/priceItems/{itemId}` document cannot be created unless its parent `/categories/{categoryId}` exists after the write (`existsAfter(...)`).
5. **Immutable Audit Fields**: `createdAt` on `/categories`, `/priceItems`, and `/admins` cannot change after creation; timestamps must match `request.time`; `updatedBy` / `createdBy` must strictly equal `request.auth.uid`.
6. **PII & RBAC Isolation**: `/admins/{adminUid}` contains admin emails and is never publicly readable or listable; only the bootstrap admin can manage `/admins`, and an admin can only `get` their own record.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Category Create**: Anonymous user attempts to create `/categories/hacked`. -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: User with email `toanle.tq2@gmail.com` and `email_verified: false` attempts to update `/settings/store`. -> `PERMISSION_DENIED`.
3. **Shadow Field Injection on Category**: Admin attempts to create `/categories/man-hinh` with extra field `isSuperSecret: true`. -> `PERMISSION_DENIED`.
4. **Shadow Update on PriceItem**: Admin attempts to update `/priceItems/item1` with an unlisted key `discountOverride: 99`. -> `PERMISSION_DENIED`.
5. **ID Poisoning**: Admin attempts to create `/categories/invalid$id!with*spaces` or a 200-char ID. -> `PERMISSION_DENIED`.
6. **Orphaned PriceItem**: Admin attempts to create `/priceItems/item1` pointing to a non-existent `categoryId: "ghost_cat"`. -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Admin attempts to create `/categories/pin` with a client-supplied past timestamp instead of `request.time`. -> `PERMISSION_DENIED`.
8. **Immutability Violation**: Admin attempts to modify `createdAt` on an existing `/categories/pin` document. -> `PERMISSION_DENIED`.
9. **Identity Spoofing**: Admin attempts to set `updatedBy: "another-uid"` instead of `request.auth.uid`. -> `PERMISSION_DENIED`.
10. **Array Overflow / Type Poisoning**: Admin attempts to create `/priceItems/item1` with 15 prices or `prices: [12345]`. -> `PERMISSION_DENIED`.
11. **PII / RBAC Leak**: Non-admin signed-in user attempts to `get` or `list` `/admins/{adminUid}`. -> `PERMISSION_DENIED`.
12. **Self-Assigned Admin Privilege Escalation**: Signed-in non-admin attempts to create `/admins/{theirOwnUid}` with `role: "admin"`. -> `PERMISSION_DENIED`.
