# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Data Invariants
1. **Default Deny**: All unmatched paths are unconditionally denied (`allow read, write: if false`).
2. **Public Catalog Isolation**: Customers and staff can read `/settings/store`, `/categories/{categoryId}`, and `/priceItems/{itemId}` ONLY when `resource.data.isPublic == true`, and can read `/wholesaleSuppliers/{supplierId}` and `/wholesaleItems/{itemId}` when `resource.data.sortOrder >= 0` for customer quote lookup on the ANDROID page (cost price and edit controls remain strictly hidden in the UI unless authenticated as Admin). No PII exists in these collections.
3. **Admin-Only Writes**: All `create`, `update`, and `delete` operations across `/settings`, `/categories`, `/priceItems`, `/wholesaleSuppliers`, and `/wholesaleItems` require a verified Admin (`isAdmin()`), verified either via the bootstrapped admin email with `email_verified == true` or membership in `/admins/{uid}` with `email_verified == true`.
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
