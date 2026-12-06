#!/usr/bin/env node
// End-to-end demo: a buyer agent hires the TrustGate diligence agent on Concordium testnet.
//
//   node scripts/demo.mjs [--address <account to inspect>] [--no-server]
//
// 1. starts the seller service on :4020
// 2. the buyer reads the seller's Agent Card and verifies its badge against the CIS-8004 registry
// 3. the buyer requests the report, gets an x402 invoice and pays it in CCD with the invoice memo
// 4. the seller verifies the on-chain payment, checks the buyer's own badge, returns the report
//    and appends the whole exchange to its hash-chained audit log
import { spawn } from 'node:child_process';
import { WalletProxyChain, loadAccount, MICRO_CCD } from '../src/chain.js';
import { buyReport } from '../src/buyer.js';

const argv = Object.fromEntries(
  process.argv.slice(2).join(' ').split(/--/).filter(Boolean).map((c) => {
    const [k, ...rest] = c.trim().split(/\s+/);
    return [k, rest.join(' ') || true];
  }),
);

const chain = new WalletProxyChain();
const seller = loadAccount(process.env.SELLER_ACCOUNT_FILE ?? 'keys/seller/account.export.json');
const buyer = loadAccount(process.env.BUYER_ACCOUNT_FILE ?? 'keys/buyer/account.export.json');
const subject = argv.address ?? buyer.address;
const port = Number(process.env.PORT ?? 4020);
const baseUrl = `http://127.0.0.1:${port}`;

let child = null;
async function waitForHealth(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${baseUrl}/health`);
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('seller did not come up');
}

if (!argv['no-server']) {
  child = spawn(process.execPath, ['src/server.js'], { stdio: ['ignore', 'inherit', 'inherit'], env: process.env });
  await waitForHealth();
}

try {
  console.log(`seller ${seller.address}`);
  console.log(`buyer  ${buyer.address} (balance ${await chain.balance(buyer.address)} microCCD)`);
  console.log(`subject ${subject}\n`);

  const result = await buyReport({
    baseUrl,
    chain,
    account: buyer,
    address: subject,
    maxAmountMicroCcd: 2n * MICRO_CCD,
    log: (line) => console.log(`  ${line}`),
  });

  console.log('\n--- receipt ---');
  console.log(JSON.stringify(result.receipt, null, 2));
  console.log('\n--- report.trust ---');
  console.log(JSON.stringify(result.report.trust, null, 2));
  console.log('\n--- audit head ---');
  console.log(JSON.stringify(result.audit, null, 2));
} finally {
  if (child) child.kill('SIGTERM');
}
