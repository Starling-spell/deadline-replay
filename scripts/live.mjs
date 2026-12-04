import assert from 'node:assert/strict';
import fs from 'node:fs';
import {abi, createAccount, createClient} from 'genlayer-js';
import {studionet} from 'genlayer-js/chains';
import {sha, jsonSafe, rpc, receipt, source, read} from './check.mjs';

const journal = 'PROOFS.json';
const code = 'contracts/DeadlineReplay.py';
const verifyOnly = process.argv.includes('--verify-only');
const resume = process.argv.includes('--resume');
const proof = fs.existsSync(journal)
  ? JSON.parse(fs.readFileSync(journal, 'utf8'))
  : {network: 'StudioNet', source_commit: process.env.SOURCE_COMMIT ?? process.env.GITHUB_SHA ?? null,
    transactions: []};
const save = () => {
  if (!verifyOnly) fs.writeFileSync(journal, JSON.stringify(proof, null, 2) + '\n');
};
assert.match(proof.source_commit ?? '', /^[a-f0-9]{40}$/);
assert.equal(await rpc('eth_chainId', []), '0xf22f');
assert.equal(studionet.id, 61999);

// Persist acknowledged sends before an SDK error or process interruption.
const originalFetch = globalThis.fetch;
const sent = new Map();
let currentEntry;
let deploymentFees;
globalThis.fetch = async (input, options) => {
  const url = String(input);
  const request = JSON.parse(options?.body ?? '{}');
  if (url !== 'https://studio.genlayer.com/api' || request.method !== 'eth_sendRawTransaction') {
    return originalFetch(input, options);
  }
  assert(currentEntry && !currentEntry.hash, 'Inspect the journal before another send');
  const payload = request.params[0];
  assert.match(payload, /^0x[a-f0-9]+$/i);
  if (!sent.has(payload)) {
    currentEntry.raw_send_started = true;
    save();
    sent.set(payload, (async () => {
      const response = await originalFetch(input, options);
      const body = await response.text();
      const data = JSON.parse(body);
      if (data.result) {
        assert.match(data.result, /^0x[a-f0-9]{64}$/i);
        currentEntry.hash = data.result;
        save();
        console.log(currentEntry.step, data.result);
      }
      return {body, status: response.status};
    })());
  }
  const response = await sent.get(payload);
  return new Response(response.body, {status: response.status, headers: {'content-type': 'application/json'}});
};

async function transaction(step, account, functionName, args) {
  let entry = proof.transactions.find(tx => tx.step === step);
  if (!entry) {
    assert(!verifyOnly && account, 'Missing broadcast journal');
    const nonce = await rpc('eth_getTransactionCount', [account.address, 'latest']);
    assert.equal(await rpc('eth_getTransactionCount', [account.address, 'pending']), nonce);
    const fees = deploymentFees;
    assert(fees?.distribution);
    const feeValue = BigInt(fees.feeValue);
    assert(feeValue >= 0n && feeValue <= 1_000_000_000_000_000n, 'Studio quote exceeds demo budget');
    assert(BigInt(await rpc('eth_getBalance', [account.address, 'latest'])) >= feeValue);
    entry = {step, signer: account.address, nonce, functionName, args, fee_wei: String(feeValue),
      raw_send_started: false};
    proof.transactions.push(entry);
    save();
    currentEntry = entry;
    const client = createClient({chain: studionet, account});
    const hash = functionName === 'deploy'
      ? await client.deployContract({code: fs.readFileSync(code), args, fees, leaderOnly: false})
      : await client.writeContract({
        address: proof.address, functionName, args, value: 0n, fees, leaderOnly: false,
      });
    assert.equal(hash, entry.hash);
    currentEntry = undefined;
  }
  assert.deepEqual(entry.args, args);
  assert.equal(entry.functionName, functionName);
  assert(entry.hash, 'Broadcast status unknown. Inspect the recorded nonce before resuming.');
  const {summary, tx, leader} = await receipt(entry.hash);
  entry.receipt = summary;
  save();
  assert.equal(summary.status, 'FINALIZED');
  assert.equal(summary.execution, 'SUCCESS');
  assert.equal(summary.consensus, 'MAJORITY_AGREE');
  assert.equal(summary.leader_only, false);
  assert(summary.initial_validators >= 3 && summary.agree_votes >= 2 && summary.validator_execution_seen);
  assert.equal(tx.from_address.toLowerCase(), entry.signer.toLowerCase());
  assert.equal(BigInt(tx.nonce), BigInt(entry.nonce));
  assert.equal(BigInt(tx.value), 0n);
  const envelope = await rpc('eth_getTransactionReceipt', [entry.hash]);
  assert.equal(envelope.status, '0x1');
  assert.equal(envelope.from.toLowerCase(), entry.signer.toLowerCase());
  console.log(step, entry.receipt.status, entry.receipt.execution);
  if (functionName === 'deploy') return {address: entry.receipt.address};
  const bytes = Buffer.from(leader.result, 'base64');
  assert.equal(bytes[0], 0);
  return {address: entry.receipt.address, result: jsonSafe(abi.calldata.decode(bytes.subarray(1)))};
}

