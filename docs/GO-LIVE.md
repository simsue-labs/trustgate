# Path to production

TrustGate is testnet software today. This is what going live would take, in order, with the parts that
are already done marked.

## Phase 1 — harden the trust decisions (weeks 1–2)

- [x] Badge verification with explicit failure reasons.
- [x] Two-sided gating (seller checks the buyer's badge too).
- [ ] Cache badge verdicts with a short TTL and re-verify asynchronously, so a registry hiccup cannot
      turn into a paid request that never gets served.
- [ ] Bind the invoice to the exact resource and account (already in the requirements object) and
      reject proofs whose sender differs from the declared `x-agent-address`.
- [ ] Rate-limit and cap spend per buyer agent, with an operator-set daily ceiling.

## Phase 2 — mainnet and real money (weeks 3–6)

- [ ] Mainnet accounts with a real identity provider through Concordium's onboarding
      (a company identity for the operating entity; the owner account is the accountable party).
- [ ] Register the agent in the **mainnet** CIS-8004 registry (`<10082,0>`) against the same card
      format, and keep the testnet registration as the demo environment.
- [ ] Move pricing from a flat 1 CCD to a per-report price list, quoted in the 402 body.
- [ ] Add CIS-8 external key registration so the operator's Ethereum/Solana address is bound to the
      same agent, and the badge travels to those chains.
- [ ] Add account-level reconciliation: every settled invoice must appear in the day's bank of
      on-chain records, with a signed export for accounting.

## Phase 3 — the parts users should never see (weeks 6–10)

- [ ] **Sponsored fees.** Let a buyer agent pay without holding CCD: the operator (or a sponsor
      service) covers the energy, and the buyer's spend is settled against its off-chain balance. This
      is the difference between "works for crypto teams" and "works for any company running agents".
- [ ] Hosted seller endpoint with a stable domain, TLS, and an uptime SLO; the card moves from GitHub
      Pages to the service itself so `agent_uri` and the deployment are the same thing.
- [ ] Audit anchoring on a schedule (every N settlements, and at least daily), with the anchor history
      published so a customer can verify any past receipt.
- [ ] Signed receipts: sign the receipt hash with the agent's account key so a buyer can prove its own
      purchase to a third party without trusting TrustGate's database.

## Phase 4 — distribution (weeks 10+)

- [ ] A public directory of badge-verified agents with live report pricing (the registry gives
      discovery; TrustGate adds the paid diligence layer).
- [ ] MCP package published, so an agent framework can add "check before you pay" in one line.
- [ ] Integration with Concordium's grants programme: usage-based milestones, with the audit log as
      the evidence of usage.

## What "live" means here

A live TrustGate is not a dashboard. It is: a buyer agent, running unattended, that refuses to pay an
unverified counterparty, pays through the 402 flow, and leaves a record its operator could hand to an
auditor. The testnet build already does exactly that; the phases above are about money, uptime and
reach, not about the shape of the product.
