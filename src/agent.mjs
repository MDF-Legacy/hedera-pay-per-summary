// Budgeting agent — discovers the pay-per-summary service, pays per use in
// HBAR via x402, and proves the settlement on Hashscan.
//   node src/agent.mjs "text to summarise..."
//   node src/agent.mjs --file path/to/text.txt
// The agent has its own Hedera testnet wallet, a hard budget (BUDGET_HBAR),
// and refuses to pay when the price exceeds what is left. No API key, no
// subscription — it reads the 402, pays the exact amount through the
// Blocky402 facilitator, retries with the payment proof, and gets the result.
// After a paid call it finds the settlement transaction on the Hedera testnet
// mirror node and prints the Hashscan link, then writes the decision +
// settlement to the HCS audit topic.

import { config } from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { createClientHederaSigner } from '@x402/hedera';
import { PrivateKey } from '@hiero-ledger/sdk';
import { makeClient, submitAudit } from './hcs.mjs';

config();

const __dirname = dirname(fileURLToPath(import.meta.url));
const SPENT_FILE = resolve(__dirname, '../spent.json');
const MIRROR_NODE = 'https://testnet.mirrornode.hedera.com/api/v1';

const SERVICE_URL = (process.env.SERVICE_URL ?? 'http://localhost:4021').replace(/\/$/, '');
const AGENT_ACCOUNT_ID = process.env.HEDERA_AGENT_ACCOUNT_ID ?? '';
const AGENT_PRIVATE_KEY = process.env.HEDERA_AGENT_PRIVATE_KEY ?? '';
const BUDGET_HBAR = parseFloat(process.env.BUDGET_HBAR ?? '0.01');
const HCS_TOPIC_ID = process.env.HCS_TOPIC_ID ?? '';

function loadSpent() {
  try {
    if (existsSync(SPENT_FILE)) return JSON.parse(readFileSync(SPENT_FILE, 'utf8')).spentHbar ?? 0;
  } catch { /* start fresh */ }
  return 0;
}
function saveSpent(spentHbar) {
  writeFileSync(SPENT_FILE, JSON.stringify({ spentHbar, updatedAt: new Date().toISOString() }, null, 2));
}

function getInputText() {
  const args = process.argv.slice(2);
  const fileIdx = args.indexOf('--file');
  if (fileIdx >= 0 && args[fileIdx + 1]) return readFileSync(args[fileIdx + 1], 'utf8');
  const text = args.filter((a) => a !== '--file').join(' ').trim();
  if (text) return text;
  console.error('Usage: node src/agent.mjs "text to summarise..."  OR  node src/agent.mjs --file path/to/text.txt');
  process.exit(1);
}

// Find the settlement tx on the mirror node: most recent cryptoTransfer where
// the agent sent exactly `tinybars` to the service account. Polls because the
// facilitator settles asynchronously (a few seconds after the 200 response).
// `sinceSec` (epoch seconds, set just before paying) keeps a later run from
// matching an earlier run's identical-amount settlement.
async function findSettlementTx(agentId, serviceId, tinybars, sinceSec = 0, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(
        `${MIRROR_NODE}/transactions?account.id=${agentId}&transactiontype=cryptotransfer&limit=25&order=desc`,
      );
      if (res.ok) {
        const data = await res.json();
        for (const tx of data.transactions ?? []) {
          if (!tx.result || tx.result !== 'SUCCESS') continue;
          if (parseFloat(tx.consensus_timestamp) <= sinceSec) continue;
          const out = (tx.transfers ?? []).find(
            (t) => t.account === agentId && t.amount === -tinybars,
          );
          const inn = (tx.transfers ?? []).find(
            (t) => t.account === serviceId && t.amount === tinybars,
          );
          if (out && inn) return tx.transaction_id;
        }
      }
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 3000));
  }
  return null;
}

