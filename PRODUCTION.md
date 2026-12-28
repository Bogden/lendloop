# What would change for real people

In the order I would do it.

1. **Accounts and access.** Run Clerk in production mode with MFA required for admins. Grant the admin role with `members:setRole` from a protected pipeline and review the grants each quarter; the audit log already records them. Log reads as well: today an admin can open all loans without leaving a trace. And names are only what the sign-in says, so show lenders something harder to copy than "Sam" before they hand over a drill.
2. **Real messages.** A database transaction can promise one logged notice. It cannot promise one email. Give the mail provider the event ID (or loan and day) as its idempotency key, keep addresses in the one service that sends, and record provider receipts as separate rows.
3. **A watcher outside n8n and Convex.** Today a failed run and a missed daily check show up in the admin view. If Convex itself is down, nothing says so. Alert from outside on: last daily check older than 26 hours, any event in `failed`, oldest queued event older than ten minutes.
4. **Patching.** Renew both image digests monthly and scan them in CI. Fail the build on a critical finding or a high one with a fix older than 30 days.
5. **Keys.** Keep the signing keys in a secret manager. Rotate by accepting two keys for one day: add the new, switch the sender, drop the old.
6. **Limits.** Rate-limit writes per member and requests per address at the edge. Page the overdue feed before it reaches 500 loans; above that it stops loudly today.
7. **Data life.** Decide how long loans, notices and audit lines are kept, delete on schedule, and give a member an export and an erase that replaces the name in old loans with "Former member".
8. **Local time.** Dates are whole UTC days. A neighborhood wants its own time zone, tested across the two clock changes.
