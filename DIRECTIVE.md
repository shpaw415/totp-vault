# DIRECTIVE — totp-vault v0.4.0: read-only availability check (`totp status`)

## Mandate

Marketplace issue b5aceb0b-09c3-4953-8cc9-2ba0a2c6e5fa (publisher-approved reviewer
proposal): a strict READONLY mandate needs to know whether a TOTP account is already
available WITHOUT provisioning or repairing anything. Confirmed in source: `totp list`
calls `ensureMasterKey()` (src/lib.ts — mints a random key when absent, writes the
keyring mirror, spawns `ob-plugin settings` to push master_key) and
`resolveMasterKey()` (writes the mirror, heals the settings key). `list` is therefore
not a pure read. The control was stopped before `list`; no real vault was consulted.

## Goal

An official readonly/availability mode: `totp status [--json]`.

- No key generation, no `writeKeyring`, no `healSettingsKey`, no `saveStore`, no
  file/directory creation of any kind.
- Output only `{status: "available"|"absent"|"inaccessible", accountCount?}` —
  never a seed, never a code.
- Exit codes: 0 for available/absent, 3 for inaccessible.

## Scope

- `src/lib.ts`: `resolveMasterKeyReadOnly()` + `vaultStatusReadOnly()` (lookup of the
  settings copy and keyring mirror + in-memory trial decrypt only), plus selftest
  additions asserting status writes nothing (file set + byte checksums unchanged),
  fresh dir stays empty, broken key → inaccessible.
- `tool/totp.ts`: `status [--json]` subcommand + USAGE line.
- Docs: README.md, CONFIG.md, src/skill.md direct availability/read-only mandates to
  `status` instead of `list`.
- `scripts/sync-manifest.ts` + regenerated `open-bot.plugin.json`: bring the sync
  script back in agreement with the published v0.3.1 reality (camera description,
  jsqr.umd.min.js files entry, camera skill step lost in source) so regenerating does
  not regress v0.3.x content; then embed the new tool + skill source.
- Version: 0.4.0 (minor feature).

## Out of scope

- No behavior change to `list`/`code`/`import` (they keep provisioning by design and
  stay documented for setup). No release/publish in this session — explicit user
  confirmation required first. No real vault consulted or modified; all verification
  uses temp `TOTP_VAULT_DATA_DIR`/`TOTP_VAULT_CONFIG`.

## Correction round 1 (review blockers: missing-guided-tour / guided-tour-app-tab)

The first review round approved Security and Good practices but UI/UX and Directive
filed the same enforced release blocker: the `kind: "app"` tab (pre-existing since
v0.2.x) ships no bilingual guided tour and DIRECTIVE.md records no opt-out. Fix
adopted (no opt-out — the user never asked for one):

- `src/server/tour.json`: 6 bilingual (en/fr) steps — welcome, add button, live
  codes list, card actions, search filter, replay — grounded on stable
  `data-ob-tour` targets, no write step.
- `src/server/index.html`: `data-ob-tour` on the real Add button, search input,
  list container; new Tour button (`data-ob-tour="help.tour"`).
- `src/server/app.ts`: `openbot.tours.simulate("totp-demo-card", …)` injects ONE
  fictional demo card (fake issuer/label, static `123 456`, no secret) so the
  targets exist on a fresh vault; cleanup restores the exact previous DOM and never
  clobbers cards arriving meanwhile; Tour button calls
  `openbot.tours.offer("totp-vault-tour")`, feature-checked (hidden when absent).
- Manifest: `files[] += tour.json (exec:false)`, `dashboard.tours = [{ id:
  "totp-vault-tour", title: "Guided tour · Visite guidée", source:
  "src/server/tour.json", trigger: "first-open" }]` (the host validator requires
  the files[] SOURCE path — see round 2).
- `scripts/uitest.ts`: case 17 — replay offers the tour id, targets present,
  simulate injects/cleans the demo card on an empty vault AND next to real cards.

## Correction round 2 (Directive blocker tour-source-not-files-name + license)

