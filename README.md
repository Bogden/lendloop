# LendLoop

Borrow what you need. Lend what you don’t.

[![Two neighbors want one drill. Approving one request declines the other.](docs/board.png)](docs/film.mp4)

```sh
npm run demo
```

You need Node 24 and Docker, and nothing else: no account, no key, no install step. When it says **LendLoop is ready**, open [127.0.0.1:3000](http://127.0.0.1:3000) and sign in as Maya, Theo or Sam, who is the admin. Ctrl+C stops it and deletes its data.

## Five things to try

| Do this                                                                                                | What happens                                                                                                                |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Sign in as Sam and ask for Maya's drill for the days Theo wants. In another tab, approve Theo as Maya. | Sam's request is declined in the same transaction. Two approvals at the same moment also end with one.                      |
| `npm run flow -- pause`, then request a tool. Then `npm run flow -- resume`.                           | The loan is saved and the page says the notice is late. When n8n is back, one notice arrives by itself.                     |
| `npm run attack`                                                                                       | Unsigned, altered, old and wrongly signed messages get a 401, in both directions. A genuine one sent again changes nothing. |
| As Sam, open **All loans** and press **Run daily check now** twice.                                    | Maya has one reminder for her tent, not two.                                                                                |
| As Theo, delete the tent that Maya still has.                                                          | The listing goes. The loan stays until he marks the tent returned.                                                          |

Then look at **Audit log** as Sam: who did what, written together with the change itself.

The [film](docs/film.mp4) shows the same five in a minute and a half, without starting anything. It has captions and no sound.

## Architecture

```
browser ──Clerk token──▶ Convex ──signed: event ID, status──▶ n8n
                           ▲                                   │
                           └──signed: which sentence to show───┘
```

- **Next.js** draws the board. It holds no rules.
- **Convex** holds the data and every rule. Each function finds the member from the verified token, then checks ownership or the admin role in the database. Start with `convex/access.ts` and `convex/loans.ts`.
- **n8n** runs three workflows: request notices, the daily overdue check at 09:00 UTC, and one that reports when either fails. The exported graphs are in `automation/workflows/`.
- **A change, its audit line and its notice are one transaction.** If n8n is down the notice waits, and Convex tries again after 3, 10, 30 and 120 seconds. After that it waits for an admin.
- **A notice is a stored message.** No email is sent.

## Security and data minimization

| Decision                                                                                                                           | Why                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| n8n gets an event ID and a status, or a loan ID and a date. Never a name, an email or a tool.                                      | A workflow tool collects logs and add-ons over the years. What it never had, it cannot leak.                                                   |
| Convex only shows sentences from `lib/messages.ts`.                                                                                | A stolen signing key cannot put its own words in front of a neighbor.                                                                          |
| Each direction has its own key. The signature covers method, address, time and body, and expires after five minutes.               | A message cannot be altered, moved to another address or kept for later.                                                                       |
| Every write-back names the event or the loan and day it belongs to.                                                                | Sent twice, it counts once.                                                                                                                    |
| The public page gets a name and a category from the server, not a full record that the page then hides.                            | The rest never leaves Convex.                                                                                                                  |
| Admins can remove a listing and trust a lender. They cannot decide a loan for someone else.                                        | The role is for looking after the board, not for acting as a neighbor.                                                                         |
| The audit log keeps who, what and when, with names as they were that day. For an edit it names the fields and leaves out the text. | Renaming yourself cannot change history, and the log does not become a second copy of the data.                                                |
| n8n runs from its official image, pinned by digest, on a network with no way out.                                                  | Nine high findings remain in that image, none critical. [docs/n8n.md](docs/n8n.md) names them and says what a break-in could and could not do. |

## Local setup

`npm run demo` starts [`docker-compose.yml`](docker-compose.yml) (Convex and n8n), deploys the functions, loads three neighbors and starts Next. It makes new keys each time and keeps them on your machine. Ports 3000, 3210 and 3211 must be free, and the first run downloads about 520 MB.

**Maya, Theo and Sam cannot exist in the product.** They live in a second Next app, `review/`, which refuses a production build and any address but this machine. It signs their tokens with a key made fresh for each run, and that key is only ever added to a copy of the Convex functions.

### With your own Clerk

1. In Clerk, turn on the [Convex integration](https://docs.convex.dev/auth/clerk).
2. Put the four lines marked **demo** below in `.env.local`.
3. Run `npm run demo:clerk` and open [localhost:3000](http://localhost:3000). It has to be `localhost`, because Clerk's middleware rewrites to that name.
4. Sign in once, then make yourself an admin with `npm run flow -- admin user_…`. The ID is in the Clerk dashboard. The audit log records it.

### Environment variables

| Where              | Name                                    | What                                                                  |
| ------------------ | --------------------------------------- | --------------------------------------------------------------------- |
| Next, `.env.local` | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`     | **demo** · from Clerk                                                 |
|                    | `CLERK_SECRET_KEY`                      | **demo** · from Clerk, server only                                    |
|                    | `NEXT_PUBLIC_CONVEX_URL`                | **demo** · `http://127.0.0.1:3210`                                    |
| Convex             | `CLERK_JWT_ISSUER_DOMAIN`               | **demo** · Clerk's Frontend API URL. The demo passes it on to Convex. |
|                    | `N8N_ORIGIN`                            | `http://n8n:5678` in Compose, otherwise https                         |
| Convex and n8n     | `EVENT_SECRET`, `CALLBACK_SECRET`       | One key for each direction, 32 random bytes                           |
| n8n                | `N8N_ENCRYPTION_KEY`, `CONVEX_SITE_URL` | Its own key, and where Convex answers                                 |

The demo makes the last three rows itself. On a deployment of your own, set the Convex ones with `npx convex env set` and the first admin with `npx convex run members:setRole '{"user":"user_…","role":"admin"}'`.

## Before real people use it

In short: a mail provider with its own idempotency key, an alarm that lives outside both Convex and n8n, monthly image renewals with a scan, rate limits at the edge, and a rule for how long loans and logs are kept. [PRODUCTION.md](PRODUCTION.md) has the list in the order I would do it.

## The checks

```sh
npm run check        # types and 37 unit tests
npm run build
npx playwright install chromium --only-shell
npm run e2e          # on a fresh demo: every view on desktop and phone, with accessibility
npm run test:live    # 12 checks against the running demo, with n8n stopped halfway
```

`e2e` and `test:live` change the demo's data. Start it again for a clean board.

## Who made this, and what is not proven

AI agents wrote the code. A second agent then attacked it, and most of what it found is in the history from `448a262` on. One person answers for it.

- Tested on Ubuntu 24.04, x64. Not on a Mac or Windows.
- Clerk sign-in ran in a browser against a temporary development instance, not a production one.
- One neighborhood per deployment, at most 100 tools per member and 500 overdue loans a day. Above that it refuses out loud.
- Dates are whole days in UTC.