async function main() {
  if (!AGENT_ACCOUNT_ID || !AGENT_PRIVATE_KEY) {
    console.error('✗ HEDERA_AGENT_ACCOUNT_ID and HEDERA_AGENT_PRIVATE_KEY are required in .env');
    process.exit(1);
  }
  const text = getInputText();

  // 1. Discover the service — no hardcoded price; read it from the service.
  console.log(`🔍 Discovering service at ${SERVICE_URL} …`);
  const infoRes = await fetch(`${SERVICE_URL}/`);
  if (!infoRes.ok) throw new Error(`service discovery failed: HTTP ${infoRes.status}`);
  const info = await infoRes.json();
  const priceHbar = parseFloat(info.price?.hbar ?? '0');
  const priceTinybars = parseInt(info.price?.tinybars ?? '0', 10);
  const serviceId = info.payTo;
  console.log(`✓ Found: ${info.service} — ${info.price.hbar} HBAR/call, network ${info.network}, facilitator ${info.facilitator}`);

  // 2. Budget check — refuse when the price exceeds what is left.
  const spent = loadSpent();
  const remaining = BUDGET_HBAR - spent;
  console.log(`💰 Budget: ${BUDGET_HBAR} HBAR total, ${spent.toFixed(6)} spent, ${remaining.toFixed(6)} left. This call costs ${priceHbar} HBAR.`);
  if (priceHbar <= 0 || priceTinybars <= 0 || !serviceId) throw new Error('service did not advertise a usable price/payTo');
  if (priceHbar > remaining) {
    console.log('⛔ REFUSED: price exceeds remaining budget. Not paying.');
    process.exit(2);
  }

  // 3. Pay per use: wrapFetchWithPayment handles 402 -> sign -> retry.
  const signer = createClientHederaSigner(
    AGENT_ACCOUNT_ID,
    PrivateKey.fromStringECDSA(AGENT_PRIVATE_KEY),
    { network: 'hedera:testnet' },
  );
  const client = new x402Client()
    .register('hedera:testnet', new ExactHederaScheme(signer))
    // HBAR (asset 0.0.0) is not a default asset in the client's spend
    // controls, so opt it in explicitly. Cap is 1,000,000 tinybars (0.01
    // HBAR) — the agent's own total budget; each call is 100,000 tinybars.
    // Safety rails stay on.
    .setSpendControls({
      allowedAssets: [
        { network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: '1000000' },
      ],
    });
  const payFetch = wrapFetchWithPayment(fetch, client);

  console.log('💳 Calling service (expecting 402, then paying) …');
  const payStartSec = Math.floor(Date.now() / 1000);
  const res = await payFetch(`${SERVICE_URL}/v1/summarize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`service returned HTTP ${res.status}: ${body.slice(0, 500)}`);
  }
  const result = await res.json();
  const newSpent = parseFloat((spent + priceHbar).toFixed(6));
  saveSpent(newSpent);

  console.log(`\n✅ Paid ${priceHbar} HBAR. Total spent: ${newSpent.toFixed(6)} / ${BUDGET_HBAR} HBAR.`);
  console.log(`\n📝 SUMMARY:\n${result.summary}\n`);

  // 4. Prove the settlement on Hashscan via the mirror node.
  console.log('🔎 Finding the settlement transaction on the mirror node …');
  const txId = await findSettlementTx(AGENT_ACCOUNT_ID, serviceId, priceTinybars, payStartSec);
  const hashscanUrl = txId ? `https://hashscan.io/testnet/transaction/${txId}` : null;
  if (hashscanUrl) console.log(`🔗 Settlement: ${hashscanUrl}`);
  else console.log('⚠ Settlement tx not found on the mirror node yet (facilitator settles async — check the service account on Hashscan).');

  // 5. Audit trail — decision + settlement on HCS (best effort).
  if (HCS_TOPIC_ID) {
    try {
      const hcs = makeClient(AGENT_ACCOUNT_ID, AGENT_PRIVATE_KEY);
      await submitAudit(hcs, HCS_TOPIC_ID, {
        type: 'agent-decision',
        decision: 'paid',
        endpoint: 'POST /v1/summarize',
        priceHbar,
        serviceAccountId: serviceId,
        settlementTxId: txId,
        hashscanUrl,
        inputChars: text.length,
        totalSpentHbar: newSpent,
      });
      console.log(`📜 Audit record written to HCS topic ${HCS_TOPIC_ID}`);
      hcs.close();
    } catch (err) {
      console.error('HCS audit failed (non-fatal):', err.message);
    }
  }
}

main().catch((err) => {
  console.error('✗ Agent failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