**Tour source form — resolved by host evidence** (the blocker itself offered this
resolution: "attach concrete evidence from the schema/host that the files[] source
path is accepted"). The enforced validator is authoritative over the skill-doc
example, which is outdated:

- `/opt/open-bot/plugin-dev.js` `tourRefs()` (line ~1653): a tour is valid only if
  `files.some((f) => f?.source === r.source && f.exec === false)` — i.e.
  `dashboard.tours[].source` must equal a files[] entry's SOURCE PATH with
  `exec: false`.
- Measured on this checkout: `source: "tour.json"` (files[] name form, as the
  pages-theme.md example shows) → `ob-plugin validate` returns "rejected for
  publish: the manifest failed validation"; `source: "src/server/tour.json"`
  (files[] source path) → "valid". Current manifest uses the validated form.
- Host runtime `STEP_KEYS` (plugin-dev.js) accepts every key used in tour.json.

**jsQR license attribution — corrected to the verified truth**: jsqr@1.4.0 is
licensed Apache-2.0 (npm package.json `license` field and the official
github.com/cozmo/jsQR LICENSE, both fetched 2026-12-20) — the previously shipped
jsqr.LICENSE (Apache-2.0 text) was CORRECT; the "MIT" labels were the error.
Fixed: README.md and the app.ts comment now say Apache-2.0, and
`files[] += { name: "jsqr.license", source: "src/server/jsqr.LICENSE", exec:
false }` so redistributed copies carry the license text (Apache-2.0 §4a, flagged
by Security, Good practices and Directive). Payload file names are
lowercase-only per the manifest schema, hence the `.license` name.

**status --json** output made compact (single line) — machine output for
read-only mandates.

Deferred recommendations (recorded for a later round, non-blockers): server
fail-open on empty token + loopback Host validation (server.ts), QR upload size
cap, compact --json for the legacy commands, master key in argv channel,
selftest env save/restore, tour demo card re-injection after mid-tour rebuilds,
UI/UX language-source (?lang=/x-open-bot-language), server-error l10n, keyboard
drop zone, a11y labels/live regions, initial loading hint, pause-hidden poll,
clock-skew, BarcodeDetector guard, jsqr.LICENSE bare-text attribution lines.

## Correction round 3 (install-time discovery: runtime tour metadata)

`ob-plugin install --path` (post-approval testing) failed at payload resolution:
the host RUNTIME parser (`parseTour`, plugin-dev.js:1703) requires the tour.json
itself to carry `id` (slug), `title` (plain or {en,fr}) and `version` (positive
integer) on top of `steps` — the manifest validator (`tourRefs`) never checks
these. Fixed: tour.json gains `id: "totp-vault-tour"` (matches the manifest
tours[].id), bilingual title, `version: 1`. No behavioral change; no other file
touched. This is exactly the "host tour parsing semantics" item the round-2
Security report listed as unverified.

## Correction round 4 (marketplace review rejection → v0.4.1, auth fail-closed)

The marketplace security review of v0.4.0 rejected with two HIGH findings in
`src/server/server.ts` (both were deferred local recommendations, now resolved):

1. **Fail-open authentication**: `authorized()` returned `true` when
   `OPEN_BOT_PAGE_TOKEN` was unset. Fixed: unset/empty token → `false` (403) —
   the host misconfiguration surfaces as closed access, never an open vault.
2. **Fixed `dev-preview` credential** (loopback-tolerated) plus the equivalent
   missing-header loopback bypass: removed entirely. One credential, exact
   `x-open-bot-page-token === TOKEN`, on every non-healthz route.

`/healthz` stays unauthenticated per the page-server contract. Regression:
uitest case 18 (scratch tokenless server on port 4794: healthz open, no-token
403, dev-preview 403, missing-header-from-loopback 403, wrong-token 403 on the
main server, exact token authorizes) and token headers injected into both
happy-dom fetch wrappers (the page's fetches previously rode on the removed
loopback tolerance). Version 0.4.1 (patch).

## Acceptance

- bun test green (selftest including the new status checks).
- Post-install live checks with temp env: fresh dir → exit 0 `{status:"absent"}` and
  no files created; provisioned temp store → `{status:"available",accountCount:N}`
  with bytes unchanged; store + wrong key → `{status:"inaccessible"}`, exit 3.
- Unanimous council approval; only intended files staged.
