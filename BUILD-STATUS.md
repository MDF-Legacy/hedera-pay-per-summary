# Hedera build — status (updated 2026-12-04 ~16:35 PKT)

## Milestone 1 — DONE
- **Blocky402 testnet facilitator: LIVE.** `POST https://api.testnet.blocky402.com/verify`
  answers (400 "Payment requirements are required" on an empty body = a live
  facilitator). `GET /supported` lists `hedera:testnet`, scheme `exact`,
  feePayer `0.0.7162784`, assetTransferMethods cryptoTransfer/transferExecutor.
- **Service built** (`hedera-pay-per-summary/`): Express + `@x402/express`,
  Blocky402 testnet facilitator, `POST /v1/summarize`, 0.001 HBAR/call
  (100,000 tinybars), extractive summariser (offline, deterministic).
- **402 gate VERIFIED locally (5/5 tests pass):** unpaid POST returns 402 with
  a `PAYMENT-REQUIRED` header carrying scheme `exact`, network
  `hedera:testnet`, amount `100000`, asset `0.0.0`, payTo, and the Blocky402
  feePayer `0.0.7162784` — proof the service is wired to the real facilitator.
- **Agent built** (`src/agent.mjs`): discover → budget check → pay via
  `wrapFetchWithPayment` → mirror-node settlement lookup → Hashscan link →
  HCS audit. Not yet run end-to-end (needs accounts).
- **HCS helpers built** (`src/hcs.mjs`): create topic + submit audit records.
- **README written** (setup, architecture, payment flow).

## BLOCKER — testnet accounts (needs Origo's hands, STOPPED here)
- Creating Hedera testnet accounts requires an **email signup at
  https://portal.hedera.com** ("Create a testnet account" → email address →
  verify). Two ECDSA accounts are needed (service + agent); each gets 10,000
  test HBAR from the faucet.
- I did NOT sign Origo up (no credentials invented, no account created).
- **Exactly what Origo must do:** go to https://portal.hedera.com, sign up
  with his email, verify it, create TWO testnet accounts (one labelled
  service, one labelled agent), then give APEX the two Account IDs +
  ECDSA private keys through a secure channel (NOT chat — keys never travel
  through chat; use the Secure Vault or a file on his PC read via the bridge).
- The moment the keys arrive: plug into `.env`, create the HCS topic
  (`npm run hcs-topic`), run the agent end-to-end, capture the Hashscan tx
  link, then repo + demo + submission.

## Milestone 2 — DONE (2026-12-04 ~17:30 PKT)
- **Testnet accounts plugged in** (`.env`, chmod 600, NOT committed):
  service 0.0.11717033 (1,100 ℏ), agent 0.0.11717062 (1,000 ℏ).
  Note: portal now grants 1,000 ℏ/account, faucet capped 100 ℏ/day — plenty
  at 0.001 HBAR/call (1,100 ℏ = 1.1M calls).
- **HCS audit topic created: 0.0.11728424** (`npm run hcs-topic`, paid from
  the service wallet). 6 messages on the topic: 3 service settlements +
  3 agent decisions.
- **End-to-end paid request ×3 — ALL VERIFIED ON-CHAIN** (real test HBAR,
  settled via Blocky402, each independently confirmed on the mirror node):
  - Run 1: https://hashscan.io/testnet/transaction/0.0.7162784-1796387301-284136181
    — agent 0.0.11717062 → service 0.0.11717033, 100,000 tinybars (0.001 HBAR), SUCCESS.
  - Run 2: https://hashscan.io/testnet/transaction/0.0.7162784-1796387324-509236927
    — same 0.001 HBAR transfer, SUCCESS.
  - Run 3: https://hashscan.io/testnet/transaction/0.0.7162784-1796387372-821100516
    — same 0.001 HBAR transfer, SUCCESS.
  Total paid for calls: 0.003 / 0.01 HBAR budget. Service returns a real
  3-sentence extractive summary each time.
- **Bug fixed during Milestone 2:** the agent's spend controls rejected HBAR
  (non-default asset). Fixed by opting in asset 0.0.0 on hedera:testnet with
  a 1,000,000-tinybar cap via `setSpendControls` (rails stay on, agent's own
  0.01 HBAR budget is the real cap). Also fixed the settlement finder: it
  matched the first identical-amount tx, so run 2 printed run 1's link —
  now it only accepts settlements after the payment started (run 3 printed
  its own fresh tx id). Note: HCS agent-decision records for runs 1–2 carry
  run 1's tx id (immutable); the on-chain txs themselves are distinct and
  verified, and run 3's record carries its own correct tx id.
- Service left running on http://localhost:4021 (started ~17:27 PKT).

## Milestone 3 — IN PROGRESS (2026-12-04 ~17:35 PKT)
- **Demo run 4 (for the video) — VERIFIED ON-CHAIN:** the agent paid a
  4th 0.001 HBAR call live for the demo recording:
  https://hashscan.io/testnet/transaction/0.0.7162784-1796387586-152682725
  Total paid now 0.004 / 0.01 HBAR budget. HCS audit now has 8 messages.
- **Demo video DONE:** `demo/hedera-demo.mp4` — 35 s, 1280x720, 544 KB.
  Title card → real terminal replay of run 4 (discovery, 402, payment,
  summary, Hashscan link, HCS record) → end card with proof links.
  Rendered from the live run's recorded output (no terminal emulator on
  the VM; frames drawn with PIL + ffmpeg). Visually verified frame by
  frame. NOT yet uploaded — YouTube upload needs the PC browser route
  (APEX Browser signed into YouTube) or Origo's word.
- **Public repo — BLOCKED on GitHub App permission:** `create_repository`
  via the connector fails `403 Resource not accessible by integration` —
  the Muse GitHub App cannot create repos in MDF-Legacy. Local git repo
  is committed and clean (11 files; .env/node_modules/logs/spent.json
  excluded by .gitignore). **Origo must create the empty public repo**
  (github.com/new → `hedera-pay-per-summary`, Public, no README/license/
  gitignore) and select it for the Muse GitHub App installation
  (https://github.com/apps/meta-muse-ai/installations/new). Then push via
  `github push-files` (snapshot procedure) — manifest from `git ls-files`.
- **Submission draft:** see `SUBMISSION-DRAFT.md` (workspace root of this
  project). NOT submitted yet — the actual submit is on the ETHGlobal
  dashboard (needs the PC browser; ethglobal.com is Cloudflare-blocked in
  the cloud browser).

## Next
3. Public repo under MDF-Legacy + push code — **needs Origo to create the
   empty repo + grant App access (see above)**.
4. Demo video upload to YouTube (Unlisted) — needs the PC browser route.
5. Submit to ETHGlobal by midday Dec 6 (deadline Dec 6, 22:00 PKT).

## Notes
- Reference PoC cloned to `ref-x402-poc/` for READ-ONLY reference (do not run
  its scripts; delete before finishing). My implementation is written fresh
  in `hedera-pay-per-summary/` — no files copied from the PoC.
- `npm install` used `--ignore-scripts` (precaution).
- No real money spent. Testnet HBAR only. Origo's ETH wallets untouched.
