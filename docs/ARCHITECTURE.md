# Architecture

## The problem

Agent-to-agent commerce is becoming real: agents buy data, call APIs, and subcontract work to other
agents. Two things are missing from that market.

1. **Accountability.** A service cannot tell whether the agent on the other side is run by a real,
   identifiable operator or by a throwaway script. Concordium's identity layer answers this: an
   account is bound to a verified identity, and CIS-8004 exposes that binding as a badge without
   revealing who the person is.
2. **Evidence.** Businesses that deploy agents under the EU AI Act need a record of what the system
   did that they can actually stand behind. A log the operator can silently rewrite is not evidence.

TrustGate is the smallest useful product that needs both: a paid trust report.

## Trust model

```
            ┌──────────────────────────────┐
            │  CIS-8004 Agent Registry     │  on chain
            │  token -> agent_uri + hash   │
            └──────────────┬───────────────┘
                           │ read
   ┌───────────────────────┴────────────────────────┐
   │                                                │
┌──▼──────────────────┐                    ┌────────▼─────────────┐
│ Seller (diligence)  │                    │ Buyer                │
│ owns agent NFT #S   │◄── CCD + memo ─────│ owns agent NFT #B    │
│ serves /api/report  │                    │ verifies #S first    │
└──┬──────────────────┘                    └──────────────────────┘
   │ writes                                      │ verifies #S card,
   ▼                                             │ badge, price, payTo
┌──────────────────────────────┐                 │
│ audit.jsonl (hash chain)     │                 │
│ head -> on-chain `auditRoot` │                 │
└──────────────────────────────┘                 │
```

The seller trusts a payer only after checking the payer's badge, so the trust flow is symmetric. A
buyer with no registration can still pay (the chain does not care), but it receives a `403` and the
refusal is recorded in the audit log.

## Components

### `chain.js` — talking to the chain without gRPC

The Concordium node's gRPC endpoint is the usual integration point. TrustGate deliberately uses the
**public wallet-proxy over HTTPS** instead:

* `GET /v0/accBalance/{account}`, `/v0/accNonce/{account}`, `/v3/accTransactions/{account}` for reads;
* `PUT /v0/submitRawTransaction` with a locally signed, serialized **bare block item** for writes.

Transactions are built with `@concordium/web-sdk`, signed with the account key (Ed25519), and
serialized locally. That keeps the same code path working from a CI runner, a laptop or a sandbox that
cannot open port 20000, and it means the signing key never leaves the process that builds the
transaction.

### `registry.js` — the registry is the source of truth

Card building, registration, badge attachment and metadata writes are produced by Concordium's hosted
Agent Registry MCP service, which returns sign-ready parameter bytes; TrustGate signs and submits them
itself. Reads (`check-badge`, `verify-agent-card`, `agent_by_token_address`, `get_metadata`) go over the
same service's REST/MCP endpoints.

`verifyCounterparty()` collapses five checks into one verdict and keeps the reasons, because a buyer
agent needs to explain a refusal to its operator.

### `invoice.js` — x402 on a native-CCD chain

x402 assumes an EVM-style transfer with a payment header. On Concordium the equivalent is a native
transfer with a memo, so the invoice id travels inside the transaction itself: the settlement *is* the
proof, and the seller never depends on the client's claim.

* invoice id: 24 random hex chars, memo `tg:<id>` (fits the 256-byte memo limit comfortably);
* requirements: `{scheme:'exact', network:'ccd:testnet', asset:'CCD', maxAmountRequired, payTo, resource, memo}`;
* proof header: `x-payment: {"scheme":"exact","network":"ccd:testnet","txHash":"…"}`;
* verification: the transaction must credit `payTo`, carry the invoice memo, cover the amount, and be
  `success`; the invoice is then deleted so a proof cannot be replayed.

### `audit.js` — tamper-evident history

Each record hashes `{seq, ts, actor, action, subject, data, prevHash}`. Chain verification is a single
pass: sequence continuity, previous-hash linkage, and record hash. Editing one record invalidates every
later hash, and removing a record breaks the sequence.

`anchor-audit.mjs` writes `{"root","count","ts"}` into the agent's `auditRoot` metadata. Verification
after the fact is three lines for any third party: recompute the log, take the head, read `auditRoot`
from the registry, compare.

## Failure behaviour

* A payment that does not verify returns `402` with the reason and is recorded as `payment_rejected`.
* A payer without a badge gets `403`; the settlement still stands, which is the honest outcome — the
  chain recorded the money, the service recorded the refusal.
* An expired invoice returns `410`; an unknown invoice returns `400`.
* If the chain cannot be reached, the sale fails closed: nothing is served on an unverified payment.

## What is deliberately out of scope

* Custody: agents hold their own keys; TrustGate never holds a buyer's funds.
* Dispute resolution and refunds.
* Fee sponsorship (see `GO-LIVE.md`).
