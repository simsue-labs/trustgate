#!/usr/bin/env node
// Add the Verified by Concordium badge block to the live card and re-anchor its hash on chain.
//
//   node scripts/upgrade-badge.mjs
//
// Two writes: setAgentURI with the new card hash, then the card file itself is served unchanged.
// Run scripts/publish-card.mjs again first if the base card content changed.
import fs from 'node:fs';
import path from 'node:path';
import { WalletProxyChain, loadAccount, updateContract } from '../src/chain.js';
import { buildAgentBadge, buildSetAgentUri } from '../src/registry.js';
import { sha256 } from './lib/hash.mjs';

const CARD_FILE = process.env.CARD_FILE ?? 'web/.well-known/agent-card.json';
const AGENT_URI = process.env.AGENT_URI ?? 'https://simsue-labs.github.io/trustgate/.well-known/agent-card.json';
const STATE_FILE = process.env.AGENT_STATE_FILE ?? 'data/agent.json';
const account = loadAccount(process.env.OWNER_ACCOUNT_FILE ?? 'keys/seller/account.export.json');

const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
if (!state.tokenId) throw new Error('data/agent.json has no tokenId - run scripts/register-agent.mjs first');

const current = fs.readFileSync(CARD_FILE, 'utf8');
const badged = await buildAgentBadge({
  card_json: current,
  owner_account: account.address,
  token_id: state.tokenId,
  agent_wallet: account.address,
});
const next = badged.agent_card_json ?? badged.card_json;
if (!next) throw new Error(`unexpected badge tool output: ${Object.keys(badged)}`);
const digest = sha256(next);
if (badged.metadata_hash_hex && badged.metadata_hash_hex !== digest) {
  throw new Error('badge builder hash does not match the bytes it returned');
}

fs.mkdirSync(path.dirname(CARD_FILE), { recursive: true });
fs.writeFileSync(CARD_FILE, next);

const built = await buildSetAgentUri({
  sender: account.address,
  token_id: state.tokenId,
  agent_uri: AGENT_URI,
  metadata_hash_hex: digest,
});
const chain = new WalletProxyChain();
const txHash = await updateContract(chain, account, {
  contract: built.contract_address ?? state.contract,
  receiveName: built.receive_name,
  parameterHex: built.parameter_hex,
  energy: Number(built.suggested_energy ?? 30000),
});

state.cardHash = digest;
state.badgeTx = txHash;
fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
console.log(`card updated with badge, hash ${digest}`);
console.log(`setAgentURI finalized ${txHash}`);
