#!/usr/bin/env node
// Buyer agent CLI.
//
//   node src/cli.js --url http://localhost:4020 --address <ccd account> [--max 2000000]
//
// It verifies the seller's Verified by Concordium badge, pays the invoice in CCD, presents the
// settlement hash, and prints the report together with the receipt and the audit anchor.
import { WalletProxyChain, loadAccount, MICRO_CCD } from './chain.js';
import { buyReport } from './buyer.js';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split(/--/)
    .filter(Boolean)
    .map((chunk) => {
      const [k, ...rest] = chunk.trim().split(/\s+/);
      return [k, rest.join(' ') || true];
    }),
);

const baseUrl = args.url ?? 'http://localhost:4020';
const address = args.address ?? process.env.REPORT_SUBJECT;
const maxMicroCcd = BigInt(args.max ?? process.env.MAX_MICRO_CCD ?? '2000000');
const account = loadAccount(process.env.BUYER_ACCOUNT_FILE ?? 'keys/buyer/account.export.json');
const chain = new WalletProxyChain();

if (!address) {
  console.error('usage: node src/cli.js --url <seller url> --address <account to be checked> [--max <microCCD>]');
  process.exit(2);
}

const balance = await chain.balance(account.address);
console.log(`buyer ${account.address} balance ${balance} microCCD`);

try {
  const result = await buyReport({
    baseUrl,
    chain,
    account,
    address,
    maxAmountMicroCcd: maxMicroCcd,
    log: (line) => console.log(`  ${line}`),
  });
  console.log('\n--- receipt ---');
  console.log(JSON.stringify(result.receipt, null, 2));
  console.log('\n--- report ---');
  console.log(JSON.stringify(result.report, null, 2));
  console.log('\n--- audit ---');
  console.log(JSON.stringify(result.audit, null, 2));
} catch (e) {
  console.error(`\nABORTED: ${e.message}`);
  process.exit(1);
}
