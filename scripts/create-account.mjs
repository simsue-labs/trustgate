// Testnet only. Creates (or resumes) one Concordium testnet identity (Test IDP 0, no KYC)
// and one account, then requests the faucet drop.
//
//   node scripts/create-account.mjs <out-dir>
//
// Everything goes over HTTPS (wallet-proxy + test IDP), so it also works where the
// Concordium node's gRPC port is unreachable. Secrets are written with mode 0600 and never printed.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import * as web from '@concordium/web-sdk';

const OUT_DIR = process.argv[2] ?? 'keys/agent';
const NET = 'Testnet';
const PROXY = process.env.WALLET_PROXY_URL ?? 'https://wallet-proxy.testnet.concordium.com';
const ISSUANCE = process.env.TEST_IDP_URL ?? 'https://id-service.testnet.concordium.com/api/v1/identity';
const ID_FILE = path.join(OUT_DIR, 'identity.json');
const ACC_FILE = path.join(OUT_DIR, 'account.export.json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const writeSecret = (p, obj) => {
  fs.writeFileSync(p, JSON.stringify(obj, null, 2), { mode: 0o600 });
  fs.chmodSync(p, 0o600);
};

async function getIdentity(provider, global) {
  if (fs.existsSync(ID_FILE)) {
    console.log('reusing existing identity');
    return JSON.parse(fs.readFileSync(ID_FILE, 'utf8'));
  }
  const arsInfos = provider.arsInfos;
  const arThreshold = Math.min(2, Object.keys(arsInfos).length);
  const seedHex = randomBytes(64).toString('hex');
  const identityIndex = 0;
  const request = web.createIdentityRequest({
    ipInfo: provider.ipInfo,
    globalContext: global,
    arsInfos,
    arThreshold,
    seed: seedHex,
    net: NET,
    identityIndex,
  });

  const started = await fetch(
    `${ISSUANCE}?scope=identity&response_type=code&redirect_uri=ConcordiumRedirectToken&state=${encodeURIComponent(
      JSON.stringify({ idObjectRequest: request }),
    )}`,
    { redirect: 'manual' },
  );
  const formUrl = started.headers.get('location');
  if (!formUrl) throw new Error(`issuance did not redirect (${started.status})`);
  const html = await (await fetch(formUrl)).text();
  const hidden = (n) => html.match(new RegExp(String.raw`name="${n}"\s+value="([^"]*)"`))?.[1];
  if (!hidden('id_cred_pub')) throw new Error('could not read hidden fields from the IDP form');

  const body = new URLSearchParams({
    id_cred_pub: hidden('id_cred_pub'),
    endpoint_version: hidden('endpoint_version') ?? 'v1',
    id_cred_pub_signature: hidden('id_cred_pub_signature'),
    fail_delay: '10',
    expiry: `${new Date().getUTCFullYear() + 2}-12`,
    firstName: 'TrustGate',
    lastName: 'AgentOwner',
    sex: '0',
    dob: '19900101',
    countryOfResidence: 'DK',
    nationality: 'DK',
    idDocType: '1',
    idDocNo: '00000',
    idDocIssuer: 'DK',
    idDocIssuedAt: '20200101',
    idDocExpiresAt: '20300101',
    nationalIdNo: 'N-0',
    taxIdNo: 'T-0',
  });
  const submitted = await fetch(new URL('/api/submit', formUrl).href, {
    method: 'POST',
    body,
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', referer: formUrl },
  });
  let loc = submitted.headers.get('location');
  if (!loc) throw new Error(`IDP submit did not redirect (${submitted.status})`);
  let pollUrl = '';
  for (let hop = 0; hop < 8 && !pollUrl; hop++) {
    pollUrl = decodeURIComponent(loc.match(/[#&?]code_uri=([^&]+)/)?.[1] ?? '');
    if (pollUrl) break;
    const next = await fetch(new URL(loc, formUrl).href, { redirect: 'manual' });
    loc = next.headers.get('location') ?? '';
    if (!loc) break;
  }
  if (!pollUrl) throw new Error('IDP flow produced no poll URL');

  let identityObject = null;
  for (let i = 0; i < 60 && !identityObject; i++) {
    const j = await (await fetch(pollUrl)).json().catch(() => null);
    if (j?.status === 'done') identityObject = j.token?.identityObject;
    else if (j?.status === 'error') throw new Error(`IDP returned an error: ${JSON.stringify(j).slice(0, 300)}`);
    else await sleep(1500);
  }
  if (!identityObject) throw new Error('timed out waiting for the identity object');
  const identity = { net: NET, ipIdentity: 0, identityIndex, seedHex, identityObject };
  writeSecret(ID_FILE, identity);
  console.log('identity issued');
  return identity;
}

async function main() {
  if (fs.existsSync(ACC_FILE)) {
    const acc = JSON.parse(fs.readFileSync(ACC_FILE, 'utf8'));
    console.log(`ACCOUNT ADDRESS: ${acc.value.address}`);
    return;
  }
  fs.mkdirSync(OUT_DIR, { recursive: true, mode: 0o700 });

  const [globalRes, ipRes] = await Promise.all([fetch(`${PROXY}/v0/global`), fetch(`${PROXY}/v1/ip_info`)]);
  const global = (await globalRes.json()).value;
  const provider = (await ipRes.json()).find((p) => p.ipInfo.ipIdentity === 0);
  if (!provider) throw new Error('testnet IDP 0 not found');
  console.log(`identity provider: ${provider.ipInfo.ipDescription.name} (ipIdentity 0)`);

  const identity = await getIdentity(provider, global);

  const credNumber = 0;
  const expiry = web.TransactionExpiry.futureMinutes(30);
  const credTx = web.createCredentialPayload(
    {
      ipInfo: provider.ipInfo,
      globalContext: global,
      arsInfos: provider.arsInfos,
      idObject: identity.identityObject.value,
      revealedAttributes: [],
      credNumber,
      seedAsHex: identity.seedHex,
      net: NET,
      identityIndex: identity.identityIndex,
    },
    expiry,
  );
  const wallet = web.ConcordiumHdWallet.fromHex(identity.seedHex, NET);
  const signKey = wallet.getAccountSigningKey(0, identity.identityIndex, credNumber).toString('hex');
  const verifyKey = wallet.getAccountPublicKey(0, identity.identityIndex, credNumber).toString('hex');
  const sig = await web.signCredentialTransaction(credTx, signKey);
  // serializeCredentialDeploymentTransactionForSubmission returns the protobuf rawPayload form
  // ([version][blockItemKind]...); submitRawTransaction wants the bare block item, so drop the version byte.
  const raw = Buffer.from(web.serializeCredentialDeploymentTransactionForSubmission(credTx, [sig])).slice(1);

  const res = await fetch(`${PROXY}/v0/submitRawTransaction`, {
    method: 'PUT',
    body: raw,
    headers: { 'content-type': 'application/octet-stream' },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`credential submission failed (${res.status}): ${text}`);
  const { submissionId } = JSON.parse(text);

  const address = web.getAccountAddress(credTx.unsignedCdi.credId).address;
  writeSecret(ACC_FILE, {
    type: 'concordium-browser-wallet-account',
    v: 0,
    environment: 'testnet',
    value: {
      accountKeys: { keys: { 0: { keys: { 0: { signKey, verifyKey } } } }, threshold: 1 },
      address,
      credentials: { 0: credTx.unsignedCdi.credId },
    },
  });
  console.log(`credential deployment submitted: ${submissionId}`);

  let finalized = false;
  for (let i = 0; i < 60 && !finalized; i++) {
    await sleep(2000);
    const j = await (await fetch(`${PROXY}/v0/submissionStatus/${submissionId}`)).json().catch(() => null);
    if (j?.status === 'finalized') finalized = true;
    else if (j?.status === 'rejected') throw new Error(`credential rejected: ${JSON.stringify(j).slice(0, 400)}`);
  }
  console.log(finalized ? 'credential finalized' : 'credential not finalized yet');

  const drop = await fetch(`${PROXY}/v0/testnetGTUDrop/${address}`, { method: 'PUT' });
  console.log(`faucet: ${drop.status}`);
  console.log(`ACCOUNT ADDRESS: ${address}`);
}

main().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
