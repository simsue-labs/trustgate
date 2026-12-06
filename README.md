# TrustGate — accountable agent payments on Concordium

**An AI agent should not pay an address. It should pay an agent that a verified human stands behind — and it should be able to prove afterwards what it did and why.**

TrustGate is a pay-per-call trust service for agent-to-agent commerce, built on Concordium testnet. A *diligence agent* sells due-diligence reports about Concordium accounts; a *buyer agent* will only buy from a counterparty whose **Verified by Concordium** badge checks out, pays through an **x402-style invoice settled in CCD**, and both sides leave a **hash-chained audit trail whose head is anchored in the agent's on-chain registry metadata**.

Everything here runs end to end on Concordium testnet with real on-chain transactions.

---

## What it demonstrates

| Concordium component | How TrustGate uses it |
| --- | --- |
| **Identity layer (Concordium ID)** | The agent owner holds a real testnet identity (issued by the Test IDP, no KYC on testnet). The account that owns the agent NFT is the accountable party. |
| **Agent Registry (CIS-8004 / ERC-8004)** | The agent is registered as a CIS-2 NFT with an A2A/ERC-8004 Agent Card whose SHA-256 is anchored on chain. The card carries the **Verified by Concordium** badge block (token address, owner account, contract coordinates, verify URL). |
| **Agent payments** | Prices are quoted through an x402 `402 Payment Required` response (scheme `exact`), settled with a native CCD transfer that carries the invoice id as its memo. The seller verifies the settlement against the finalized chain itself — no trust in the client's word. |
| **Accountability / EU AI Act record keeping** | Every action is appended to a hash-chained log; the chain head is written on chain as CIS-8004 metadata (`auditRoot`). A third party can recompute the chain and compare it with the anchor. |

**The trust decisions are two-sided.** The buyer refuses to pay an unverified seller, *and* the seller refuses to serve a payer that has no valid badge — so a compromised or throwaway agent cannot buy its way into the market.

---

## The 60-second version

```
buyer agent                       TrustGate diligence agent              Concordium testnet
     |                                        |                                  |
     |-- GET /.well-known/agent-card.json --->|                                  |
     |-- verify badge (registry) ---------------------------------------------->| CIS-8004 lookup
     |-- GET /api/report?address=… ---------->|                                  |
     |<-- 402 + x402 requirements ------------|  audit: invoice_issued           |
     |-- CCD transfer (memo = invoice id) ------------------------------------->| transfer finalized
     |-- GET /api/report + x-payment --------->|                                  |
     |                                        |-- verify settlement ------------>| accTransactions
     |                                        |-- verify payer badge ---------->| CIS-8004 lookup
     |<-- 200 report + receipt + audit head --|  audit: payment_verified, resource_served
     |                                                                           |
     |                                  (periodically) anchor auditRoot ------->| CIS-8004 setMetadata
```

## Repository layout

```
src/
  chain.js        Concordium adapter: batch of transfers/contract updates signed locally and
                  submitted over the wallet-proxy's raw-transaction endpoint (HTTPS only)
  registry.js     Agent Registry: card building, registration, badge verification (MCP + REST)
  invoice.js      x402-shaped invoices and on-chain payment verification
  audit.js        hash-chained audit log
  server.js       the diligence agent (seller): 402 gate, badge checks, audit
  buyer.js        buyer agent: verify-then-pay logic
  cli.js          buyer CLI
  mcp-server.js   TrustGate exposed as MCP tools (stdio)
scripts/
  create-account.mjs   create a KYC-free testnet identity + account + faucet drop, over HTTPS
  publish-card.mjs     build the Agent Card and write the exact bytes that get anchored
  register-agent.mjs   CIS-8004 register (mints the agent NFT)
  upgrade-badge.mjs    add the Verified by Concordium badge block and re-anchor the card hash
  anchor-audit.mjs     write the audit head into registry metadata
  demo.mjs             end-to-end purchase
test/                  node:test suites (hash chain, payment verification, badge decisions)
docs/                  architecture and go-live plan
index.html             static dashboard published on GitHub Pages
.well-known/           Agent Card served at AGENT_URI
```

