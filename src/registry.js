// Agent Registry access: Agent Cards, on-chain registration, and badge verification.
// Uses Concordium's hosted Agent Registry MCP service (JSON-RPC) for building sign-ready
// payloads, and its REST endpoints for verification.
const MCP_URL = process.env.REGISTRY_MCP_URL ?? 'https://agent-registry-mcp.concordium.com/mcp';
const REST_URL = process.env.REGISTRY_REST_URL ?? 'https://agent-registry-mcp.concordium.com';
const NETWORK = process.env.CONCORDIUM_NETWORK ?? 'testnet';

let rpcId = 1;

async function rpc(method, params) {
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`registry MCP ${method} -> ${res.status} ${text.slice(0, 200)}`);
  const payload = text.includes('data:') ? JSON.parse(text.split('\n').find((l) => l.startsWith('data:')).slice(5)) : JSON.parse(text);
  if (payload.error) throw new Error(`registry MCP ${method}: ${payload.error.message}`);
  return payload.result;
}

/** Call one Agent Registry MCP tool and return its structured result. */
export async function mcpCall(name, args) {
  const r = await rpc('tools/call', { name, arguments: { network: NETWORK, ...args } });
  const text = r?.content?.[0]?.text;
  if (text === undefined) return r;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function contractInfo() {
  return mcpCall('contract_info', {});
}

/** Accept a base58 address, a CAIP-10 account (`ccd:<net>:<addr>`) or a CIS-2 token address (`ccd:<net>/cis-2:<addr>`). */
export function normalizeSubject(id) {
  if (!id) return id;
  const token = String(id).match(/cis-2:(.+)$/);
  if (token) return token[1];
  const parts = String(id).split(':');
  return parts[parts.length - 1];
}

function canonical(agent, envelope) {
  return {
    trusted: false,
    badgeValid: agent?.badge_valid === true,
    tokenId: agent?.token_id ?? null,
    tokenAddress: agent?.token_address ?? null,
    agentUri: agent?.agent_uri ?? null,
    cardSha256: agent?.card_sha256 ?? null,
    owner: agent?.on_chain?.owner_account ?? null,
    status: agent?.on_chain?.status ?? null,
    checks: agent?.checks ?? {},
    issues: agent?.issues ?? [],
    network: envelope?.network ?? NETWORK,
  };
}

/**
 * Badge + card verification. The registry answers by token address with one report, and by owner
 * account with one report per agent that account owns; both are normalised here.
 */
export async function checkBadge(id) {
  const res = await fetch(
    `${REST_URL}/v1/check-badge/${encodeURIComponent(normalizeSubject(id))}?network=${NETWORK}`,
  );
  if (!res.ok) throw new Error(`check-badge -> ${res.status}`);
  const body = await res.json();
  const agent = Array.isArray(body.agents) ? body.agents.find((a) => a.badge_valid) ?? body.agents[0] ?? null : body;
  return canonical(agent, body);
}

export async function verifyAgentCard(tokenAddress) {
  const res = await fetch(`${REST_URL}/v1/verify-agent-card/${encodeURIComponent(normalizeSubject(tokenAddress))}?network=${NETWORK}`);
  if (!res.ok) throw new Error(`verify-agent-card -> ${res.status}`);
  return res.json();
}

/**
 * Decide whether an agent is safe to deal with.
 * Trust is only granted when the card is served byte-identically to what is anchored on chain,
 * the agent is Active, and the badge block resolves to a live CIS-8004 registration.
 */
export async function verifyCounterparty(agentOrOwner) {
  const report = await checkBadge(agentOrOwner);
  const reasons = [];
  if (!report.owner) reasons.push('no on-chain registration');
  if (report.status && report.status !== 'Active') reasons.push(`agent status is ${report.status}`);
  if (!report.status) reasons.push('agent status is unknown');
  if (report.owner && !report.checks?.hash_matches_on_chain) reasons.push('agent card hash does not match the on-chain anchor');
  if (report.owner && !report.checks?.badge_present) reasons.push('card carries no Verified by Concordium badge block');
  if (report.owner && !report.badgeValid) reasons.push('badge block is not valid for this registration');
  return {
    ...report,
    trusted: report.badgeValid === true && reasons.length === 0,
    reasons,
  };
}

/** Build the A2A/ERC-8004 Agent Card for an agent we operate. */
export async function buildAgentCard(input) {
  return mcpCall('build_agent_card', input);
}

/** Add or refresh the Concordium badge block on an existing card. */
export async function buildAgentBadge(input) {
  return mcpCall('build_agent_badge', input);
}

export async function buildRegister(input) {
  return mcpCall('build_register', input);
}

export async function buildSetMetadata(input) {
  return mcpCall('build_set_metadata', input);
}

export async function buildSetAgentUri(input) {
  return mcpCall('build_set_agent_uri', input);
}

export async function agentByTokenAddress(tokenAddress) {
  return mcpCall('agent_by_token_address', { token_address: tokenAddress });
}

export { NETWORK };
