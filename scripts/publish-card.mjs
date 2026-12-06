#!/usr/bin/env node
// Build an Agent Card with the registry's own builder, write exactly those bytes to the file that
// is served at AGENT_URI, and print the SHA-256 that must be anchored on chain.
//
//   AGENT_URI=https://simsue-labs.github.io/trustgate/.well-known/agent-card.json \
//   OWNER_ACCOUNT_FILE=keys/seller/account.export.json node scripts/publish-card.mjs
import fs from 'node:fs';
import path from 'node:path';
import { loadAccount } from '../src/chain.js';
import { buildAgentCard } from '../src/registry.js';
import { sha256 } from './lib/hash.mjs';

const CARD_FILE = process.env.CARD_FILE ?? '.well-known/agent-card.json';
const AGENT_URI = process.env.AGENT_URI ?? 'https://simsue-labs.github.io/trustgate/.well-known/agent-card.json';
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL ?? 'http://localhost:4020';
const account = loadAccount(process.env.OWNER_ACCOUNT_FILE ?? 'keys/seller/account.export.json');

const card = await buildAgentCard({
  name: process.env.AGENT_NAME ?? 'TrustGate Diligence Agent',
  description:
    process.env.AGENT_DESCRIPTION ??
    'Sells a paid counterparty due-diligence report for Concordium accounts: badge validity, owner, balances and payment history. Each report is paid for with an x402 invoice settled in CCD on Concordium, and every step is written to a hash-chained audit log anchored in this agent on-chain metadata.',
  agent_uri: AGENT_URI,
  owner_account: account.address,
  agent_wallet: account.address,
  version: '1.0.0',
  skills: process.env.AGENT_SKILLS ? JSON.parse(process.env.AGENT_SKILLS) : [
    {
      id: 'counterparty-report',
      name: 'Counterparty report',
      description: 'Badge-verified due-diligence report for one Concordium account, paid per call.',
      tags: ['trust', 'due-diligence', 'ccd', 'x402'],
    },
    {
      id: 'audit-anchor',
      name: 'Audit anchor',
      description: 'Returns the current head of the agent audit log and where it is anchored on chain.',
      tags: ['audit', 'eu-ai-act'],
    },
  ],
  services: process.env.AGENT_SERVICES
    ? JSON.parse(process.env.AGENT_SERVICES)
    : [
        { name: 'A2A', endpoint: AGENT_URI, version: '1.0' },
        { name: 'x402', endpoint: `${PUBLIC_BASE_URL}/api/report`, version: '1' },
      ],
});

const bytes = card.agent_card_json;
fs.mkdirSync(path.dirname(CARD_FILE), { recursive: true });
fs.writeFileSync(CARD_FILE, bytes);
const digest = sha256(bytes);
console.log(`card written to ${CARD_FILE} (${Buffer.byteLength(bytes)} bytes)`);
console.log(`agent_uri      : ${AGENT_URI}`);
console.log(`metadata_hash  : ${card.metadata_hash_hex}`);
console.log(`sha256(file)   : ${digest}`);
if (digest !== card.metadata_hash_hex) {
  console.error('WARNING: the written bytes do not hash to the builder output - do not anchor this file.');
  process.exit(1);
}
