import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AuditLog, hashRecord } from '../src/audit.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tg-audit-')), 'audit.jsonl');

test('appends records into a linked hash chain', () => {
  const log = new AuditLog(tmp());
  log.append({ actor: 'seller', action: 'invoice_issued', data: { amount: '1000000' } });
  log.append({ actor: 'buyer', action: 'payment_sent', data: { txHash: 'ab' } });
  log.append({ actor: 'seller', action: 'resource_served', subject: '3o8p', data: { reportHash: 'cd' } });

  assert.equal(log.length, 3);
  assert.equal(log.records[0].prevHash, '0'.repeat(64));
  assert.equal(log.records[1].prevHash, log.records[0].hash);
  assert.equal(log.records[2].prevHash, log.records[1].hash);
  assert.deepEqual(log.verify(), { ok: true, count: 3, root: log.head().root });
});

test('reloading from disk keeps the chain verifiable', () => {
  const file = tmp();
  const first = new AuditLog(file);
  first.append({ actor: 'seller', action: 'invoice_issued' });
  first.append({ actor: 'seller', action: 'resource_served' });

  const second = new AuditLog(file);
  assert.equal(second.length, 2);
  assert.equal(second.verify().ok, true);
  assert.equal(second.head().root, first.head().root);
});

test('detects an edited record', () => {
  const log = new AuditLog(tmp());
  log.append({ actor: 'seller', action: 'invoice_issued', data: { amount: '1000000' } });
  log.append({ actor: 'seller', action: 'resource_served' });

  const forged = structuredClone(log.records);
  forged[0].data.amount = '1';
  const check = log.verify(forged);
  assert.equal(check.ok, false);
  assert.equal(check.brokenAt, 0);
  assert.equal(check.reason, 'record hash mismatch');
});

test('detects a removed record', () => {
  const log = new AuditLog(tmp());
  for (const action of ['a', 'b', 'c']) log.append({ actor: 'seller', action });

  const truncated = structuredClone(log.records);
  truncated.splice(1, 1);
  const check = log.verify(truncated);
  assert.equal(check.ok, false);
  assert.equal(check.brokenAt, 1);
});

test('hash covers the previous hash, so re-chaining later records is not enough', () => {
  const base = { seq: 1, ts: '2026-12-06T00:00:00.000Z', actor: 'seller', action: 'x', subject: null, data: null };
  const a = hashRecord({ ...base, prevHash: '0'.repeat(64) });
  const b = hashRecord({ ...base, prevHash: '1'.repeat(64) });
  assert.notEqual(a, b);
});
