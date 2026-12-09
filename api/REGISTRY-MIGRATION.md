# MEDEXEC demo registry — migration & token-rotation plan

**Weakness fixed:** M-1 (MEDEXEC SWOT brief 29, Dec 9, 2026).
`demo/provisioning.js` was a public static file on `getmedexec.com`
(and in the public `DrMorgan73/medexec-site` repo, including git
history) carrying live one-time activation tokens. This branch moves
demo provisioning to a server-side registry and rotates every
exposed credential. **Nothing in this document is executed until
DrMorgan gives the word — it is the runbook for that go.**

## 1. What was exposed (structure only, no guest data)

- `demo/provisioning.js`: 11 entries (9 invited, 1 active by status
  count — the 11th is the seed account), 4,484 bytes, fields
  `email`, `name`, one-time `token`, `status`, `issuedAt`.
- Served at `https://getmedexec.com/demo/provisioning.js` with
  HTTP 200, `Content-Type: application/javascript`,
  `Access-Control-Allow-Origin: *`.
- The same file is fetchable from the public GitHub repo, and every
  past version sits in the repo's git history. Blocking the Vercel
  URL alone does NOT close the exposure.

## 2. What changed (this branch, `fix/m1-server-side-registry`)

- **Deleted:** `demo/provisioning.js`.
- **New server-side registry:** a JSON document
  `{ version: 1, accounts: [...] }` in a PRIVATE GitHub repo
  (default `DrMorgan73/medexec-demo-registry`, file
  `demo-registry.json`), read/written ONLY by serverless functions
  via the GitHub Contents API. Passwords are scrypt hashes, never
  plaintext; sessions are HMAC-SHA256 signed, 12h TTL, re-validated
  against the registry on every check (paused/revoked kills the
  session at next validation).
- **New module:** `api/_registry.js` (scrypt hashing, HMAC sessions,
  GitHub read/write with one retry on sha conflict, consumed-token
  memory as sha256 hash + identity only).
- **New endpoints:** `api/demo-activate.js` (GET token state + POST
  one-time activation), `api/demo-login.js` (POST login; generic 401
  for unknown/wrong, 403 for invited/paused/revoked), `api/demo-session.js`
  (GET session validation), `api/demo-handoff.js` (POST; server-side
  ECDSA P-256 verify, raw r||s format).
- **Rewritten:** `api/demo-provision.js` (same external contract —
  POST + secret, same idempotency — but registry-backed; post-commit
  registry verification replaces the public-URL poll),
  `api/demo-notify.js` (fresh per-request registry read),
  `demo/index.html`, `demo/activate/index.html`, `demo/app/index.html`
  (all server round-trips; no localStorage passwords, no client-side
  allowlist, no client-side signature trust).
- **IEC Office demo admin** (separate branch
  `fix/m1-demo-admin-registry` in `iecincglobal-site`):
  `api/demo-admin.js` reads/writes the JSON registry for MEDEXEC
  (per-asset `format: "json"`; the four sibling assets keep their
  JS format). The MEDEXEC entry now points at
  `DrMorgan73/medexec-demo-registry` / `demo-registry.json`.
- **Tests:** `api/__tests__/*.test.js` — 42 pass, 0 fail (registry,
  provision, activate, login, session, handoff, notify, end-to-end
  provision → activate → login → session → revoke → dead,
  no-endpoint-leaks-registry, public-file-closed). Client smoke
  checks pass. Local static-server probe: `/demo/provisioning.js`
  → 404, demo pages → 200, 0 references to `provisioning.js` in
  served pages. Demo-admin suite:
  `scripts/demo-admin.test.mjs` — 157 pass, 0 fail (was 138).

## 3. Pre-deploy checklist (all need DrMorgan's word)

1. **Create the private registry repo** `DrMorgan73/medexec-demo-registry`
   (private, empty). No file is needed inside it — the first
   provision (or the Office mark-nda-signed) creates
   `demo-registry.json` automatically.
2. **Re-scope the GitHub token** `DEMO_PROVISION_GITHUB_TOKEN`
   (currently fine-grained to `medexec-site` only) to the new
   private registry repo, Contents read-and-write. The medexec-site
   repo no longer needs it.
