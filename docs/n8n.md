# n8n: why the container, and what remains

The first version of this repository ran n8n from npm. `npm audit` found 31 critical and 65 high advisories in that tree of 2,066 packages. n8n's own [notes for version 3](https://docs.n8n.io/changelog/v30-breaking-changes/) say "Self-hosted n8n requires a Docker-based deployment". So the npm tree is gone, and the app's own dependencies have no open advisory.

Both images are pinned by digest. This is what [Trivy](https://trivy.dev) 0.77.0 found in them on 28 December 2026.

| Image                             | Critical | High | Medium | Low |
| --------------------------------- | -------- | ---- | ------ | --- |
| n8n 3.7.6                         | 0        | 9    | 16     | 4   |
| Convex backend, 21 December build | 0        | 32   | 105    | 10  |

## If someone does break in

They would be in a small room:

- No port on your machine, and no route to the internet. n8n can reach Convex and nothing else.
- A read-only file system, no Linux capabilities, no way to gain new ones, 1.5 GB of memory and 256 processes.
- Workflows cannot read environment variables, and runs are not saved with their contents.

**Count both signing keys as lost.** n8n stores them encrypted, but it also has to hold the key to that store, and the process that starts it had them in its environment. A break-in into n8n means new keys.

**What they could do with them:** read the IDs of overdue loans and today's date. Mark a notice or a reminder as delivered when it was not, which holds back the real one. Report a false failure, or a false "completed" that hides a missed daily check.

**What they could not do:** learn a name, an email or a tool, send a neighbor a sentence of their own, or change a loan. Convex holds the only sentences a neighbor can be shown, in [`lib/messages.ts`](../lib/messages.ts), and refuses anything else even with a valid signature. `npm run attack` tries exactly that.

## The nine in n8n

They are five separate problems, and a newer image does not exist yet.

| Advisory                             | Where                                    | Can it be reached here?                             |
| ------------------------------------ | ---------------------------------------- | --------------------------------------------------- |
| CVE-2026-124747, counted three times | BusyBox `wget`, resuming an FTP download | Nothing calls `wget`, and there is no route out.    |
| CVE-2026-145164, CVE-2026-145165     | `domutils`                               | Only if a workflow parses HTML. These three do not. |
| CVE-2026-133245                      | `parse5`                                 | Same.                                               |
| CVE-2026-127109                      | `promzard`, no fix published             | Used by `npm init`. Nothing runs it.                |

"Not reached" is my reading of what the three workflows do. It is not a proof about n8n as a whole. The image should still be renewed monthly.

## The 32 in the Convex image

Thirty are inside the copy of `npm` that ships in the image, 22 of them in its `tar` package. The other two are in its Ubuntu base. 31 have a fix that a later build can bring. The demo never runs `npm` in there. This container does have a way out and two ports on 127.0.0.1, so it is for a laptop. On Convex Cloud the image is not used at all.

## Look at the graphs

They are plain n8n exports in `automation/workflows/`, so any n8n can import and draw them. The demo keeps its own editor closed. `automation/export.mjs` writes the three files; run `npm run workflows` after a change there.
