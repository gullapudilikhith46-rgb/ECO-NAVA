# EcoNova Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **No Temperature Fields:** Zero temperature, thermometer, or thermal fields exist anywhere in any schema or rule allowlist (`keys().hasOnly(...)` blocks any injected temperature field).
2. **Identity & PII Isolation:** User emails are isolated inside `/users/{userId}/private/{infoId}`, readable and writable only by the owner or verified Admin. Public profiles at `/users/{userId}` expose no PII and forbid self-escalation to `admin`.
3. **Immutable Ownership & Timestamps:** `ownerUid` and `createdAt` (`request.time`) are immutable after creation; `updatedAt` must equal `request.time`.
4. **Checklist & Safe Window Integrity:** Every Pathway 1 `/listings/{listingId}` creation requires `checklistVerified == true`, valid 4-digit `otpCode`, and `maxSafeHours in [4, 24, 36, 72]`.
5. **Terminal State Locking & Append-Only Audit Log:** Delivered listings, Biogas Verified requests, and Completed/Cancelled tracking items are locked from non-admin mutation. `/auditLogs/{logId}` documents are strictly create-only (`update` and `delete` denied even for admins).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read/Write:** Reading or writing `/listings/FD-1` when `request.auth == null`.
2. **Unverified Email Write:** Creating `/listings/FD-1` when `request.auth.token.email_verified == false`.
3. **Admin Privilege Escalation (Profile Create):** Creating `/users/{uid}` with `role: "admin"` as a regular user.
4. **Role Self-Promotion (Profile Update):** Updating `/users/{uid}` to change `role` from `"donor"` to `"admin"`.
5. **PII Snooping:** Reading `/users/{otherUid}/private/info` as a non-owner, non-admin user.
6. **Ghost Field / Temperature Injection:** Creating `/listings/FD-2` with an extra `"temperature": "4C"` or `"isVerified": true` field.
7. **Unverified Food Safety Bypass:** Creating `/listings/FD-2` with `checklistVerified: false`.
8. **ID Poisoning:** Creating `/listings/bad..id` or a >128-character document ID.
9. **Client Timestamp Forgery:** Creating `/listings/FD-3` with a forged past `createdAt` timestamp instead of `request.time`.
10. **Owner Hijack on Update:** Updating `/listings/FD-1` while changing `ownerUid` to another UID.
11. **Terminal State Bypass:** Updating `/listings/FD-1` after `status == "Delivered"` as a non-admin.
12. **Audit Log Tampering:** Updating or deleting `/auditLogs/LOG-1` (even by an admin).
