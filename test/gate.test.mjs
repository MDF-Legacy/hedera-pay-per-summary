// Tests for hedera-pay-per-summary.
//  - Summariser unit tests (pure, no network).
//  - x402 gate test: an unpaid POST must return 402 with the exact payment
//    requirements (scheme, network, price, payTo, facilitator). This runs the
//    real service with a placeholder payTo account — no Hedera account needed
//    to prove the gate shape, because the 402 is generated locally before
//    any chain interaction.
// Run: npm test

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { summarize, splitSentences } from '../src/summarize.mjs';

const SERVICE_PORT = 4551;
const SERVICE_URL = `http://127.0.0.1:${SERVICE_PORT}`;

test('summariser: empty text', () => {
  const r = summarize('');
  assert.equal(r.summary, '');
  assert.equal(r.inputSentences, 0);
});

test('summariser: short text is returned whole', () => {
  const r = summarize('Cats sleep a lot. Dogs bark at strangers.');
  assert.equal(r.inputSentences, 2);
  assert.match(r.summary, /Cats sleep/);
  assert.match(r.summary, /Dogs bark/);
});

test('summariser: picks the most representative sentences, in order', () => {
  const text = [
    'Hedera is a public distributed ledger.',
    'Hedera uses hashgraph consensus for fast finality.',
    'The cat sat on the mat.',
    'Hashgraph consensus gives Hedera high throughput and low fees.',
    'Birds fly south in winter.',
    'Developers build on Hedera with the JavaScript SDK.',
  ].join(' ');
  const r = summarize(text, 2);
  assert.equal(r.sentences.length, 2);
  // Top sentences must be about Hedera/hashgraph, and in original order.
  assert.ok(r.sentences.every((s) => /Hedera|hashgraph/i.test(s)));
  assert.ok(r.summary.indexOf(r.sentences[0]) < r.summary.indexOf(r.sentences[1]));
});

test('summariser: splitSentences handles ? and !', () => {
  assert.equal(splitSentences('Really? Yes! No.').length, 3);
});

test('x402 gate: unpaid POST returns 402 with exact payment requirements', async () => {
  const child = spawn(process.execPath, ['src/service.mjs'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: {
      ...process.env,
      PORT: String(SERVICE_PORT),
      HEDERA_SERVICE_ACCOUNT_ID: '0.0.999999',
      X402_TESTNET_FACILITATOR_URL: 'https://api.testnet.blocky402.com',
    },
    stdio: 'ignore',
  });
  try {
    // Wait for the service to listen.
    let up = false;
    for (let i = 0; i < 50 && !up; i++) {
      try {
        const r = await fetch(`${SERVICE_URL}/health`);
        up = r.ok;
      } catch { /* not up yet */ }
      if (!up) await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(up, 'service did not start');

    // Discovery endpoint.
    const info = await (await fetch(`${SERVICE_URL}/`)).json();
    assert.equal(info.network, 'hedera:testnet');
    assert.equal(info.price.hbar, '0.001');
    assert.equal(info.payTo, '0.0.999999');
    assert.match(info.facilitator, /blocky402/);

    // Unpaid call -> 402. In x402 v2 the payment requirements travel in the
    // PAYMENT-REQUIRED response header as base64 JSON (body is just an error).
    const res = await fetch(`${SERVICE_URL}/v1/summarize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hedera is fast. Hedera is cheap. Hedera is secure. Hedera is fair.' }),
    });
    assert.equal(res.status, 402, `expected 402, got ${res.status}`);
    const header = res.headers.get('payment-required');
    assert.ok(header, '402 must carry a PAYMENT-REQUIRED header');
    const body = JSON.parse(Buffer.from(header, 'base64').toString('utf8'));
    assert.equal(body.x402Version, 2);
    const accepts = body.accepts ?? [];
    assert.ok(Array.isArray(accepts) && accepts.length > 0, '402 must carry payment requirements');
    const req = accepts[0];
    assert.equal(req.scheme, 'exact');
    assert.equal(req.network, 'hedera:testnet');
    assert.equal(req.payTo, '0.0.999999');
    assert.equal(String(req.amount), '100000', 'price must be 100000 tinybars (0.001 HBAR)');
    assert.equal(req.asset, '0.0.0', 'asset must be native HBAR');
    // The feePayer comes from the Blocky402 testnet facilitator itself —
    // proof the service is wired to the real facilitator.
    assert.equal(req.extra?.feePayer, '0.0.7162784');
  } finally {
    child.kill('SIGTERM');
  }
});
