// x402-style payment gate on Concordium.
//
// The shape follows the x402 "exact" scheme: the seller answers 402 with payment requirements,
// the buyer pays the required amount to `payTo` carrying the invoice memo, and presents the
// transaction hash. Settlement is native CCD, so the proof of payment is a finalized chain
// transaction that anyone - not just the seller - can re-check.
import { randomBytes } from 'node:crypto';

export const ASSET = 'CCD';
export const DECIMALS = 6;

export function createInvoice({ payTo, amountMicroCcd, resource, description = '', ttlSeconds = 300, spendRequestId = null }) {
  const id = randomBytes(12).toString('hex');
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const memo = `tg:${id}`;
  return {
    id,
    payTo,
    amountMicroCcd: BigInt(amountMicroCcd).toString(),
    resource,
    description,
    memo,
    memoHex: Buffer.from(memo, 'utf8').toString('hex'),
    createdAt: new Date().toISOString(),
    expiresAt,
    spendRequestId,
  };
}

export function paymentRequirements(invoice, { network = 'ccd:testnet' } = {}) {
  return {
    x402Version: 1,
    accepts: [
      {
        scheme: 'exact',
        network,
        asset: ASSET,
        decimals: DECIMALS,
        maxAmountRequired: invoice.amountMicroCcd,
        resource: invoice.resource,
        description: invoice.description,
        payTo: invoice.payTo,
        memo: invoice.memo,
        maxTimeoutSeconds: 300,
        extra: { invoiceId: invoice.id, memoHex: invoice.memoHex },
      },
    ],
  };
}

export function decodePaymentHeader(header) {
  if (!header) return null;
  try {
    const parsed = typeof header === 'string' ? JSON.parse(header) : header;
    if (!parsed?.txHash) return null;
    return { txHash: String(parsed.txHash), scheme: parsed.scheme ?? 'exact', network: parsed.network ?? null };
  } catch {
    return null;
  }
}

/**
 * Check that `txHash` is a finalized transfer to the invoice's payTo that carries the invoice memo
 * and covers the required amount. Returns the paying account so the seller can also check *its*
 * badge before serving an unaccountable counterparty.
 */
export async function verifyPayment(chain, invoice, txHash) {
  const rows = await chain.incoming(invoice.payTo, { limit: 100 });
  const tx = rows.find((r) => r.hash.toLowerCase() === String(txHash).toLowerCase());
  if (!tx) return { ok: false, reason: 'transaction not found among transfers to payTo' };
  if (tx.outcome && tx.outcome !== 'success') return { ok: false, reason: `transaction outcome is ${tx.outcome}` };
  if ((tx.memo ?? '').toLowerCase() !== invoice.memoHex.toLowerCase()) {
    return { ok: false, reason: 'memo does not match the invoice' };
  }
  if (tx.amountMicroCcd < BigInt(invoice.amountMicroCcd)) {
    return { ok: false, reason: `underpaid: ${tx.amountMicroCcd} < ${invoice.amountMicroCcd}` };
  }
  return { ok: true, paidBy: tx.sender, amountMicroCcd: tx.amountMicroCcd.toString(), blockTime: tx.blockTime };
}

export function isExpired(invoice, now = Date.now()) {
  return Date.parse(invoice.expiresAt) < now;
}
