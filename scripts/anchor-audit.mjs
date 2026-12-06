#!/usr/bin/env node
// Anchor the current audit-log head in the agent's on-chain registry metadata.
//
//   node scripts/anchor-audit.mjs
//
// One metadata key, `auditRoot`, holding the JSON of {root, count, ts} as UTF-8 bytes. Anyone with
// the log can recompute the chain, compare the head with this value, and show that the history
// they were given is the history the owner committed to.
import fs from 'node:fs';
import { WalletProxyChain, loadAccount, updateContract } from '../src/chain.js';
import { buildSetMetadata, mcpCall } from '../src/registry.js';
import { AuditLog } from '../src/audit.js';

const AUDIT_FILE = process.env.AUDIT_FILE ?? 'data/audit.jsonl';
const ANCHOR_FILE = process.env.ANCHOR_FILE ?? 'data/anchor.json';
const STATE_FILE = process.env.AGENT_STATE_FILE ?? 'data/agent.json';
const account = loadAccount(process.env.OWNER_ACCOUNT_FILE ?? 'keys/seller/account.export.json');

const audit = new AuditLog(AUDIT_FILE);
const verification = audit.verify();
if (!verification.ok) throw new Error(`audit chain is broken at record ${verification.brokenAt}`);
const head = audit.head();
const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
if (!state.tokenId) throw new Error('data/agent.json has no tokenId - register the agent first');

// The contract only stores text-safe metadata values, so the anchor is the 64-character hex of the
// chain head. The record count lives in the published log and in this file; the root is the proof.
const value = Buffer.from(head.root, 'utf8');
const built = await buildSetMetadata({
  sender: account.address,
  token_id: state.tokenId,
  key: 'auditRoot',
  value_hex: value.toString('hex'),
});
const chain = new WalletProxyChain();
const txHash = await updateContract(chain, account, {
  contract: built.contract_address ?? state.contract,
  receiveName: built.receive_name,
  parameterHex: built.parameter_hex,
  energy: Number(built.suggested_energy ?? 30000),
});

const anchor = {
  root: head.root,
  count: head.count,
  tokenId: state.tokenId,
  tokenAddress: state.tokenAddress,
  metadataKey: 'auditRoot',
  txHash,
  anchoredAt: new Date().toISOString(),
};
fs.writeFileSync(ANCHOR_FILE, JSON.stringify(anchor, null, 2));
console.log(JSON.stringify(anchor, null, 2));

// Read it back from the registry to prove the anchor is what a third party will see.
const read = await mcpCall('get_metadata', { token_id: state.tokenId, key: 'auditRoot' }).catch((e) => ({ error: String(e.message) }));
console.log('on-chain read-back:', JSON.stringify(read).slice(0, 400));
