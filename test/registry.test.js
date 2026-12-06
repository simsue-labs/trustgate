import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyCounterparty } from '../src/registry.js';

const badgeReport = (overrides = {}) => ({
  token_id: 42,
  token_address: 'JyP9XUPBKKFFfuT9d642p',
  agent_uri: 'https://example.org/.well-known/agent-card.json',
  card_sha256: 'a'.repeat(64),
  on_chain: { owner_account: '3o8pUpz5i9dtAKDfFStqzoe1XhGhqQN7ZJgnXEh35CHn66CahP', status: 'Active', metadata_hash_hex: 'a'.repeat(64) },
  checks: { hash_matches_on_chain: true, badge_present: true, status_active: true },
  badge_valid: true,
  ...overrides,
});

function stubFetch(report) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => report });
  return () => {
    globalThis.fetch = original;
  };
}

test('trusts an active agent whose card hash and badge check out', async () => {
  const restore = stubFetch(badgeReport());
  try {
    const v = await verifyCounterparty('JyP9XUPBKKFFfuT9d642p');
    assert.equal(v.trusted, true);
    assert.equal(v.tokenId, 42);
    assert.equal(v.owner, '3o8pUpz5i9dtAKDfFStqzoe1XhGhqQN7ZJgnXEh35CHn66CahP');
    assert.deepEqual(v.reasons, []);
  } finally {
    restore();
  }
});

test('refuses an agent whose card was changed after registration', async () => {
  const restore = stubFetch(
    badgeReport({ badge_valid: false, checks: { hash_matches_on_chain: false, badge_present: true } }),
  );
  try {
    const v = await verifyCounterparty('JyP9XUPBKKFFfuT9d642p');
    assert.equal(v.trusted, false);
    assert.ok(v.reasons.some((r) => /hash/.test(r)));
  } finally {
    restore();
  }
});

test('refuses a revoked agent', async () => {
  const restore = stubFetch(badgeReport({ on_chain: { owner_account: '3o8p', status: 'Revoked' } }));
  try {
    const v = await verifyCounterparty('JyP9XUPBKKFFfuT9d642p');
    assert.equal(v.trusted, false);
    assert.ok(v.reasons.some((r) => /Revoked/.test(r)));
  } finally {
    restore();
  }
});

test('refuses anything with no on-chain registration', async () => {
  const restore = stubFetch(badgeReport({ badge_valid: false, on_chain: {} }));
  try {
    const v = await verifyCounterparty('unknown');
    assert.equal(v.trusted, false);
    assert.ok(v.reasons.length >= 2);
  } finally {
    restore();
  }
});
