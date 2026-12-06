// Buyer-side agent logic: verify the seller before paying, pay on chain, then fetch the resource.
//
// The order matters. The buyer never sends money to an address it has not tied to a badge-verified
// registration, and it never calls a service whose published Agent Card does not match the hash
// anchored in the registry.
import { transferWithMemo } from './chain.js';
import { verifyCounterparty, normalizeSubject } from './registry.js';

export class BuyerError extends Error {}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body, headers: res.headers };
}

/** Read the seller's Agent Card and check it against the registry. */
export async function verifySeller(baseUrl) {
  const cardRes = await fetch(new URL('/.well-known/agent-card.json', baseUrl));
  if (!cardRes.ok) throw new BuyerError(`seller card unavailable (${cardRes.status})`);
  const card = await cardRes.json();
  const badge = (card.capabilities?.extensions ?? []).find((e) => String(e.uri ?? '').includes('concordium-badge'));
  const owner = badge?.params?.owner?.account ?? card.provider?.account ?? null;
  const tokenAddress = badge?.params?.tokenAddress ?? null;
  const subject = normalizeSubject(tokenAddress ?? owner);
  if (!subject) throw new BuyerError('seller card carries no Concordium badge block');
  const verdict = await verifyCounterparty(subject);
  if (!verdict.trusted) {
    throw new BuyerError(`refusing to deal with an unverified seller: ${verdict.reasons.join('; ')}`);
  }
  return { card, verdict, owner: verdict.owner ?? owner, tokenAddress };
}

/**
 * Full purchase: verify -> request -> 402 -> pay -> present proof -> receive report.
 * `maxAmountMicroCcd` is the ceiling this agent is allowed to spend on one report.
 */
export async function buyReport({ baseUrl, chain, account, address, maxAmountMicroCcd = 2_000_000n, log = () => {} }) {
  const seller = await verifySeller(baseUrl);
  log(`seller verified: token ${seller.verdict.tokenId} owner ${seller.owner} (${seller.verdict.agentUri})`);

  const url = new URL('/api/report', baseUrl);
  url.searchParams.set('address', address);

  const first = await getJson(url.href);
  if (first.status !== 402) throw new BuyerError(`expected 402, got ${first.status}: ${JSON.stringify(first.body).slice(0, 200)}`);
  const accept = first.body.accepts?.[0];
  const invoiceId = first.body.invoice?.id;
  if (!accept || !invoiceId) throw new BuyerError('402 response is missing payment requirements');

  const price = BigInt(accept.maxAmountRequired);
  if (price > BigInt(maxAmountMicroCcd)) throw new BuyerError(`price ${price} exceeds the spend limit ${maxAmountMicroCcd}`);
  if (normalizeSubject(accept.payTo) !== normalizeSubject(seller.owner)) {
    throw new BuyerError(`payment address ${accept.payTo} is not the verified owner ${seller.owner}`);
  }
  log(`invoice ${invoiceId}: ${price} microCCD (${Number(price) / 1e6} CCD) to ${accept.payTo}`);

  const txHash = await transferWithMemo(chain, account, { to: accept.payTo, microCcd: price, memo: accept.memo });
  log(`paid on chain: ${txHash}`);

  const proof = JSON.stringify({ scheme: 'exact', network: accept.network, txHash });
  const second = await getJson(url.href, { 'x-payment': proof, 'x-invoice-id': invoiceId });
  if (second.status !== 200) {
    throw new BuyerError(`purchase failed (${second.status}): ${JSON.stringify(second.body).slice(0, 400)}`);
  }
  log(`report received (settlement ${txHash})`);
  return { ...second.body, seller: { tokenId: seller.verdict.tokenId, owner: seller.owner }, txHash };
}
