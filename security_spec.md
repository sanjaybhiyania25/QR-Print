# Smart QR Print — Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Customer Creation Boundary**: Unauthenticated customers on `/print` may ONLY create new documents in `/orders/{orderId}` with `status == 'new'`, `fileDeleted == false`, valid positive bounds for `pages`, `copies`, `total`, strict MIME allowlist, and `createdAt == request.time`. They can NEVER read, list, update, or delete any order.
2. **Owner-Only Queue Access**: Only the verified, signed-in shop owner (`isShopOwner()`) can read (`get`/`list`), update, or delete documents in `/orders/{orderId}`.
3. **Immutable Order Fields & Terminal Locking**: Once created, `name`, `orderNumber`, `fileName`, `pages`, `copies`, `color`, `total`, `payMethod`, and `createdAt` can NEVER be altered. Once an order reaches `status == 'printed'` with `fileDeleted == true`, it is terminally locked against further updates.
4. **Secret Isolation (Split Document)**: Public shop rates (`shopConfig/public`) are readable by customers without exposing the hashed dashboard PIN (`shopConfig/private`), which is strictly restricted to `isShopOwner()`.
5. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Order Read**: Customer tries `getDoc(orders/abc)` -> DENIED.
2. **Unauthenticated Order List Scraping**: Customer tries `getDocs(orders)` -> DENIED.
3. **Ghost / Shadow Field Injection**: Customer submits order with extra `isAdmin: true` field -> DENIED by `hasOnly()`.
4. **Pre-Printed State Spoofing**: Customer submits order with `status: 'printed'` -> DENIED (`status == 'new'`).
5. **Forged Timestamp**: Customer submits `createdAt` as client date instead of `request.time` -> DENIED.
6. **Path ID Poisoning**: Customer creates order at `/orders/bad$id..1500chars` -> DENIED by `isValidId()`.
7. **Resource Exhaustion (1MB String)**: Customer sends 10,000-char `name` or `fileUrl` -> DENIED by `.size()` guards.
8. **Invalid MIME Type Injection**: Customer sends `fileMimeType: 'application/x-msdownload'` -> DENIED by MIME allowlist.
9. **Unverified Email Spoofing**: Attacker signs in with matching email where `email_verified == false` -> DENIED.
10. **PIN Hash Leak**: Unauthenticated user or non-owner attempts `getDoc(shopConfig/private)` -> DENIED.
11. **Value Poisoning on Update**: Owner attempts updating `status` with a boolean `true` or modifying immutable `total` -> DENIED by `isValidOrderUpdate()` + `affectedKeys().hasOnly()`.
12. **Self-Assigned Admin Escalation**: Regular signed-in user attempts writing `/admins/{uid}` -> DENIED (`allow write: if false`).
