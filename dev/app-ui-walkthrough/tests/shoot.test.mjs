// node --test dev/app-ui-walkthrough/tests/shoot.test.mjs （Node 22+，要装 Chrome / Chromium / Edge，或设 CHROME_BIN）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { expandPlan, makeSheets, runPlan } from '../../../frontend/ui-ux/skills/app-ui-walkthrough/scripts/shoot.mjs';

const PAGE = `<!doctype html><meta charset="utf-8"><title>样例</title>
<style>body{margin:0;font:16px sans-serif}main{padding:80px 40px}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}}
#tall{height:2400px}#wide{width:2000px;height:10px;background:#ccc}.mask{position:fixed;inset:0;background:rgba(0,0,0,.3)}</style>
<main><h1>订单</h1><button id="open">打开</button> <input id="q" value="旧的"> <p id="out"></p><p id="late"></p></main>
<script>
const q = new URLSearchParams(location.search);
if (q.has('tall')) document.querySelector('main').insertAdjacentHTML('beforeend', '<div id="tall"></div>');
if (q.has('wide')) document.querySelector('main').insertAdjacentHTML('beforeend', '<div id="wide"></div>');
if (q.has('mask')) document.body.insertAdjacentHTML('beforeend', '<div class="mask"></div>');
if (q.has('error')) console.error('坏了');
if (q.has('late')) setTimeout(() => { document.querySelector('#late').textContent = '数据来了'; }, 700);
document.querySelector('#open').onclick = (e) => { document.querySelector('#out').textContent = e.isTrusted ? '真的点击' : '假的点击'; };
localStorage.n = Number(localStorage.n ?? 0) + 1;
</script>`;

let server; let baseUrl; let root;
const run = async (shots, extra = {}) => {
  const dir = fs.mkdtempSync(path.join(root, 'out-'));
  const lines = [];
  const r = await runPlan({ baseUrl, shots, ...extra }, dir, (l) => lines.push(l));
  return { ...r, dir, lines };
};
const size = (file) => { const b = fs.readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'walkthrough-test-'));
  server = http.createServer((req, res) => {
    const missing = req.url.startsWith('/missing');
    res.writeHead(missing ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(PAGE);
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('矩阵展开：页面 × 窗口 × 主题，默认截整页', () => {
  const shots = expandPlan({ baseUrl: 'http://x/', matrix: { pages: [{ name: 'home', url: '/' }, { name: 'list', url: 'list', waitFor: '.row' }],
    viewports: [{ name: 'desktop', width: 1280, height: 800 }, { name: 'phone', width: 390, height: 844, mobile: true }], themes: ['light', 'dark'] } });
  assert.equal(shots.length, 8);
  assert.equal(shots[0].name, 'home-desktop-light');
  assert.equal(shots[4].url, 'http://x/list');
  assert.equal(shots[4].waitFor, '.row');
  assert.ok(shots.every((s) => s.full));
});

test('计划写错时当场说清楚', () => {
  assert.throws(() => expandPlan({ shots: [{ name: 'a', url: '/x' }] }), /baseUrl/);
  assert.throws(() => expandPlan({ shots: [{ name: '../a', url: 'http://x' }] }), /名字/);
  assert.throws(() => expandPlan({ shots: [{ name: 'a', url: 'http://x' }, { name: 'a', url: 'http://y' }] }), /重复/);
});

test('真的点击、填字、取值、标注都生效', async () => {
  const r = await run([
    { name: 'plain', url: '/' },
    { name: 'acted', url: '/', steps: [{ click: 'text=打开' }, { fill: { target: '#q', text: '新的' } }, { eval: "return [document.querySelector('#out').textContent, document.querySelector('#q').value]" }],
      marks: [{ target: 'text=订单', label: '标题' }, { target: '#q' }] },
  ]);
  assert.equal(r.failed, 0, r.lines.join('\n'));
  assert.deepEqual(r.results[1].values, [['真的点击', '新的']]);
  assert.notEqual(r.results[0].hash, r.results[1].hash);
});

test('服务没起来算失败，不留下浏览器的错误页', async () => {
  const r = await run([{ name: 'down', url: 'http://127.0.0.1:1/' }]);
  assert.equal(r.failed, 1);
  assert.match(r.results[0].error, /打不开页面/);
  assert.equal(fs.existsSync(path.join(r.dir, 'down.png')), false);
});

test('找不到标注的元素、点不到的按钮、等不到的内容都算失败', async () => {
  const r = await run([
    { name: 'mark', url: '/', marks: [{ target: 'text=没有这个' }] },
    { name: 'covered', url: '/?mask', steps: [{ click: '#open' }] },
    { name: 'never', url: '/', waitFor: 'text=永远不来', timeout: 400 },
  ]);
  assert.equal(r.failed, 3);
  assert.match(r.results[0].error, /不在页面上/);
  assert.match(r.results[1].error, /挡住/);
  assert.match(r.results[2].error, /没等到/);
});

test('晚到的内容等得到；404、console.error、横向溢出会报出来', async () => {
  const r = await run([
    { name: 'late', url: '/?late', waitFor: 'text=数据来了', steps: [{ eval: "return document.querySelector('#late').textContent" }] },
    { name: 'missing', url: '/missing' },
    { name: 'error', url: '/?error' },
    { name: 'wide', url: '/?wide' },
  ]);
  assert.equal(r.failed, 0, r.lines.join('\n'));
  assert.deepEqual(r.results[0].values, ['数据来了']);
  assert.ok(r.results[1].problems.some((p) => p.includes('404')));
  assert.ok(r.results[2].problems.some((p) => p.includes('坏了')));
  assert.ok(r.results[3].overflowX > 500);
});

test('整页图按内容高度，视口图按窗口高度，深色真的变了', async () => {
  const r = await run([
    { name: 'full', url: '/?tall', full: true, width: 900, height: 600 },
    { name: 'view', url: '/?tall', width: 900, height: 600, scale: 2 },
    { name: 'dark', url: '/?tall', width: 900, height: 600, scale: 2, theme: 'dark' },
  ]);
  assert.equal(r.failed, 0, r.lines.join('\n'));
  const [w, h] = size(path.join(r.dir, 'full.png'));
  assert.equal(w, 900);
  assert.ok(h > 2400);
  assert.deepEqual(size(path.join(r.dir, 'view.png')), [1800, 1200]);
  assert.notEqual(r.results[1].hash, r.results[2].hash);
});

test('每张图的本地存储互不影响；一模一样的图会提醒', async () => {
  const steps = [{ eval: 'return localStorage.n' }];
  const r = await run([{ name: 'a', url: '/', steps }, { name: 'b', url: '/', steps }]);
  assert.deepEqual(r.results.map((x) => x.values[0]), ['1', '1']);
  assert.deepEqual(r.duplicates, [['a', 'b']]);
});

test('对照图：按每张几幅分页', async () => {
  const r = await run([{ name: 'a', url: '/' }, { name: 'b', url: '/?tall' }, { name: 'c', url: '/?wide' }]);
  const s = await makeSheets(r.dir, { per: 2, cols: 2, width: 300 }, () => {});
  assert.equal(s.failed, 0);
  assert.deepEqual(s.results.map((x) => x.file), ['sheet-01.png', 'sheet-02.png']);
  assert.equal(size(path.join(r.dir, '_sheets', 'sheet-01.png'))[0], 636);
});
