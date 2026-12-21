# Project Change Desk — read this one file

A multi-tenant web app for a fictional real-estate developer. **Design uploads a revised project brief → AI lists what changed → a Reviewer approves/rejects each change → Marketing & Sales see approved changes and get in-app alerts.** Two organisations (Alpha, Beta) run on one codebase and one database.

## 1. Quick start

```bash
npm install
cp .env.example .env          # then set OPENROUTER_API_KEY and JWT_SECRET
npm run build                 # builds the React client into client/dist
npm start                     # http://localhost:3000  (DB is created + seeded automatically)
npm test                      # 7 automated tests
# no key yet? AI_MODE=mock npm start   → deterministic offline diff (clearly labelled "mock-diff")
# frontend hot reload: npm start  +  npm --prefix client run dev  (http://localhost:5173)
```

**Test accounts** (password `demo1234`, override with `SEED_PASSWORD`): `designer@alpha.test`, `reviewer@alpha.test`, `marketing@alpha.test`, `sales@alpha.test` (extra), `designer@beta.test` (extra, needed to upload Beta's doc), `reviewer@beta.test`.
Sample files: `samples/*.txt` (the exact synthetic docs from the brief).

## 2. Environment variables

| Name | Purpose |
|---|---|
| `OPENROUTER_API_KEY` | AI key. **Server-side only**, never sent to the browser, `.env` is git-ignored |
| `OPENROUTER_MODEL` | default `openai/gpt-4o-mini` |
| `AI_TIMEOUT_MS` | default 30000 |
| `AI_MAX_RUNS_PER_ORG_PER_DAY` | cost cap, default 20 |
| `AI_MODE` | `mock` for offline demos/tests |
| `JWT_SECRET` | session signing; **required** when `NODE_ENV=production` |
| `DATABASE_PATH`, `PORT`, `SEED_PASSWORD`, `COOKIE_SECURE` | as named |

## 3. Architecture

```
Browser (React, Vite)  ──cookie session──▶  Express API (/api)  ──▶ SQLite (node:sqlite)
                                              │  auth → role check → org-scoped queries
                                              └──▶ OpenRouter (chat completions, server-side key)
Express also serves client/dist, so there is one deployable unit (see Dockerfile).
```

| File | Role |
|---|---|
| `server/src/app.js` | app factory (db / config / AI injected → testable), helmet, rate limits, error handler |
| `server/src/auth.js` | cookie JWT session, **role → capability table (`CAN`)**, `require_()` guard |
| `server/src/routes/projects.js` | projects, versions (upload/list/view), comparisons + retry |
| `server/src/routes/changes.js` | pending list, approved feed, **decision endpoint**, alerts |
| `server/src/analysis.js` | runs one AI comparison: atomic claim, daily cap, failure → `ai_failed` |
| `server/src/ai.js` | prompt, OpenRouter client, JSON validation (zod), **evidence verification** |
| `server/src/documents.js` | TXT/PDF extraction + validation |
| `server/src/seed.js` + `config/organisations.json` | per-org name, colour, approval rules, projects, users |
| `server/migrations/001_init.sql` | the schema |
| `client/src/` | UI: `App.jsx` shell, `views/` (Login, Review, Projects, Feed, Alerts), `ui.jsx` primitives, `lib.js`, `styles.css` tokens. |

### Data model
`organisations` 1─* `users`, `projects` ─* `document_versions` (immutable) ─* `comparisons` (status `analysing | ai_failed | ready`) ─* `changes` (status `pending | approved | rejected`) ─* `decisions` (append-only) ; `approved change` ─* `alerts` (per department, `alert_reads` per user); `ai_calls` logs every AI call (latency, tokens, errors). **Every table has `org_id`.**

## 4. How each requirement is met

- **Roles:** designer uploads + runs comparisons; reviewer approves/rejects; marketing/sales see only the approved feed + their department's alerts (they get 403 on pending changes, documents, uploads). Defined once in `CAN` in `auth.js`, enforced server-side by middleware.
- **Org isolation:** org id is read from the user's DB row on every request, never from the client. Every query has `WHERE org_id = ?`. A foreign project/change returns **404** (same as non-existent: no existence leak). Verified by tests as Beta Reviewer against Alpha IDs.
- **Versions never overwritten:** version numbers assigned in a transaction; SQLite triggers reject `UPDATE`/`DELETE` on `document_versions` and `decisions`. Re-uploading identical content is refused (409).
- **AI output:** model must return JSON `{changes:[{field, old_value, new_value, evidence_old, evidence_new, affected_department, suggested_action, certainty, certainty_note}]}`. Validated with zod. `certainty` = explicit / inferred / uncertain, shown as labels in the UI.
- **If the AI invents a change:** the server checks each quoted evidence string appears *verbatim* in the respective document. If not → forced to `uncertain`, flagged "Evidence not verified", and a human still has to approve it. No-op changes (old = new) are dropped. Documents are wrapped as data in the prompt (basic prompt-injection resistance). Nothing the AI says becomes current without a reviewer.
- **Approval can't be bypassed:** the only path to `approved` is `POST /api/changes/:id/decision`: role must be reviewer, and one atomic `UPDATE … WHERE id=? AND org_id=? AND status='pending'`; a second decision gets 409. Decision row + alert are written in the same transaction. Comment requirements come from org settings.
- **Alerts:** on approval, one alert for the change's department; users see alerts for their own department and can mark them read.
- **Reliability:** bad file type/encoding/empty/oversize/fake PDF → 400 with a reason. AI timeout/HTTP error/malformed output → comparison saved as `ai_failed` with the error, documents and state intact, `Retry` button/endpoint. A stuck `analysing` row can be retried after 5 min. Unhandled errors return a generic 500 and never crash the process.
- **Reuse / onboarding:** org name, colour, approval rules, projects and users live in `config/organisations.json`. **Onboard Beta (or a 3rd org) = add an entry and run `npm run seed` (or just restart; seeding is idempotent).** No code copy. For 100 orgs: same, via rows in `organisations`, as an admin API/CSV import later.
- **Secrets:** env vars only; `.env` git-ignored; key never reaches the browser.

## 5. Tests
`npm test` runs `server/test/` using Node's built-in runner, in-memory DB and a fake AI:
- `access.test.js` — unauthenticated → 401; Beta reviewer → 404 on every Alpha resource; designer/marketing/sales can't approve (403); marketing can't see pending/documents.
- `workflow.test.js` — AI parsing + evidence verification; full flow: invalid uploads, AI timeout → retry, reject-needs-comment, single-use approval, only approved in feed/alerts.

## 6. Suggested 30-minute demo path
1. Show this file's architecture + `001_init.sql`.
2. Login `designer@alpha.test` → upload `alpha-cedar-heights-v1.txt`, then `-v2.txt` → *Compare* → 3 pending changes (facade, clubhouse area, gallery date).
3. Login `reviewer@alpha.test` → Pending review → approve one, reject one with a comment → login `marketing@alpha.test` → feed + alert.
4. As `reviewer@beta.test`: `curl`/browser to `/api/projects/1` → 404. As marketing/designer `POST /api/changes/1/decision` → 403.
5. Live change ideas: add a `status` filter in `routes/changes.js` (`/changes?status=` exists), a new validation rule in `documents.js`, a new department in `DEPARTMENTS` (`ai.js`).
6. Failure demo: unset `OPENROUTER_API_KEY` → compare fails cleanly → set it → Retry.

## 7. Honest status / known limitations
- **AI via OpenRouter instead of OpenAI** (as requested). **No AWS/cloud deployment was done**; a `Dockerfile` is included (needs a persistent volume at `/app/data` for SQLite; for production use Postgres).
- **Real AI path verified** against OpenRouter (`openai/gpt-4o-mini`) with the sample Cedar Heights v1→v2: it returned the 3 expected changes, all with verified evidence. Earlier a bad key produced HTTP 401, which was handled cleanly as `ai_failed` + retry.
- SQLite (built-in `node:sqlite`, Node ≥ 22.5) is used for the local demo; schema is plain SQL, portable to PostgreSQL (replace `datetime('now')`, `INTEGER PRIMARY KEY`, triggers syntax; swap the thin `db.js`).
- AI call is synchronous inside the request (≤ timeout). A job queue would be better at scale.
- Comparison is of two chosen versions (default latest two); "current" = latest approved value per field (no automatic baseline parsing).
- No user admin UI, password reset, audit-log UI or CSRF tokens (mitigated by `SameSite=Strict` cookie + JSON/multipart only). In-memory rate limiting (single instance).
- Hours spent / UI polish: UI is deliberately minimal; no browser (e2e) tests.

## 8. AI usage, third-party code, cost
- **Disclosure:** this submission was built with an AI coding assistant (Claude Code); Third-party: express, helmet, express-rate-limit, cookie-parser, multer, bcryptjs, jsonwebtoken, pdf-parse, zod, React, Vite.
- **Cost:** a comparison sends ~2 short documents (≈ 600–1,500 tokens in/out incl. prompt) → well under $0.001 with `gpt-4o-mini`. Controls: per-org daily cap, 50k-char / 1 MB document limits, one comparison per version pair, every call logged in `ai_calls` (`SELECT SUM(prompt_tokens), SUM(completion_tokens) FROM ai_calls`).
- **Diagnosing an AI timeout/outage:** `ai_calls.error` has `timeout | network | http | bad_output | no_key` with latency; UI shows the error; Retry once healthy.

## 9. Deploying to Google Cloud (Cloud Run, free-tier sized)
`PROJECT_ID=<id> ./deploy/gcp-deploy.sh` builds the Dockerfile with Cloud Build and deploys to Cloud Run with: scale-to-zero, **max 1 instance**, 512Mi, secrets (`OPENROUTER_API_KEY`, `JWT_SECRET`, `SEED_PASSWORD`) in Secret Manager, and an AI cap of 10 runs/org/day. Expected cost for a demo: **$0** (inside Cloud Run, Cloud Build and Secret Manager free tiers). The database is SQLite in `/tmp`, so **data resets when the instance recycles** (acceptable for a demo; use Cloud SQL for real use, ~$8+/month, which would break a $5 budget). Google budgets only *alert*; the real hard stop is using a free-trial billing account (never charged unless upgraded) plus a budget alert at $3.

## 10. Before an enterprise release
PostgreSQL + row-level security as a second isolation layer, SSO/MFA, org admin UI, background jobs + webhooks/email, structured logging + metrics, e2e tests, CI, secret manager, per-user usage quotas, PDF OCR.
