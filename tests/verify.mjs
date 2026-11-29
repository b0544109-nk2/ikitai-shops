// No dependencies and no network calls. Run: node tests/verify.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const source = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const samples = JSON.parse(fs.readFileSync(new URL('../data/shops.json', import.meta.url), 'utf8'));
const nodes = new Map();
function node() {
  return { value: '', textContent: '', children: [], options: [], disabled: false,
    append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },
    setAttribute() {}, addEventListener() {}, focus() {}, showModal() {} };
}
const context = vm.createContext({
  document: { querySelector: selector => { if (!nodes.has(selector)) nodes.set(selector, node()); return nodes.get(selector); }, createElement: node },
  localStorage: { getItem: () => null }, URL, TextEncoder, TextDecoder, btoa, atob, AbortSignal,
  crypto: webcrypto, confirm: () => true,
  fetch: async () => { throw new Error('Unexpected network request'); }
});
vm.runInContext(source.split('\nbuildFields(); resetDraft();')[0], context);
const run = code => vm.runInContext(code, context);
context.samples = samples;
run('validateList(samples)');
assert.equal(samples.length, 3);
const expectedKeys = 'id name area station genre price hours url source_type source_by status memo image added_at'.split(' ').sort();
for (const sample of samples) assert.deepEqual(Object.keys(sample).sort(), expectedKeys);
assert.equal(run('validDate("2026-11-29")'), true);
assert.equal(run('validDate("2024-02-29T09:00:00+09:00")'), true);
assert.equal(run('validDate("2026-02-29")'), false);
assert.equal(run('validDate("2026-11-29T25:00:00Z")'), false);
assert.equal(run('validDate("2026-11-29T09:00:00")'), false);
run('validateShop({...samples[0], added_at:"2026-11-29"})');
assert.throws(() => run('validateShop({...samples[0], extra:"unexpected"})'), /14項目/);
assert.throws(() => run('validateShop({...samples[0], image:"../private.jpg"})'), /画像/);
assert.throws(() => run('validateList([...samples, samples[0]])'), /重複/);
assert.throws(() => run('validateShop({...samples[0], status:"invalid"})'), /状態/);
assert.throws(() => run('validateShop({...samples[0], url:"javascript:alert(1)"})'), /HTTP/);
assert.equal(run('imageUrl("javascript:alert(1)")'), false);
assert.equal(run('imageUrl("images/shop.jpg")'), true);
assert.equal(run('decodeBase64(encodeBase64("淳一とみお 🍶"))'), '淳一とみお 🍶');
run('shops = samples; render()');
assert.equal(nodes.get('#cards').children.length, 3);
nodes.get('#search').value = '喫茶'; run('render()'); assert.equal(nodes.get('#cards').children.length, 1);
nodes.get('#area').value = '中野'; run('render()'); assert.equal(nodes.get('#cards').children.length, 0);
nodes.get('#search').value = ''; nodes.get('#area').value = ''; nodes.get('#status').value = 'reserved';
run('render()'); assert.equal(nodes.get('#cards').children.length, 1);
nodes.get('#status').value = ''; nodes.get('#genre').value = '居酒屋'; run('render()'); assert.equal(nodes.get('#cards').children.length, 1);
run('showDetail(samples[0])'); assert.ok(nodes.get('#detail-body').children.length);
assert.equal(nodes.get('#detail-body').children[1].id, 'detail-title');
assert.equal(nodes.get('#detail-body').children.at(-1).className, 'detail-memo');
nodes.get('#genre').value = '';
run('shops = [{...samples[0], name:"Cafe ABC"}];');
nodes.get('#search').value = 'ｃａｆｅ'; run('render()');
assert.equal(nodes.get('#cards').children.length, 1);
assert.equal(nodes.get('#cards').children[0].children[0].hidden, true);
nodes.get('#search').value = ''; run('shops = samples');

