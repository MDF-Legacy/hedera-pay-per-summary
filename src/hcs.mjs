// Hedera Consensus Service (HCS) audit helpers.
// Every settlement and every agent decision is written to one HCS topic so
// the payment trail is public, ordered, and tamper-evident. One SDK call
// per record. Uses @hiero-ledger/sdk (the current name for @hashgraph/sdk).

import {
  Client,
  PrivateKey,
  TopicCreateTransaction,
  TopicMessageSubmitTransaction,
  TopicId,
} from '@hiero-ledger/sdk';

export function makeClient(accountId, privateKeyStr) {
  const client = Client.forTestnet();
  client.setOperator(accountId, PrivateKey.fromStringECDSA(privateKeyStr));
  return client;
}

// Create the audit topic once. Returns the topic id string (e.g. "0.0.123456").
// Prints it — put it in .env as HCS_TOPIC_ID.
export async function createAuditTopic(client) {
  const tx = await new TopicCreateTransaction()
    .setTopicMemo('hedera-pay-per-summary audit trail — settlements + agent decisions')
    .execute(client);
  const receipt = await tx.getReceipt(client);
  const topicId = receipt.topicId.toString();
  console.log(`HCS audit topic created: ${topicId}`);
  return topicId;
}

// Submit one JSON record to the topic. Returns the consensus timestamp.
export async function submitAudit(client, topicId, record) {
  const message = JSON.stringify({ ...record, ts: new Date().toISOString() });
  const tx = await new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString(topicId))
    .setMessage(message)
    .execute(client);
  const receipt = await tx.getReceipt(client);
  return receipt.topicSequenceNumber?.toString() ?? null;
}

// CLI: node src/hcs.mjs create-topic
// (Reads HEDERA_SERVICE_ACCOUNT_ID / HEDERA_SERVICE_PRIVATE_KEY from .env)
if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'create-topic') {
  const { config } = await import('dotenv');
  config();
  const accountId = process.env.HEDERA_SERVICE_ACCOUNT_ID;
  const key = process.env.HEDERA_SERVICE_PRIVATE_KEY;
  if (!accountId || !key) {
    console.error('HEDERA_SERVICE_ACCOUNT_ID and HEDERA_SERVICE_PRIVATE_KEY are required in .env');
    process.exit(1);
  }
  const client = makeClient(accountId, key);
  try {
    const topicId = await createAuditTopic(client);
    console.log(`\nAdd this to .env:\nHCS_TOPIC_ID=${topicId}`);
  } finally {
    client.close();
  }
}
