// TrustGate Diligence Agent - the seller side.
//
// Serves a paid counterparty due-diligence report. Payment is gated with an x402-style 402
// response settled in CCD on Concordium, the payer must itself carry a valid Verified by
// Concordium badge, and every step is written to a hash-chained audit log whose head is anchored
// on chain in the agent's registry metadata.
import http from 'node:http';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { WalletProxyChain, loadAccount } from './chain.js';
import { verifyCounterparty, NETWORK } from './registry.js';
import { createInvoice, paymentRequirements, decodePaymentHeader, verifyPayment, isExpired } from './invoice.js';
import { AuditLog } from './audit.js';

const cfg = {
  port: Number(process.env.PORT ?? 4020),
  priceMicroCcd: process.env.PRICE_MICRO_CCD ?? '1000000', // 1 CCD
  cardFile: process.env.CARD_FILE ?? 'web/.well-known/agent-card.json',
  auditFile: process.env.AUDIT_FILE ?? 'data/audit.jsonl',
  anchorFile: process.env.ANCHOR_FILE ?? 'data/anchor.json',
  requireBuyerBadge: (process.env.REQUIRE_BUYER_BADGE ?? 'true') === 'true',
  account: process.env.SELLER_ACCOUNT_FILE ?? 'keys/seller/account.export.json',
};

const chain = new WalletProxyChain();
const audit = new AuditLog(cfg.auditFile);
const seller = loadAccount(cfg.account);

/** In-memory invoice book: id -> invoice. Invoices are short-lived and re-derivable from the memo. */
const invoices = new Map();

const json = (res, status, body, extraHeaders = {}) => {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
};

async function buildReport(address) {
  const [balance, nonce, incoming] = await Promise.all([
    chain.balance(address).catch(() => null),
    chain.nonce(address).catch(() => null),
    chain.incoming(address, { limit: 100 }).catch(() => []),
  ]);
  const badge = await verifyCounterparty(address).catch((e) => ({ trusted: false, reasons: [String(e.message)] }));

  const now = Date.now() / 1000;
  const agesSeconds = incoming.map((t) => Math.round(now - Number(t.blockTime))).filter((s) => Number.isFinite(s) && s >= 0);
  const firstSeenSecondsAgo = agesSeconds.length ? Math.max(...agesSeconds) : null;
  const lastActivitySecondsAgo = agesSeconds.length ? Math.min(...agesSeconds) : null;
  const volume = incoming.reduce((acc, t) => acc + t.amountMicroCcd, 0n);

  return {
    address,
    network: NETWORK,
    account: {
      exists: balance !== null,
      balanceMicroCcd: balance?.toString() ?? null,
      nonce,
      firstSeenSecondsAgo,
      lastActivitySecondsAgo,
    },
    payments: {
      receivedTransfers: incoming.length,
      receivedMicroCcd: volume.toString(),
      distinctSenders: new Set(incoming.map((t) => t.sender)).size,
    },
    trust: {
      verified: badge.trusted,
      tokenId: badge.tokenId,
      owner: badge.owner,
      agentUri: badge.agentUri,
      reasons: badge.reasons,
    },
    generatedAt: new Date().toISOString(),
  };
}

