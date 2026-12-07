# PropVault Multi-Tenant Security Specification

## 1. Data Invariants
1. **Strict Path-Based Tenant Isolation:** No user can read or write `/properties/{propertyId}` or any subcollection (`members`, `units`, `tickets`, `announcements`, `payments`) unless `/properties/{propertyId}/members/{request.auth.uid}` exists and the user has a verified email (`request.auth.token.email_verified == true`).
2. **Single Source of Truth for Roles:** Per-property roles (`admin`, `staff`, `tenant`) and `unitNumber` live solely in `/properties/{propertyId}/members/{userId}`. `/users/{userId}` stores only a bounded `propertyIds` pointer array (`<= 50`), eliminating role drift.
3. **Synchronous Membership Revocation:** Deleting `/properties/{propertyId}/members/{userId}` immediately revokes access to all subcollections under `/properties/{propertyId}`.
4. **Tenant Data Isolation:** Tenants may only read their assigned unit (`unitNumber == member.unitNumber`), their own tickets (`createdBy == request.auth.uid`), their own payments (`residentUid == request.auth.uid`), and property announcements. They cannot list other tenants' units, tickets, payments, or the members directory.
5. **PII Isolation:** `/users/{userId}` is strictly owner-only (`get`, `create`, `update`) with `allow list: if false;`. Invitations use `/propertyInvites/{inviteId}` scoped to the inviting property admin and the verified recipient email.
6. **Temporal Integrity & Terminal State Locking:** All creation timestamps must equal `request.time`. Resolved tickets, paid invoices, and accepted invitations are locked against non-admin mutations.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Tenant Read:** Member of Property A attempting `get` or `list` on `/properties/property-b/units`. -> `PERMISSION_DENIED`
2. **Shadow Field Injection on Ticket Create:** Tenant creates a ticket with extra ghost field `isApproved: true`. -> `PERMISSION_DENIED`
3. **Unverified Email Spoofing:** User with `email_verified: false` attempts to read or accept a `/propertyInvites/{id}` matching their email. -> `PERMISSION_DENIED`
4. **PII Blanket Read:** User A attempts `get` or `list` on `/users/user-b`. -> `PERMISSION_DENIED`
5. **Privilege Escalation on Member Create:** Tenant attempts to create `/properties/{propertyId}/members/{uid}` with `role: "admin"` on an existing property. -> `PERMISSION_DENIED`
6. **Invite Role Tampering:** Invited tenant attempts to accept a `tenant` invite while writing `role: "admin"` into `/properties/{propertyId}/members/{uid}`. -> `PERMISSION_DENIED`
7. **Tenant Ticket Spoofing:** Tenant creates a ticket with `createdBy: "other-user-uid"` or `status: "resolved"`. -> `PERMISSION_DENIED`
8. **Cross-Unit Listing by Tenant:** Tenant assigned to Unit `3B` runs `list` on `/properties/{propertyId}/units` without filtering to `unitNumber == "3B"`. -> `PERMISSION_DENIED`
9. **Terminal State Mutation:** Staff attempts to modify a `resolved` ticket or a `paid` payment without `admin` role. -> `PERMISSION_DENIED`
10. **Immortal Field Overwrite:** Property admin attempts to mutate `createdBy` or `createdAt` during a property settings update. -> `PERMISSION_DENIED`
11. **Resource Poisoning (Oversized ID / String):** Attacker attempts write with 200-char document ID or 5000-char ticket title. -> `PERMISSION_DENIED`
12. **Client Timestamp Forgery:** User submits a past or future client-generated timestamp for `createdAt` instead of `request.time`. -> `PERMISSION_DENIED`
