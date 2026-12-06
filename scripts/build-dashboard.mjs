#!/usr/bin/env node
// Regenerate dashboard.json from the on-chain state and the local audit log, so the static
// dashboard always shows real values (it fetches this file at runtime - same origin, no CORS).
import fs from 'node:fs';
import { AuditLog } from '../src/audit.js';
import { checkBadge } from '../src/registry.js';

const OUT = process.env.DASHBOARD_FILE ?? 'dashboard.json';
const STATE_FILE = process.env.AGENT_STATE_FILE ?? 'data/agent.json';
const AUDIT_FILE = process.env.AUDIT_FILE ?? 'data/audit.jsonl';
const ANCHOR_FILE = process.env.ANCHOR_FILE ?? 'data/anchor.json';

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

const agent = readJson(STATE_FILE);
const anchor = readJson(ANCHOR_FILE);
const audit = new AuditLog(AUDIT_FILE);
const verification = audit.verify();
const check = agent?.tokenAddress ? await checkBadge(agent.tokenAddress).catch(() => null) : null;

const card = fs.existsSync('.well-known/agent-card.json')
  ? JSON.parse(fs.readFileSync('.well-known/agent-card.json', 'utf8'))
  : null;

const out = {
  generatedAt: new Date().toISOString(),
  agent: agent ? { ...agent, network: 'concordium testnet' } : null,
  card: card ? { name: card.name, description: card.description } : null,
  verification: check
    ? {
        badge_valid: check.badge_valid,
        token_id: check.token_id,
        card_sha256: check.card_sha256,
        checks: check.checks,
        verify_url: check.token_address
          ? `https://agent-registry-mcp.concordium.com/v1/check-badge/${check.token_address}`
          : null,
      }
    : null,
  audit: { count: audit.length, root: audit.head().root, chainValid: verification.ok },
  anchor,
  records: audit.slice(-20),
};

const dir = OUT.includes('/') ? OUT.slice(0, OUT.lastIndexOf('/')) : '';
if (dir) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(`wrote ${OUT}: agent ${agent?.tokenId ?? '?'}, ${audit.length} audit records`);
