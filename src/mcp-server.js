#!/usr/bin/env node
// TrustGate as an MCP server (stdio), so any MCP-capable agent - Claude, Cursor, an A2A client -
// can check counterparties and buy reports without re-implementing the payment flow.
import readline from 'node:readline';
import { WalletProxyChain, loadAccount } from './chain.js';
import { verifyCounterparty } from './registry.js';
import { buyReport } from './buyer.js';
import { AuditLog } from './audit.js';

const TOOLS = [
  {
    name: 'trustgate_verify_agent',
    description:
      'Verify that a Concordium agent (by CIS-2 token address or owner account) is active, that its published Agent Card hash matches the on-chain anchor, and that its Verified by Concordium badge is valid. Returns trusted=true only when all of that holds.',
    inputSchema: {
      type: 'object',
      properties: { subject: { type: 'string', description: 'Base58 CIS-2 token address or Concordium account address.' } },
      required: ['subject'],
    },
  },
  {
    name: 'trustgate_buy_report',
    description:
      'Buy a paid counterparty report from a TrustGate diligence agent: verifies the seller badge, pays the x402 invoice in CCD on Concordium, and returns the report with its settlement receipt.',
    inputSchema: {
      type: 'object',
      properties: {
        seller_url: { type: 'string' },
        address: { type: 'string', description: 'Account address to inspect.' },
        max_micro_ccd: { type: 'string', description: 'Spend ceiling per report, default 2000000 (2 CCD).' },
      },
      required: ['seller_url', 'address'],
    },
  },
  {
    name: 'trustgate_audit_head',
    description: 'Read the seller audit log head, whether the hash chain verifies, and the anchor it published on chain.',
    inputSchema: { type: 'object', properties: { seller_url: { type: 'string' } }, required: ['seller_url'] },
  },
];

const chain = new WalletProxyChain();

async function callTool(name, args) {
  switch (name) {
    case 'trustgate_verify_agent': {
      const v = await verifyCounterparty(args.subject);
      const { raw, ...rest } = v;
      return rest;
    }
    case 'trustgate_buy_report': {
      const account = loadAccount(process.env.BUYER_ACCOUNT_FILE ?? 'keys/buyer/account.export.json');
      const result = await buyReport({
        baseUrl: args.seller_url,
        chain,
        account,
        address: args.address,
        maxAmountMicroCcd: BigInt(args.max_micro_ccd ?? '2000000'),
      });
      return { receipt: result.receipt, trust: result.report.trust, audit: result.audit };
    }
    case 'trustgate_audit_head': {
      const res = await fetch(new URL('/api/audit', args.seller_url));
      if (!res.ok) throw new Error(`audit endpoint returned ${res.status}`);
      const body = await res.json();
      return { head: body.head, chainValid: body.chainValid, anchor: body.anchor, entries: body.entries?.length ?? 0 };
    }
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

const rl = readline.createInterface({ input: process.stdin });
const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');

rl.on('line', async (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = req;
  try {
    if (method === 'initialize') {
      send({ jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'trustgate', version: '0.1.0' } } });
    } else if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    } else if (method === 'tools/call') {
      const result = await callTool(params.name, params.arguments ?? {});
      send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } });
    } else if (method?.startsWith('notifications/')) {
      // no response for notifications
    } else {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } });
    }
  } catch (e) {
    send({ jsonrpc: '2.0', id, error: { code: -32000, message: String(e.message ?? e) } });
  }
});
