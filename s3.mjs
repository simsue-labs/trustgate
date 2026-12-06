import { WalletProxyChain, loadAccount, updateContract } from './src/chain.js';
import { buildSetMetadata } from './src/registry.js';
const account = loadAccount('keys/seller/account.export.json');
const chain = new WalletProxyChain();
const root = 'e03bf3abc517a5e4e8be601beab03d69aff676998b1bd3ee4d0450dcdc813f69';
const cases = [
  ['auditRoot', Buffer.from(root, 'utf8').toString('hex'), 'utf8 text of root'],
  ['trustgate2', Buffer.from(root, 'hex').toString('hex'), 'raw 32 bytes'],
];
for (const [key, value_hex, label] of cases) {
  try {
    const built = await buildSetMetadata({ sender: account.address, token_id: 1822, key, value_hex });
    const tx = await updateContract(chain, account, { contract: built.contract_address, receiveName: built.receive_name, parameterHex: built.parameter_hex, energy: Number(built.suggested_energy ?? 30000) });
    console.log(label, key, 'OK', tx);
  } catch (e) { console.log(label, key, 'FAIL', e.message.slice(0, 140)); }
}
