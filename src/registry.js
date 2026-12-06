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

/** Badge + card verification for one agent (by token address) or an owner account. */
export async function checkBadge(id) {
  const res = await fetch(`${REST_URL}/v1/check-badge/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`check-badge -> ${res.status}`);
  return res.json();
}

export async function verifyAgentCard(tokenAddress) {
  const res = await fetch(`${REST_URL}/v1/verify-agent-card/${encodeURIComponent(tokenAddress)}`);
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
  if (!report.on_chain?.owner_account) reasons.push('no on-chain registration');
  if (report.on_chain?.status !== 'Active') reasons.push(`agent status is ${report.on_chain?.status ?? 'unknown'}`);
  if (!report.checks?.hash_matches_on_chain) reasons.push('agent card hash does not match the on-chain anchor');
  if (!report.checks?.badge_present) reasons.push('card carries no Verified by Concordium badge block');
  if (!report.badge_valid) reasons.push('badge block is not valid for this registration');
  return {
    trusted: report.badge_valid === true && reasons.length === 0,
    reasons,
    tokenId: report.token_id ?? null,
    tokenAddress: report.token_address ?? null,
    owner: report.on_chain?.owner_account ?? null,
    agentUri: report.agent_uri ?? null,
    cardSha256: report.card_sha256 ?? null,
    checks: report.checks ?? {},
    raw: report,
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
