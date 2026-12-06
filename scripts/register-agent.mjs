#!/usr/bin/env node
// Register the agent in the CIS-8004 Agent Registry on Concordium testnet.
//
//   OWNER_ACCOUNT_FILE=keys/seller/account.export.json node scripts/register-agent.mjs
//
// The card bytes served at AGENT_URI are hashed here; that hash is what gets anchored on chain, so
// anyone can later prove the card they fetched is the one the owner committed to.
import fs from 'node:fs';
import { AccountAddress } from '@concordium/web-sdk';
import { WalletProxyChain, loadAccount, updateContract } from '../src/chain.js';
import { buildRegister, mcpCall } from '../src/registry.js';
import { sha256File } from './lib/hash.mjs';

const CARD_FILE = process.env.CARD_FILE ?? '.well-known/agent-card.json';
const AGENT_URI = process.env.AGENT_URI ?? 'https://simsue-labs.github.io/trustgate/.well-known/agent-card.json';
const OUT_FILE = process.env.AGENT_STATE_FILE ?? 'data/agent.json';
const account = loadAccount(process.env.OWNER_ACCOUNT_FILE ?? 'keys/seller/account.export.json');

if (!fs.existsSync(CARD_FILE)) {
  console.error(`missing ${CARD_FILE} - run scripts/publish-card.mjs first`);
  process.exit(2);
}

const cardHash = sha256File(CARD_FILE);
const built = await buildRegister({
  sender: account.address,
  agent_uri: AGENT_URI,
  metadata_hash_hex: cardHash,
  // The contract validates metadata values itself: agentWallet must be the 32 raw address bytes,
  // and the registry already defaults agentWallet to the owner account, so we only send it on request.
  ...(process.env.INCLUDE_AGENT_WALLET === 'true'
    ? {
        initial_metadata: [
          {
            key: 'agentWallet',
            value_hex: Buffer.from(AccountAddress.fromBase58(account.address).toBuffer()).toString('hex'),
          },
        ],
      }
    : {}),
});

console.log(`registering ${AGENT_URI}`);
console.log(`  metadata_hash ${cardHash}`);
console.log(`  contract      ${built.contract_address.index},${built.contract_address.subindex} ${built.receive_name}`);

const chain = new WalletProxyChain();
const txHash = await updateContract(chain, account, {
  contract: built.contract_address,
  receiveName: built.receive_name,
  parameterHex: built.parameter_hex,
  energy: Number(built.suggested_energy ?? 20000),
});
console.log(`  finalized     ${txHash}`);

const owned = await mcpCall('agents_by_owner', { owner_account: account.address });
const list = owned.agents ?? owned.tokens ?? owned;
const newest = Array.isArray(list) ? list[0] : null;
const state = {
  owner: account.address,
  agentUri: AGENT_URI,
  cardHash,
  registerTx: txHash,
  contract: built.contract_address,
  tokenId: newest?.token_id ?? newest?.tokenId ?? null,
  tokenAddress: newest?.token_address ?? newest?.tokenAddress ?? null,
  registeredAt: new Date().toISOString(),
};
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(state, null, 2));
console.log(JSON.stringify(state, null, 2));
