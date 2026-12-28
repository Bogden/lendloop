# LendLoop

Borrow what you need. Lend what you don’t.

A neighborhood library built with Next.js App Router, Clerk, Convex, TypeScript and self-hosted n8n. Notifications are **logged mock deliveries**. No email, phone number or external messaging provider is involved.

## Run it locally

Use **Node 24.16 with npm 11**, macOS or glibc Linux on x64 or arm64, about 5 GB free, and access to npm and GitHub Releases. From the root of a fresh clone, run

```sh
npm run demo
```

Wait for **LendLoop is ready**, then open [127.0.0.1:3000](http://127.0.0.1:3000). No accounts, Docker, keys or initial install command needed. The first run installs two locked dependency trees and checks the upstream Convex binary against a pinned SHA-256 digest. Services listen on loopback only. Keep ports 3000, 3210, 3211, 5678 and 5679 free.

- Choose **Maya**. In **Incoming requests**, Theo wants her drill. In **My requests**, expand the reminder on the overdue tent.
- Open another tab as **Theo**. Approve the drill as Maya and watch Theo’s request change. Theo can mark Maya’s tent returned.
- Choose **Sam** for **All loans** and workflow health. On **All tools**, the shield changes trust for the whole lender. The bin removes a listing.
- Run `npm run flow -- sweep` twice. Check the tent before returning it. Both sweeps finish, with one reminder for today.
- Run `npm run flow -- pause`, create a request and look at its notification status. `npm run flow -- resume` restarts n8n. Failed deliveries retry after 3, 10, 30 and 120 seconds, then wait for an admin retry.

Ctrl+C stops the services. The next start has fresh fixtures and new credentials. `.review/services.log` is a **private local** troubleshooting log. Never upload it or the rest of `.review/`. Restart after editing backend functions because the demo uses a temporary copy.

### Which user am I?

The product in `app/` uses Clerk’s sign-in modal, `clerkMiddleware` and `ConvexProviderWithClerk`. Convex accepts only the configured Clerk issuer with audience `convex`. The admin is one server-configured subject. No client can set a role.

The review has a different Next entry point under `review/`. It refuses production builds and requires a development request on the loopback host. Its offline signer mints three 12-hour JWTs and installs a per-run public key **only in a copy** of the Convex functions. The production auth config has no fixture switch. All local identities are deliberately available to the person running the review. Use synthetic data on a trusted computer.

## Repeat the checks

Keep an untouched demo running. In another terminal at the repository root, run

```sh
npm run check
npm run build
npx playwright install chromium --only-shell
npm run e2e
npm run test:live
```

The first two commands check types, run Vitest and compile the Clerk product. The Chromium tests exercise the views, keyboard dismissal, accessibility and a two-tab loan. For PNG captures set `PROOF_DIR` to an absolute directory before running `npm run e2e`. The last command intentionally stops and resumes the local workflow process, races two approvals, replays receipts and induces a failure visible in **All loans**. These last two suites change the fictional data. Restart the demo for the original board.

## What to try breaking

| Try                      | What holds                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Edit someone else’s tool | The mutation compares the authenticated member to the stored owner. Even an admin may only moderate someone else’s listing, never edit it or decide their loans.    |
| Race two approvals       | Pending dates may compete. One serializable mutation checks the indexed approved ranges, reserves the dates and declines overlapping contenders.                    |
| Forge either direction   | Independent HMAC-SHA256 keys cover version, POST, route, timestamp and exact payload. Receivers reject mismatches and clocks more than five minutes apart.          |
| Repeat a valid callback  | A notification commits with its event receipt. A reminder uses a unique lookup on loan and UTC day in the same transaction, rechecking return status at write time. |
| Kill n8n mid-delivery    | The loan, event and scheduled send commit together. Only a verified callback marks delivery, and a minute cron recovers abandoned leases.                           |

## Where the data goes

1. The public query returns **name and category** per available tool, plus Convex pagination metadata. The signed-in board adds condition, description, first name or “Neighbor”, trust, ownership and the next reservation. No email or provider identifier goes to the browser from these queries.
2. `convex/tools.ts` and `convex/loans.ts` enforce authentication and ownership on every operation. Only the lender approves, declines or records a return. A borrower may withdraw a pending request. Removal hides the tool and declines pending requests, keeping approved loans returnable. Listing and trust changes record the actor and action. Each loan transition records actor and recipient.
3. Dates are inclusive UTC calendar days, up to 30 days, starting within a year. An unreturned overdue loan blocks new bookings. A tool accepts up to 40 pending requests so cancellation and approval fan-out stay bounded.
4. `convex/delivery.ts` sends **event ID and status**. `automation/workflows/requests.json` verifies, selects the notification text and signs a write-back. Convex resolves the recipient and stores a mock delivery. Only that recipient gets the message body. Participants see recent delivery times.
5. `overdue.json` runs at 09:00 UTC and accepts a signed manual trigger. It asks `/automation/overdue` for **loan ID and UTC day** only, logs one reminder per item and writes a completion heartbeat. Above 500 overdue loans it fails visibly instead of truncating. `errors.json` sends the source and execution ID on workflow failure. HTTP nodes retry up to three attempts. The admin view shows recent failures, an overdue heartbeat and exhausted events.

The exported graphs use stock n8n nodes. `npm run workflows` regenerates them from `automation/export.mjs`. The two Crypto credentials are referenced by ID. The editor and public API stay disabled during the review. The launcher imports private temporary values, removes the import files, blocks environment access from nodes and turns off saved execution bodies. Only the built-in `crypto` module is allowed in Code nodes. Both sides use their platform’s cryptographic comparison.

## Run the Clerk product

Use a dedicated Clerk app, a Convex project and a dedicated n8n instance. Activate [Clerk’s Convex integration](https://docs.convex.dev/auth/clerk). Keep each value on the side below. `.env.example` shows which values belong to each service.

| Location                   | Variables                                                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Next `.env.local`          | `NEXT_PUBLIC_CONVEX_URL` (client URL), `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`                                            |
| Convex deployment settings | `CLERK_JWT_ISSUER_DOMAIN` (HTTPS issuer), `ADMIN_SUBJECT` (Clerk user ID), `N8N_ORIGIN` (HTTPS origin), `EVENT_SECRET`, `CALLBACK_SECRET` |
| Compose `.env.n8n`         | Same two signing secrets, independent `N8N_ENCRYPTION_KEY`, `CONVEX_SITE_URL` (HTTP actions origin, e.g. `https://…convex.site`)          |

Generate each new secret independently, for example with `openssl rand -hex 32`. Keep origins free of trailing slashes. Set the variables **before** deploying functions. Use `npm ci`, configure your own Convex deployment, run `npx convex deploy` against that project and start the product with `npm run build && npm start`. For local UI development use `npm run dev`.

**Compose alternative for n8n** on a Linux host with Docker Compose v2, from a checkout dedicated to this service

```sh
docker compose --env-file .env.n8n up
```

It imports the credential slots and all three workflows into its own volume. The import replaces workflows with these IDs, so keep this instance dedicated. Linux host networking leaves both n8n listeners on 127.0.0.1. For a cloud Convex backend use a TLS reverse proxy exposing **only** POST `/webhook/lendloop-events` to this instance. Keep the editor, setup, REST API and runner broker private. The review command already runs n8n from npm. Stop it before using Compose.

## Verification and limits

AI agents wrote the code. Verification included TypeScript, an optimized Next build, Chromium, and real signed requests between a local Convex process and a fresh n8n instance. The npm path was exercised end to end. Compose configuration was validated without a Docker engine. No hosted sign-in or live message was attempted. The separate n8n dependency tree has open high and critical npm advisories. Keep this review private. See [production notes](PRODUCTION.md).
