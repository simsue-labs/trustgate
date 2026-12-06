import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvoice, paymentRequirements, decodePaymentHeader, verifyPayment, isExpired, ASSET } from '../src/invoice.js';

const payTo = '3o8pUpz5i9dtAKDfFStqzoe1XhGhqQN7ZJgnXEh35CHn66CahP';
const buyerAddress = '3kJVozUNXtXwRTbKQiUam6NT9YF36firNVAS4dMy1vbgyhbXD9';

const invoice = () => createInvoice({ payTo, amountMicroCcd: 1_000_000n, resource: 'http://x/api/report?address=abc', description: 'report' });

test('invoice carries a memo that fits in a CCD transfer', () => {
  const inv = invoice();
  assert.equal(inv.memo, `tg:${inv.id}`);
  assert.ok(Buffer.byteLength(inv.memo, 'utf8') <= 256);
  assert.equal(Buffer.from(inv.memoHex, 'hex').toString('utf8'), inv.memo);
  assert.equal(isExpired(inv), false);
});

test('payment requirements are x402 shaped and priced from the invoice', () => {
  const inv = invoice();
  const req = paymentRequirements(inv, { network: 'ccd:testnet' });
  assert.equal(req.x402Version, 1);
  const [accept] = req.accepts;
  assert.equal(accept.scheme, 'exact');
  assert.equal(accept.network, 'ccd:testnet');
  assert.equal(accept.asset, ASSET);
  assert.equal(accept.maxAmountRequired, '1000000');
  assert.equal(accept.payTo, payTo);
  assert.equal(accept.memo, inv.memo);
  assert.equal(accept.extra.invoiceId, inv.id);
});

test('payment header parsing tolerates junk but needs a hash', () => {
  assert.equal(decodePaymentHeader(undefined), null);
  assert.equal(decodePaymentHeader('not json'), null);
  assert.equal(decodePaymentHeader('{}'), null);
  assert.deepEqual(decodePaymentHeader(JSON.stringify({ txHash: 'aa', network: 'ccd:testnet' })), {
    txHash: 'aa',
    scheme: 'exact',
    network: 'ccd:testnet',
  });
});

const fakeChain = (rows) => ({ incoming: async () => rows });

test('verifies a matching finalized payment', async () => {
  const inv = invoice();
  const ok = await verifyPayment(
    fakeChain([{ hash: 'aa', sender: buyerAddress, amountMicroCcd: 1_000_000n, memo: inv.memoHex, outcome: 'success' }]),
    inv,
    'aa',
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.paidBy, buyerAddress);
});

test('rejects unknown transaction, wrong memo, underpayment and failed outcome', async () => {
  const inv = invoice();
  assert.equal((await verifyPayment(fakeChain([]), inv, 'aa')).ok, false);

  const wrongMemo = await verifyPayment(
    fakeChain([{ hash: 'aa', sender: buyerAddress, amountMicroCcd: 1_000_000n, memo: 'ff', outcome: 'success' }]),
    inv,
    'aa',
  );
  assert.equal(wrongMemo.ok, false);
  assert.match(wrongMemo.reason, /memo/);

  const underpaid = await verifyPayment(
    fakeChain([{ hash: 'aa', sender: buyerAddress, amountMicroCcd: 999_999n, memo: inv.memoHex, outcome: 'success' }]),
    inv,
    'aa',
  );
  assert.equal(underpaid.ok, false);
  assert.match(underpaid.reason, /underpaid/);

  const failed = await verifyPayment(
    fakeChain([{ hash: 'aa', sender: buyerAddress, amountMicroCcd: 1_000_000n, memo: inv.memoHex, outcome: 'reject' }]),
    inv,
    'aa',
  );
  assert.equal(failed.ok, false);
  assert.match(failed.reason, /outcome/);
});