const config = { repo: 'test-owner/test-repo', githubToken: 'MOCK_TOKEN', branch: '' };
context.config = config;
context.draft = { ...samples[0], id: 'test-new', name: '試験店 🍶' };
let calls = [];
const response = data => ({ ok: true, json: async () => data });
const file = data => ({ type: 'file', encoding: 'base64', sha: 'latest-sha', content: Buffer.from(JSON.stringify(data)).toString('base64') });
context.fetch = async (url, options) => {
  calls.push({ url, options });
  if (options.method === 'PUT') return response({ commit: { sha: 'commit-sha' } });
  return response(url.includes('/contents/') ? file(samples) : { default_branch: 'main' });
};
const saved = await run('appendToGitHub(draft, config)');
assert.equal(saved.latest.length, 4);
const put = JSON.parse(calls[2].options.body);
assert.equal(put.sha, 'latest-sha'); assert.equal(put.branch, 'main');
const uploaded = JSON.parse(Buffer.from(put.content, 'base64').toString('utf8'));
assert.deepEqual(uploaded.slice(0, 3), samples); assert.equal(uploaded[3].name, '試験店 🍶');
assert.match(calls[1].url, /ref=main/);
assert.equal(calls[2].options.headers.Authorization, 'Bearer MOCK_TOKEN');
calls = [];
context.fetch = async (url, options) => { calls.push({ url, options }); return response(url.includes('/contents/') ? file([...samples, context.draft]) : { default_branch: 'main' }); };
assert.equal((await run('appendToGitHub(draft, config)')).alreadySaved, true);
assert.equal(calls.some(call => call.options.method === 'PUT'), false);
context.fetch = async (url, options) => options.method === 'PUT' ? { ok: false, status: 409 } : response(url.includes('/contents/') ? file(samples) : { default_branch: 'main' });
await assert.rejects(run('appendToGitHub(draft, config)'), /競合/);
context.fetch = async (url) => response(url.includes('/contents/') ? { ...file(samples), content: btoa('invalid json') } : { default_branch: 'main' });
await assert.rejects(run('appendToGitHub(draft, config)'), /壊れ/);
context.fetch = async () => ({ ok: false, status: 403 });
await assert.rejects(run('appendToGitHub(draft, config)'), /権限/);

// Missing key must not send a request and must preserve the source for manual entry.
run('resetDraft()'); nodes.get('#source-url').value = 'https://example.com/shop';
context.fetch = async () => { throw new Error('Must not call without API key'); };
await run('extract({preventDefault(){}})');
assert.match(nodes.get('#extract-message').textContent, /未設定/);
assert.equal(nodes.get('#field-url').value, 'https://example.com/shop');
run('settings = {geminiKey:"MOCK_KEY",model:"gemini-2.5-flash"}');
context.fetch = async (url, options) => {
  assert.match(url, /generativelanguage.googleapis.com/);
  const body = JSON.parse(options.body); assert.deepEqual(body.tools, [{ url_context: {} }]);
  assert.equal(options.headers['x-goog-api-key'], 'MOCK_KEY');
  return response({ candidates: [{ urlContextMetadata: { urlMetadata: [{urlRetrievalStatus:'URL_RETRIEVAL_STATUS_SUCCESS'}] }, content: { parts: [{text:JSON.stringify({...samples[0], name:'抽出した店舗'})}] } }] });
};
await run('extract({preventDefault(){}})');
assert.equal(nodes.get('#field-name').value, '抽出した店舗');
assert.equal(nodes.get('#field-url').value, 'https://example.com/shop');
context.fetch = async () => response({ candidates: [{ content: { parts: [{ text: '{}' }] } }] });
await run('extract({preventDefault(){}})');
assert.match(nodes.get('#extract-message').textContent, /手入力/);
assert.equal(nodes.get('#field-name').value, '抽出した店舗');
assert.equal(nodes.get('#save-shop').disabled, false);
console.log('PASS: sample schema; filters/detail; safe URLs; UTF-8; GitHub append, SHA, branch, duplicate, conflict, corrupt JSON, permissions; Gemini mock extraction and fallback.');