3. **Re-scope the Office token** `DEMO_ADMIN_GITHUB_TOKEN_MEDEXEC`
   (currently fine-grained to `medexec-site` only) to the private
   registry repo, Contents read-and-write.
4. **Set Vercel env on the medexec-site project:**
   - `DEMO_SESSION_SECRET` — new random secret (sessions).
   - `DEMO_SEED_PASSWORD` — new seed password (the old one was
     hardcoded in the public page; unset disables the seed account).
   - Registry repo/path + re-scoped GitHub token (see
     `api/_registry.js` for the exact variable names).
   - `DEMO_PROVISION_LIVE_URL` is removed — delete it if set.
5. **Seed the registry** with the current accounts, minus the
   compromised tokens (see §4 — tokens are rotated, not copied).
   The seed account keeps its email with the new password from (4).

## 4. Token rotation (order matters)

All 11 exposed tokens are compromised (public file + public git
history + CDN/browser caches). Rotate in this order:

1. **Deploy the fix first** (§5) so the old public file is gone
   before new tokens exist — otherwise new tokens would land in
   the same public file.
2. **Invited guests (9):** issue fresh tokens in the registry and
   re-send activation emails from the new server-side flow. The old
   links die with the old file; guests use the new email.
3. **Seed account:** re-issue the seed password (it was hardcoded
   in public HTML). Set `DEMO_SEED_PASSWORD` to the new value.
4. **Active guest(s):** re-issue on next login — their session is
   server-validated, so a registry status flip to `paused` forces
   re-authentication; send a fresh activation link.
5. **GitHub tokens:** re-scope per §3 (2) and (3). The old
   medexec-site-scoped tokens lose their target the moment the
   repo stops being the store.
6. **Guest impact:** invited guests must use the new activation
   email (old links stop working at deploy). Active guests stay
   signed in until their 12h session expires or a status flip
   forces re-login, then they use the new link. No guest data is
   lost — only credentials change.

## 5. Deploy verification (live, after deploy)

1. `curl -I https://getmedexec.com/demo/provisioning.js` must
   return **404**.
2. `curl https://getmedexec.com/demo/` returns 200; the page
   contains no `provisioning.js` reference.
3. Live walk: provision → activate → login → session check →
   revoke → session dead. Provision a test guest via the NDA flow,
   activate with the emailed link, log in, confirm the demo app
   loads, flip the guest to `revoked` from the IEC Office Demo
   Control Portal, confirm the session is dead on next validation.
4. Office check: the Demo Control Portal lists MEDEXEC accounts
   from the registry (list, resend, status flip, mark-nda-signed
   all work — they are covered by the demo-admin suite §2).
5. Suite handoff: verify a Suite handoff into the demo still
   lands (server-side ECDSA verify + registry status gate).

## 6. Rollback

- **Code rollback:** revert the deploy to the previous Vercel
  deployment (the commit before this branch). The public
  `demo/provisioning.js` returns with it — the exposure re-opens,
  so a rollback is a stopgap only, not a fix.
- **Registry rollback:** the registry is a versioned file in a
  private repo — restore any prior `demo-registry.json` commit.
  The old public file is NOT restored by a registry rollback.
- **If the deploy breaks provisioning:** pause new NDA signings,
  keep the old deployment's activation links working for guests
  already provisioned (their tokens live in the old public file
  until the new deploy lands), fix forward on the branch, redeploy.
- **Git history:** old `provisioning.js` versions remain in the
  public `medexec-site` repo's history even after this deploy.
  Rewriting that history is a separate decision for DrMorgan — do
  NOT rewrite history without his word. Until then, every token
  that ever appeared in the history is treated as compromised
  (see §4).

## 7. Same exposure class, other assets (NOT fixed here)

- INSNAPP (`inssnap-del/apps/web/public/demo/provisioning.js`,
  5 entries), IEC Docs (`iec-docs/public/demo/provisioning.js`,
  7 entries), plus InSnap and CURAVIA live `provisioning.js`
  files per the Office demo-admin registry. They need the same
  fix as separate work.
