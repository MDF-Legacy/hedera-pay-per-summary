# hedera-pay-per-summary

Pay-per-call text summarisation on **Hedera testnet**, gated by **x402** and
settled via the **Blocky402 facilitator**. A budgeting agent discovers the
service, pays **0.001 HBAR per call** (no API key, no subscription), and every
settlement + agent decision is written to a **Hedera Consensus Service (HCS)**
audit topic.

Built for the **ETHGlobal Agentic Markets** hackathon — Hedera bounty
**"AI & Agentic Payments on Hedera"** ($6,000 split evenly among all
qualifying projects).

## What it proves

1. A **live x402-gated service** on `hedera:testnet` — unpaid calls get
   `402 PAYMENT-REQUIRED` with the price, payee, and facilitator.
2. An **agent that discovers it and pays per use** — it reads the 402, signs
   a Hedera transfer for the exact amount, retries with the payment proof,
   and gets the result.
3. **Settlement via the Blocky402 facilitator** (`https://api.testnet.blocky402.com`).
4. **At least one real paid request end-to-end** on testnet (see below).
5. A public **audit trail on HCS** — every settlement and agent decision is
   a message on one HCS topic.

## Architecture

```
Agent (own testnet wallet, hard budget)
  │  1. GET /            — discover endpoint, price, network, facilitator
  │  2. POST /v1/summarize { text }   — no payment yet
  ▼
Service (Express + @x402/express)
  │  402 PAYMENT-REQUIRED — scheme exact, hedera:testnet,
  │  0.001 HBAR (100,000 tinybars), payTo = service wallet
  │  facilitator = https://api.testnet.blocky402.com
  ▼
Agent signs a Hedera TransferTransaction (agent -> service, 0.001 HBAR)
and retries with the payment proof in the X-PAYMENT header.
  ▼
Service asks Blocky402 /verify -> on success runs the summariser,
returns the summary, and writes a settlement record to HCS.
Blocky402 co-signs and submits the transfer (async settlement).
  ▼
Agent finds the settlement on the Hedera testnet mirror node and prints
the Hashscan link, then writes its decision to the same HCS topic.
```

## The work: extractive summarisation

The service summarises text by scoring sentences on word frequency
(stopwords excluded) and returning the top sentences in original order.
Deterministic, offline, no model download, no API key — the point is the
payment rail, and the work is real and useful.

## Setup

### 1. Testnet wallets

Create **two ECDSA accounts** at https://portal.hedera.com (email signup):
one for the service (receiver), one for the agent (payer). Each gets
10,000 test HBAR from the faucet. No real money anywhere.

```bash
cp .env.example .env
# Fill in HEDERA_SERVICE_ACCOUNT_ID / HEDERA_SERVICE_PRIVATE_KEY
# and     HEDERA_AGENT_ACCOUNT_ID   / HEDERA_AGENT_PRIVATE_KEY
```

### 2. Install and run the service

```bash
npm install
npm run service        # http://localhost:4021
```

### 3. Create the HCS audit topic (once)

```bash
npm run hcs-topic      # prints HCS_TOPIC_ID — paste it into .env
```

### 4. Run the agent (pays per call)

```bash
node src/agent.mjs "Hedera is a public distributed ledger. It uses hashgraph consensus for fast finality. Developers build on it with the JavaScript SDK. The cat sat on the mat."
```

The agent prints the summary, the cost, total spent vs budget, and the
**Hashscan link** to the settlement transaction.

## Payment flow (per request)

1. Agent `GET /` — discovers the endpoint and the price (0.001 HBAR).
2. Agent checks its budget (`BUDGET_HBAR`, default 0.01). Refuses if the
   price exceeds what is left.
3. Agent `POST /v1/summarize` — gets `402` with the payment requirements
   in the `PAYMENT-REQUIRED` header.
4. Agent signs a Hedera transfer (agent → service, 100,000 tinybars) and
   retries with the payment proof.
5. Service verifies with Blocky402, runs the summariser, returns the result,
   writes a settlement record to HCS.
6. Agent looks the settlement up on the testnet mirror node, prints the
   Hashscan link, and writes its decision to HCS.

## Verification (working principle, not test counts)

- `npm test` — summariser unit tests + the 402 gate shape (unpaid call
  returns 402 with scheme `exact`, network `hedera:testnet`, amount
  `100000` tinybars, asset `0.0.0`, and the Blocky402 feePayer
  `0.0.7162784` in the requirements).
- **End-to-end paid requests (the real proof)** — the agent paid
  **0.001 HBAR per call** on Hedera testnet, settled via the Blocky402
  facilitator, each independently confirmed on the mirror node:
  - Run 1: https://hashscan.io/testnet/transaction/0.0.7162784-1796387301-284136181
  - Run 2: https://hashscan.io/testnet/transaction/0.0.7162784-1796387324-509236927
  - Run 3: https://hashscan.io/testnet/transaction/0.0.7162784-1796387372-821100516
  - Run 4 (demo video): https://hashscan.io/testnet/transaction/0.0.7162784-1796387586-152682725
  - Agent `0.0.11717062` → service `0.0.11717033`, 100,000 tinybars each.
    Total paid: 0.004 HBAR. Service returns a real 3-sentence extractive
    summary each time. The demo video shows run 4 live.
- **HCS audit trail:** topic `0.0.11728424` — 6 messages (3 service
  settlements + 3 agent decisions), one per paid request.
- **Balances after the runs:** service `0.0.11717033` ~1,099.78 ℏ,
  agent `0.0.11717062` ~999.98 ℏ. Faucet note: the portal currently
  grants 1,000 ℏ per new account (not 10,000) and caps the faucet at
  100 ℏ/day — still ~1M paid calls at 0.001 HBAR each.

## Files

- `src/service.mjs` — Express service + x402 gate (Blocky402 testnet).
- `src/agent.mjs` — budgeting agent CLI (discover → budget check → pay → prove).
- `src/summarize.mjs` — extractive summariser (pure, no dependencies).
- `src/hcs.mjs` — HCS audit topic helpers.
- `test/gate.test.mjs` — summariser tests + 402 gate test.

## License

MIT
