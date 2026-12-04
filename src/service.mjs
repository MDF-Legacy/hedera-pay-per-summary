// Pay-per-call summarisation service on Hedera testnet.
// One endpoint, gated by x402 (scheme "exact", native HBAR), settled via
// the Blocky402 facilitator on hedera:testnet.
//   Unpaid POST /v1/summarize  -> 402 PAYMENT-REQUIRED (price, payTo, facilitator)
//   Paid   POST /v1/summarize  -> 200 { summary, ... }
// The "work" is a deterministic extractive summariser (src/summarize.mjs) —
// real, useful, and offline: no model download, no API key.
// Every paid call is written to the HCS audit topic when configured.

import { config } from 'dotenv';
import express from 'express';
import { paymentMiddleware } from '@x402/express';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { ExactHederaScheme } from '@x402/hedera/exact/server';
import { summarize } from './summarize.mjs';
import { makeClient, submitAudit } from './hcs.mjs';

config();

const PORT = parseInt(process.env.PORT ?? '4021', 10);
const FACILITATOR_URL = process.env.X402_TESTNET_FACILITATOR_URL ?? 'https://api.testnet.blocky402.com';
const SERVICE_ACCOUNT_ID = process.env.HEDERA_SERVICE_ACCOUNT_ID ?? '';
const SERVICE_PRIVATE_KEY = process.env.HEDERA_SERVICE_PRIVATE_KEY ?? '';
const HCS_TOPIC_ID = process.env.HCS_TOPIC_ID ?? '';

// 0.001 HBAR per call = 100,000 tinybars. Pay per use, no subscription.
const PRICE_TINYBARS = '100000';
const PRICE_HBAR = '0.001';

if (!SERVICE_ACCOUNT_ID) {
  console.error('✗ HEDERA_SERVICE_ACCOUNT_ID is required in .env');
  process.exit(1);
}

const facilitatorClient = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
const resourceServer = new x402ResourceServer(facilitatorClient).register(
  'hedera:*',
  new ExactHederaScheme({}),
);

const app = express();
app.use(express.json({ limit: '1mb' }));

// Discovery: the agent reads this first — endpoint, price, network, facilitator.
app.get('/', (_req, res) => {
  res.json({
    service: 'hedera-pay-per-summary',
    description: 'Pay-per-call text summarisation. No API key, no subscription — pay 0.001 HBAR per call via x402.',
    endpoint: 'POST /v1/summarize',
    price: { hbar: PRICE_HBAR, tinybars: PRICE_TINYBARS },
    network: 'hedera:testnet',
    scheme: 'exact',
    asset: 'HBAR (0.0.0)',
    payTo: SERVICE_ACCOUNT_ID,
    facilitator: FACILITATOR_URL,
    audit: HCS_TOPIC_ID ? { hcsTopicId: HCS_TOPIC_ID } : 'not configured',
  });
});

app.get('/health', (_req, res) => res.json({ status: 'ok', port: PORT }));

app.use(paymentMiddleware(
  {
    'POST /v1/summarize': {
      accepts: [{
        scheme: 'exact',
        price: { asset: '0.0.0', amount: PRICE_TINYBARS },
        network: 'hedera:testnet',
        payTo: SERVICE_ACCOUNT_ID,
      }],
      description: 'Extractive text summary — 0.001 HBAR per call',
      mimeType: 'application/json',
    },
  },
  resourceServer,
));

let hcsClient = null;
if (HCS_TOPIC_ID && SERVICE_PRIVATE_KEY) {
  try {
    hcsClient = makeClient(SERVICE_ACCOUNT_ID, SERVICE_PRIVATE_KEY);
    console.log(`✓ HCS audit enabled — topic ${HCS_TOPIC_ID}`);
  } catch (err) {
    console.error('✗ HCS client failed, audit disabled:', err.message);
  }
}

app.post('/v1/summarize', async (req, res) => {
  const { text, sentences } = req.body ?? {};
  if (typeof text !== 'string' || text.trim().length === 0) {
    res.status(400).json({ error: 'body.text (non-empty string) is required' });
    return;
  }
  const maxSentences = Number.isInteger(sentences) && sentences > 0 && sentences <= 10 ? sentences : 3;
  const result = summarize(text, maxSentences);

  // Best-effort audit record — never fail a paid response over it.
  if (hcsClient) {
    submitAudit(hcsClient, HCS_TOPIC_ID, {
      type: 'settlement',
      endpoint: 'POST /v1/summarize',
      priceTinybars: PRICE_TINYBARS,
      payTo: SERVICE_ACCOUNT_ID,
      inputChars: text.length,
      outputSentences: result.sentences.length,
    }).catch((err) => console.error('HCS audit failed (non-fatal):', err.message));
  }

  res.json({
    summary: result.summary,
    sentences: result.sentences,
    inputSentences: result.inputSentences,
    inputChars: text.length,
    priceHbar: PRICE_HBAR,
    network: 'hedera:testnet',
  });
});

app.listen(PORT, () => {
  console.log(`\n🚀 hedera-pay-per-summary running on http://localhost:${PORT}`);
  console.log(`   POST /v1/summarize — 0.001 HBAR per call, x402 exact, hedera:testnet`);
  console.log(`   payTo: ${SERVICE_ACCOUNT_ID}`);
  console.log(`   facilitator: ${FACILITATOR_URL}\n`);
});
