// Append-only audit ledger with a hash chain.
//
// Every agent action (invoice issued, payment verified, resource served) is appended as a record
// whose hash covers the previous record's hash. Rewriting or removing history breaks every later
// hash, and the head is anchored on chain in the agent's CIS-8004 metadata, so an outside party can
// compare the log they were shown with the anchor they can read from the registry.
//
// This is the record-keeping backbone the EU AI Act (Art. 12) asks operators to keep for
// high-risk systems: it is chronological, tamper-evident, and externally verifiable.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const GENESIS = '0'.repeat(64);

export function hashRecord(record) {
  const body = JSON.stringify({
    seq: record.seq,
    ts: record.ts,
    actor: record.actor,
    action: record.action,
    subject: record.subject ?? null,
    data: record.data ?? null,
    prevHash: record.prevHash,
  });
  return createHash('sha256').update(body).digest('hex');
}

export class AuditLog {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.records = fs.existsSync(file)
      ? fs
          .readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
  }

  get length() {
    return this.records.length;
  }

  head() {
    const last = this.records[this.records.length - 1];
    return { count: this.records.length, root: last ? last.hash : GENESIS };
  }

  append({ actor, action, subject = null, data = null }) {
    const prev = this.records[this.records.length - 1];
    const record = {
      seq: this.records.length,
      ts: new Date().toISOString(),
      actor,
      action,
      subject,
      data,
      prevHash: prev ? prev.hash : GENESIS,
    };
    record.hash = hashRecord(record);
    this.records.push(record);
    fs.appendFileSync(this.file, JSON.stringify(record) + '\n');
    return record;
  }

  /** Recompute the chain; reports the first record that does not verify. */
  verify(records = this.records) {
    let prev = GENESIS;
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (r.seq !== i) return { ok: false, brokenAt: i, reason: 'sequence gap' };
      if (r.prevHash !== prev) return { ok: false, brokenAt: i, reason: 'previous hash mismatch' };
      if (hashRecord(r) !== r.hash) return { ok: false, brokenAt: i, reason: 'record hash mismatch' };
      prev = r.hash;
    }
    return { ok: true, count: records.length, root: prev };
  }

  slice(from = 0, to = this.records.length) {
    return this.records.slice(from, to);
  }
}
