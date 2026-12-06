// Concordium chain adapter over the public wallet-proxy (HTTPS only).
//
// Why the wallet-proxy instead of the node's gRPC: signed transactions are submitted with
// `PUT /v0/submitRawTransaction`, which takes the serialized block item and forwards it to a
// node. Reading balances, nonces and transactions is also plain HTTPS. This keeps the whole
// agent runnable from networks where the gRPC port (20000) is not reachable.
import fs from 'node:fs';
import * as web from '@concordium/web-sdk';

export const MICRO_CCD = 1_000_000n;

export class ChainError extends Error {}

/** Build the signer + address from a Concordium wallet export (or our own account.export.json). */
export function loadAccount(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const value = raw.value ?? raw;
  const keys = value.accountKeys?.keys ?? value.accountKeys;
  // SimpleAccountKeys = { [credentialIndex]: { [keyIndex]: signingKey } }.
  // The signer forwards the value straight to ed25519 signing, which wants raw bytes.
  // Accept both { 0: { 0: 'hex' } } and the browser-wallet form { 0: { keys: { 0: { signKey } } } }.
  const simple = {};
  for (const [credIdx, credKeys] of Object.entries(keys)) {
    const byIdx = credKeys.keys ?? credKeys;
    simple[credIdx] = {};
    for (const [keyIdx, pair] of Object.entries(byIdx)) {
      const hex = typeof pair === 'string' ? pair : pair.signKey;
      if (!hex) throw new ChainError(`cannot read signing key ${credIdx}/${keyIdx} from export`);
      simple[credIdx][keyIdx] = Buffer.from(hex, 'hex');
    }
  }
  if (!value.address) throw new ChainError('account export has no address');
  return {
    address: value.address,
    signer: web.buildAccountSigner(simple),
    credentials: value.credentials ?? null,
  };
}

export class WalletProxyChain {
  constructor({ proxyUrl = process.env.WALLET_PROXY_URL ?? 'https://wallet-proxy.testnet.concordium.com' } = {}) {
    this.proxyUrl = proxyUrl.replace(/\/$/, '');
  }

  async _json(path, init) {
    const res = await fetch(`${this.proxyUrl}${path}`, init);
    const text = await res.text();
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text };
    }
    if (!res.ok) throw new ChainError(`${path} -> ${res.status} ${text.slice(0, 300)}`);
    return body;
  }

  /** Confirmed balance in microCCD. */
  async balance(address) {
    const b = await this._json(`/v0/accBalance/${address}`);
    const amount = b?.finalizedBalance?.accountAmount ?? b?.currentBalance?.accountAmount ?? '0';
    return BigInt(amount);
  }

  /** Next account nonce (number of transactions already sent). */
  async nonce(address) {
    const n = await this._json(`/v0/accNonce/${address}`);
    return Number(n.nonce);
  }

  /** Submit a serialized bare block item. Returns the submission id. */
  async submitRaw(bytes) {
    const res = await fetch(`${this.proxyUrl}/v0/submitRawTransaction`, {
      method: 'PUT',
      body: bytes,
      headers: { 'content-type': 'application/octet-stream' },
    });
    const text = await res.text();
    if (!res.ok) throw new ChainError(`submitRawTransaction -> ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text).submissionId;
  }

  async submission(id) {
    return this._json(`/v0/submissionStatus/${id}`);
  }

  /** Wait until the submission is finalized (or rejected / timed out). */
  async waitFinalized(id, { timeoutMs = 180_000, intervalMs = 3000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const s = await this.submission(id).catch(() => null);
      if (s?.status === 'finalized') return s;
      if (s?.status === 'rejected') throw new ChainError(`transaction rejected: ${JSON.stringify(s).slice(0, 400)}`);
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    throw new ChainError(`transaction ${id} not finalized within ${timeoutMs}ms`);
  }

  /** Recent transactions that credited `address`, newest first. */
  async incoming(address, { limit = 25 } = {}) {
    const page = await this._json(`/v3/accTransactions/${address}?limit=${limit}&order=desc&includeRewards=none`);
    const out = [];
    for (const tx of page?.transactions ?? []) {
      const d = tx.details ?? {};
      if (d.transferDestination !== address) continue;
      out.push({
        hash: tx.transactionHash,
        blockTime: tx.blockTime,
        sender: d.transferSource ?? tx.origin?.address ?? null,
        amountMicroCcd: BigInt(d.transferAmount ?? '0'),
        memo: d.memo ?? null, // lowercase hex of the memo bytes
        outcome: d.outcome ?? null,
      });
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// transaction builders
// ---------------------------------------------------------------------------

function header(sender, nonce, { expiryMinutes = 15, energy = 20_000 } = {}) {
  return {
    sender: web.AccountAddress.fromBase58(sender),
    nonce: web.SequenceNumber.create(nonce),
    expiry: web.TransactionExpiry.futureMinutes(expiryMinutes),
    energyAmount: web.Energy.create(energy),
  };
}

/** Serialize + sign a transaction object into a bare block item. */
export async function signToBlockItem(account, tx) {
  const signature = await web.signTransaction(tx, account.signer);
  return Buffer.from(web.serializeAccountTransaction(tx, signature));
}

export async function buildTransferWithMemo(account, { to, microCcd, memo, nonce, expiryMinutes = 15 }) {
  return {
    header: header(account.address, nonce, { expiryMinutes }),
    type: web.AccountTransactionType.TransferWithMemo,
    payload: {
      amount: web.CcdAmount.fromMicroCcd(microCcd),
      toAddress: web.AccountAddress.fromBase58(to),
      memo: new web.DataBlob(new TextEncoder().encode(memo).buffer),
    },
  };
}

export async function buildContractUpdate(account, { contract, receiveName, parameterHex, nonce, amountMicroCcd = 0n, energy = 20_000 }) {
  return {
    header: header(account.address, nonce, { energy }),
    type: web.AccountTransactionType.Update,
    payload: {
      address: web.ContractAddress.create(contract.index, contract.subindex),
      receiveName: web.ReceiveName.fromStringUnchecked(receiveName),
      amount: web.CcdAmount.fromMicroCcd(amountMicroCcd),
      message: web.Parameter.fromHexString(parameterHex),
      maxContractExecutionEnergy: web.Energy.create(energy),
    },
  };
}

/** Send a CCD transfer with a memo, wait for finality, return the transaction hash. */
export async function transferWithMemo(chain, account, { to, microCcd, memo, expiryMinutes = 15 }) {
  const nonce = await chain.nonce(account.address);
  const tx = await buildTransferWithMemo(account, { to, microCcd, memo, nonce, expiryMinutes });
  const bytes = await signToBlockItem(account, tx);
  const id = await chain.submitRaw(bytes);
  await chain.waitFinalized(id);
  return id;
}

/** Send a contract update (e.g. register an agent, anchor an audit root), wait for finality. */
export async function updateContract(chain, account, { contract, receiveName, parameterHex, energy = 20_000 }) {
  const nonce = await chain.nonce(account.address);
  const tx = await buildContractUpdate(account, { contract, receiveName, parameterHex, nonce, energy });
  const bytes = await signToBlockItem(account, tx);
  const id = await chain.submitRaw(bytes);
  const status = await chain.waitFinalized(id);
  // A contract call can finalize and still have been rejected by the contract logic.
  if (status.outcome && status.outcome !== 'success') {
    throw new ChainError(`contract call ${receiveName} rejected: ${status.rejectReason ?? status.outcome}`);
  }
  return id;
}