async function handleReport(req, res, url) {
  const address = url.searchParams.get('address');
  if (!address) return json(res, 400, { error: 'address query parameter is required' });

  const payment = decodePaymentHeader(req.headers['x-payment']);
  const invoiceId = req.headers['x-invoice-id'];
  if (!payment) {
    const invoice = createInvoice({
      payTo: seller.address,
      amountMicroCcd: BigInt(cfg.priceMicroCcd),
      resource: `http://${req.headers.host}${url.pathname}?address=${address}`,
      description: `Counterparty due-diligence report for ${address}`,
    });
    invoices.set(invoice.id, invoice);
    const entry = audit.append({
      actor: 'seller',
      action: 'invoice_issued',
      subject: address,
      data: { invoiceId: invoice.id, amountMicroCcd: invoice.amountMicroCcd },
    });
    return json(
      res,
      402,
      {
        error: 'payment required',
        ...paymentRequirements(invoice, { network: `ccd:${NETWORK.toLowerCase()}` }),
        invoice: { id: invoice.id, expiresAt: invoice.expiresAt },
        audit: { seq: entry.seq, hash: entry.hash },
      },
      { 'x-invoice-id': invoice.id, 'www-authenticate': 'x402' },
    );
  }

  const invoice = invoiceId ? invoices.get(invoiceId) : null;
  if (!invoice) return json(res, 400, { error: 'unknown or expired invoice', invoiceId: invoiceId ?? null });
  if (isExpired(invoice)) return json(res, 410, { error: 'invoice expired', invoiceId: invoice.id });

  const paid = await verifyPayment(chain, invoice, payment.txHash);
  if (!paid.ok) {
    audit.append({ actor: 'seller', action: 'payment_rejected', subject: address, data: { invoiceId: invoice.id, txHash: payment.txHash, reason: paid.reason } });
    return json(res, 402, { error: 'payment not verified', reason: paid.reason });
  }

  // Decided once per invoice: mark it consumed so the same proof cannot buy a second report.
  invoices.delete(invoice.id);

  const payerTrust = await verifyCounterparty(paid.paidBy).catch((e) => ({ trusted: false, reasons: [String(e.message)] }));
  audit.append({
    actor: 'seller',
    action: 'payment_verified',
    subject: address,
    data: { invoiceId: invoice.id, txHash: payment.txHash, paidBy: paid.paidBy, amountMicroCcd: paid.amountMicroCcd, payerVerified: payerTrust.trusted },
  });
  if (cfg.requireBuyerBadge && !payerTrust.trusted) {
    return json(res, 403, {
      error: 'payer is not an accountable agent',
      payer: paid.paidBy,
      reasons: payerTrust.reasons,
      note: 'the payment stands; the report is withheld because the buyer has no valid Verified by Concordium badge',
    });
  }

  const report = await buildReport(address);
  const reportHash = createHash('sha256').update(JSON.stringify(report)).digest('hex');
  const served = audit.append({ actor: 'seller', action: 'resource_served', subject: address, data: { invoiceId: invoice.id, reportHash } });
  const head = audit.head();

  return json(res, 200, {
    report,
    receipt: {
      invoiceId: invoice.id,
      txHash: payment.txHash,
      paidBy: paid.paidBy,
      amountMicroCcd: paid.amountMicroCcd,
      reportHash,
      servedAt: served.ts,
      settlement: `ccd:${NETWORK.toLowerCase()}`,
    },
    audit: { seq: served.seq, hash: served.hash, count: head.count, root: head.root, verify: `GET /api/audit` },
  });
}

function serveCard(res) {
  if (!fs.existsSync(cfg.cardFile)) return json(res, 404, { error: 'agent card not published yet' });
  const bytes = fs.readFileSync(cfg.cardFile);
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(bytes);
}

function anchorState() {
  try {
    return JSON.parse(fs.readFileSync(cfg.anchorFile, 'utf8'));
  } catch {
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  try {
    if (req.method === 'GET' && (url.pathname === '/.well-known/agent-card.json' || url.pathname === '/agent-card.json')) return serveCard(res);
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, seller: seller.address, network: NETWORK });
    if (req.method === 'GET' && url.pathname === '/api/report') return await handleReport(req, res, url);
    if (req.method === 'GET' && url.pathname === '/api/audit') {
      const from = Number(url.searchParams.get('from') ?? 0);
      const check = audit.verify();
      return json(res, 200, {
        head: audit.head(),
        chainValid: check.ok,
        brokenAt: check.ok ? null : check.brokenAt,
        anchor: anchorState(),
        entries: audit.slice(from).slice(-200),
      });
    }
    json(res, 404, { error: 'not found' });
  } catch (e) {
    json(res, 500, { error: String(e.message ?? e) });
  }
});

if (process.env.NODE_ENV !== 'test') {
  server.listen(cfg.port, () => {
    console.log(`TrustGate diligence agent listening on :${cfg.port} as ${seller.address}`);
    console.log(`audit log: ${cfg.auditFile} (${audit.length} records, root ${audit.head().root.slice(0, 12)}...)`);
  });
}

export { server, buildReport };