## Run it

Requires Node 20+ (no build step, one dependency: `@concordium/web-sdk`).

```bash
npm install

# 1. two agents, two testnet accounts (identity + account + faucet, all over HTTPS)
node scripts/create-account.mjs keys/seller
node scripts/create-account.mjs keys/buyer

# 2. build the Agent Card exactly as it will be served, then host it at AGENT_URI
AGENT_URI=https://<you>.github.io/trustgate/.well-known/agent-card.json node scripts/publish-card.mjs

# 3. register on chain (mints the agent NFT, anchors the card hash)
OWNER_ACCOUNT_FILE=keys/seller/account.export.json node scripts/register-agent.mjs

# 4. add the Verified by Concordium badge and re-anchor the updated card
OWNER_ACCOUNT_FILE=keys/seller/account.export.json node scripts/upgrade-badge.mjs

# 5. exercise the whole flow: verify seller -> 402 -> pay -> serve -> audit
node scripts/demo.mjs

# 6. anchor the audit head on chain
OWNER_ACCOUNT_FILE=keys/seller/account.export.json node scripts/anchor-audit.mjs
```

`npm test` runs the offline suite (no network, no keys).

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `CONCORDIUM_NETWORK` | `testnet` | `testnet` / `mainnet` for registry calls |
| `WALLET_PROXY_URL` | `https://wallet-proxy.testnet.concordium.com` | HTTPS chain access |
| `AGENT_URI` | GitHub Pages URL | where the Agent Card is served |
| `CARD_FILE` | `.well-known/agent-card.json` | bytes that are hashed and anchored |
| `PRICE_MICRO_CCD` | `1000000` | price of one report (1 CCD) |
| `REQUIRE_BUYER_BADGE` | `true` | refuse to serve a payer without a valid badge |

Keys live in `keys/` and `.gitignore` keeps them out of the repository. Nothing in this repo needs a
private key to read or judge — the on-chain evidence is public.

## On-chain evidence

<!-- EVIDENCE -->

## How trust is decided

A counterparty is *trusted* only when all of these hold, checked live against the registry:

1. the address resolves to a CIS-8004 agent NFT that exists;
2. the agent status is `Active` (not `Revoked`);
3. the Agent Card fetched from `agent_uri` hashes to the `metadata_hash` anchored on chain;
4. the card carries a badge block that resolves back to this token, this owner and these contracts;
5. the badge's `verify` procedure passes (`badge_valid: true`).

Failures are reported with the reason, so an operator can see *why* a counterparty was refused rather
than just that it was.

## Payment model, and why it is shaped this way

The `402` response is x402's `exact` scheme adapted to a native-CCD chain: `maxAmountRequired`,
`payTo`, `resource`, `memo`, `network` (`ccd:testnet`), plus an invoice id echoed in the memo. The
buyer pays, then presents only a transaction hash — the seller re-reads the chain, matches the memo,
checks the amount and the outcome, and consumes the invoice so the same proof cannot be replayed.

Fees are paid by the paying agent today (about 0.0006 CCD per transfer). Concordium's sponsored
transactions are the natural next step for end users who should never hold CCD; that is scoped in
[`docs/GO-LIVE.md`](docs/GO-LIVE.md).

## Status and limitations

* Testnet only. Test CCD comes from the faucet; no real money is involved.
* The reference deployment of the service runs locally for the demo (`http://localhost:4020`); the
  Agent Card and registry entry are public on GitHub Pages and Concordium testnet.
* The audit anchor is written on demand (`scripts/anchor-audit.mjs`). A production deployment would
  anchor on a schedule and on every settlement batch.
* The report is derived from public chain data plus the registry verdict; it is not investment advice.

## License

MIT