assert(verifyOnly ? proof.verified : proof.transactions.length === 0 || resume,
  'Use a fresh journal, --resume for acknowledged sends, or --verify-only');
if (resume && !verifyOnly) {
  const unsent = proof.transactions.filter(entry => !entry.hash && entry.raw_send_started === false);
  if (unsent.length) {
    proof.unsent_attempts ??= [];
    proof.unsent_attempts.push(...unsent);
    proof.transactions = proof.transactions.filter(entry => !unsent.includes(entry));
    save();
  }
}
assert(proof.transactions.every(entry => entry.hash),
  'An attempted send has no acknowledged hash; inspect its signer and nonce before continuing');

async function fund(transactionCount) {
  const {defaultFees: fees} = await rpc('sim_getFeeConfig', []);
  assert(fees?.distribution, 'Studio fee configuration missing');
  const fee = BigInt(fees.feeValue);
  assert(fee >= 0n && fee <= 1_000_000_000_000_000n, 'Studio quote exceeds demo budget');
  deploymentFees = fees;
  const account = createAccount();
  const amount = 10_000_000_000_000_000;
  const required = fee * BigInt(transactionCount);
  let balance = BigInt(await rpc('eth_getBalance', [account.address, 'latest']));
  for (let attempt = 0; balance < required && attempt < 2; attempt++) {
    try {
      const response = await fetch('https://studio.genlayer.com/api', {
        method: 'POST', headers: {'content-type': 'application/json'},
        body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'sim_fundAccount', params: [account.address, amount]}),
        signal: AbortSignal.timeout(25000),
      });
      const reply = await response.json();
      if (!response.ok || reply.error) {
        console.log('Studio faucet status', response.status, reply.error?.code ?? '');
      }
    } catch {
      console.log('Checking balance after an unconfirmed faucet response');
    }
    balance = BigInt(await rpc('eth_getBalance', [account.address, 'latest']));
  }
  assert(balance >= required, 'Studio faucet balance does not cover the quoted test fees');
  proof.test_faucets ??= [];
  proof.test_faucets.push({address: account.address, verified_balance_wei: String(balance)});
  save();
  return account;
}

const coordinate = 'Starling-spell/deadline-replay/' + proof.source_commit + '/fixtures';
const logs = [[1,10,3,8,'REQUEST'], [2,15,11,13,'COMPLETE']].map(([slot, through, alpha, beta, kind]) => {
  const name = 'log-' + slot;
  const bytes = fs.readFileSync('fixtures/' + name + '.txt');
  const events = [{id:'ALPHA', minute:alpha, kind}, {id:'BETA', minute:beta, kind}];
  return {slot, name, bytes, digest:sha(bytes), trace:{through, events}};
});
const completedSteps = new Set(proof.transactions.map(entry => entry.step));
const pending = ['deploy', ...logs.map(item => item.name)].filter(step => !completedSteps.has(step));
const account = verifyOnly || !pending.length ? null : await fund(pending.length);
proof.address = (await transaction('deploy', account, 'deploy', [
  coordinate, JSON.stringify(logs.map(item => item.digest)), 5,
])).address;
proof.source = await source(proof.address);
save();

const records = {};
for (const item of logs) {
  const {result} = await transaction(item.name, account, 'replay', [item.slot]);
  assert.equal(result, item.trace.through);
  const record = await read(proof.address, 'get_log', [item.slot]);
  assert.deepEqual(record, {
    url:'https://raw.githubusercontent.com/' + coordinate + '/' + item.name + '.txt',
    sha256:item.digest, source:item.bytes.toString('utf8'), trace:item.trace,
  });
  records[item.name] = record;
  if (item.slot === 1 && !completedSteps.has('log-2')) {
    const progress = await read(proof.address, 'progress', []);
    const alpha = await read(proof.address, 'get_request', ['ALPHA']);
    const beta = await read(proof.address, 'get_request', ['BETA']);
    assert.deepEqual(progress, {replayed:1, remaining:1, observed_through:10});
    assert.equal(alpha.status, 'MISSED');
    assert.equal(beta.status, 'OPEN');
    proof.after_first = {progress, alpha, beta};
    save();
  }
}
const progress = await read(proof.address, 'progress', []);
const alpha = await read(proof.address, 'get_request', ['ALPHA']);
const beta = await read(proof.address, 'get_request', ['BETA']);
assert.deepEqual(progress, {replayed:2, remaining:0, observed_through:15});
assert.deepEqual(alpha, {
  status:'LATE', requested_at:3, deadline:8, completed_at:11, request_slot:1, completion_slot:2,
});
assert.deepEqual(beta, {
  status:'TIMELY', requested_at:8, deadline:13, completed_at:13, request_slot:1, completion_slot:2,
});
const finalState = {progress, alpha, beta};
if (verifyOnly) {
  assert.deepEqual(records, proof.records);
  assert.deepEqual(finalState, proof.final_state);
}
Object.assign(proof, {records, final_state:finalState});
proof.verified = true;
save();
console.log('Verified both observer logs and deadline classifications');
