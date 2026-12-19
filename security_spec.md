# Security Specification — HOF–All Star Tabulation

## Data Invariants
1. Public visitors can read `settings/state` (reveal flag and aggregate judged count only).
2. Public visitors can read `standings/public` **only** when `settings/state.revealed == true`. Raw scores remain inaccessible while hidden.
3. Only the verified organizer (`floptropicannetwork@gmail.com` with `email_verified == true` or UID present in `/admins/{uid}`) can update `settings/state`, publish `standings/public`, list all `scores`, list all `judgeBindings`, or unlink/reset a judge seat.
4. Only the verified Google account bound to `/judgeBindings/{judgeId}` (or the organizer) can read or write `/scores/{judgeId}`.
5. Every score entry is restricted to candidate IDs `c0`–`c17` and finite numbers in `[0, 100]`.
6. Plaintext judge passwords are never stored in Firestore; password checks run against SHA-256 hashes client-side before binding, and the organizer can inspect and unlink bound accounts at any time.
7. Timestamps (`claimedAt`, `updatedAt`) are strictly checked against `request.time`.
8. Strict `hasAll` / `hasOnly` key validation blocks shadow fields on every create and update.

## Red Team Payload Matrix
1. **Unauthenticated reveal flip**: An anonymous user writes `{ revealed: true }` to `settings/state` -> DENIED.
2. **Hidden standings peek**: An anonymous user reads `standings/public` while `settings/state.revealed == false` -> DENIED.
3. **Unverified admin email spoof**: User with `email == 'floptropicannetwork@gmail.com'` and `email_verified == false` attempts organizer write -> DENIED.
4. **Shadow field injection on scores**: Judge includes `isVerified: true` in `scores/judge1` -> DENIED.
5. **Out-of-range score**: Judge submits `{ c0: 150 }` or `{ c0: -5 }` -> DENIED.
6. **Non-numeric score**: Judge submits `{ c0: "100" }` -> DENIED.
7. **Unknown candidate key**: Judge submits `{ c99: 88 }` -> DENIED.
8. **Cross-judge overwrite**: Account bound to `judge1` attempts to write `scores/judge2` -> DENIED.
9. **Judge ID mismatch**: Write to `scores/judge1` with `judgeId: "judge2"` or wrong `judgeName` -> DENIED.
10. **PII scrape on bindings**: Non-organizer attempts `list` on `/judgeBindings` or `get` on another judge's binding -> DENIED.
11. **Client timestamp forgery**: Write with `updatedAt` in the past or future instead of `request.time` -> DENIED.
12. **Path ID poisoning**: Write to `/scores/invalid_id_with_1kb_string` -> DENIED.
