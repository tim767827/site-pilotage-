# Security Specification — Valoire Pilotage (Tours & Rouen)

## 1. Data Invariants

1. **Identity & Team Isolation (Mandataire Boundary)**: A mandataire may only read, list, create, update, or delete their own `/users/{uid}` profile, `/daily_activities/{activityId}`, `/missions/{missionId}`, and `/goals/{goalId}` documents where `ownerUid == request.auth.uid` (or `assignedToUid == request.auth.uid`). Cross-agent and cross-team reads or mutations are strictly forbidden.
2. **Role & Team Privilege Protection**: Non-admin users cannot self-assign `role: 'admin'`, modify their own `role`, `team`, `uid`, `isManaged`, `approvalStatus`, or `active` flags, or create entries in `/admins/{adminId}`. Only verified administrators may approve registrations, assign `team` (`tours` or `rouen`), move mandataires between teams, and view team-wide records.
3. **Email Verification Enforcement**: Every read and write operation requires `request.auth != null && request.auth.token.email_verified == true`.
4. **Deterministic Activity Keys & Date Integrity**: Every `DailyActivity` document ID must equal `${ownerUid}_${date}`, `date` must match `YYYY-MM-DD`, and `monthKey` must equal `date[0:7]`.
5. **Temporal & Schema Rigor**: `createdAt` is immutable and must equal `request.time` on creation; `updatedAt` must equal `request.time` on every write. Shadow fields are blocked via `hasAll` + `hasOnly` and `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Self-Admin Escalation on Create**: Mandataire sends `{ uid: "m1", role: "admin", ... }` to `/users/m1` -> `PERMISSION_DENIED`.
2. **Role or Team Mutation on Update**: Mandataire sends `{ role: "admin" }` or `{ team: "rouen" }` to `/users/m1` -> `PERMISSION_DENIED`.
3. **Cross-Mandataire Activity Spoof**: Mandataire `m1` creates `/daily_activities/m2_2026-12-06` with `ownerUid: "m2"` -> `PERMISSION_DENIED`.
4. **Cross-Mandataire Activity Read**: Mandataire `m1` calls `getDoc` on `/daily_activities/m2_2026-12-06` -> `PERMISSION_DENIED`.
5. **Unscoped Team List Scrape**: Mandataire `m1` queries `/daily_activities` without `where('ownerUid', '==', 'm1')` -> `PERMISSION_DENIED`.
6. **Unscoped User Directory Scrape**: Mandataire `m1` queries `/users` -> `PERMISSION_DENIED`.
7. **Shadow Field Injection**: Mandataire sends `{ ..., isApproved: true }` in `create` or `update` -> `PERMISSION_DENIED`.
8. **Unverified Email Spoof**: Request with `token.email == 'Timeo.corbard@gmail.com'` and `email_verified == false` -> `PERMISSION_DENIED`.
9. **ID Poisoning**: Document ID with >128 chars or invalid symbols (`../admin`) -> `PERMISSION_DENIED`.
10. **Negative or Non-Numeric KPI Poisoning**: `chiffreAffaires: -5000` or `recommandations: "ten"` -> `PERMISSION_DENIED`.
11. **MonthKey / Date Desync**: `date: "2026-12-06"` paired with `monthKey: "2026-11"` -> `PERMISSION_DENIED`.
12. **Client-Forged Timestamp / Immutable Overwrite**: Updating `createdAt` or setting `updatedAt` to a past timestamp -> `PERMISSION_DENIED`.
