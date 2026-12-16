#!/usr/bin/env node
// 走查用的批量截图：无头 Chrome + CDP，没有 npm 依赖，Node 22+（用到全局 WebSocket）。
//
//   node shoot.mjs <plan.json> <输出目录>          按计划截图，写 manifest.json；有失败时退出码 1
//   node shoot.mjs --sheet <图片目录> [选项]       把图片拼成带文件名的对照图，写到 <图片目录>/_sheets
//        --per 6  --cols 3  --width 600  --crop 460
//
// 找不到浏览器时设 CHROME_BIN。计划文件的格式见 references/capture.md。
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_FULL_HEIGHT = 12000;

// ── 计划 ────────────────────────────────────────────────────────────────

const DEFAULTS = { width: 1280, height: 800, scale: 1, theme: 'light', full: false, settle: 300, timeout: 15000, markColor: '#d92d20' };

/** 把 matrix（pages × viewports × themes）和 shots 展开成一张张图。 */
export function expandPlan(plan) {
  const base = { ...DEFAULTS, ...(plan.defaults ?? {}) };
  const shots = [];
  const m = plan.matrix;
  if (m) {
    const viewports = m.viewports ?? [{ name: String(base.width), width: base.width, height: base.height }];
    for (const page of m.pages ?? []) for (const vp of viewports) for (const theme of m.themes ?? [base.theme]) {
      const { name: vpName, ...size } = vp;
      shots.push({ ...base, full: true, ...size, ...page, theme, name: `${page.name}-${vpName ?? size.width}-${theme}` });
    }
  }
  for (const s of plan.shots ?? []) shots.push({ ...base, ...s });
  const seen = new Set();
  for (const s of shots) {
    if (!s.name || !/^[\p{L}\p{N}._-]+$/u.test(s.name)) throw new Error(`名字只能用字母、数字、点、横线、下划线：${s.name}`);
    if (seen.has(s.name)) throw new Error(`名字重复：${s.name}`);
    seen.add(s.name);
    if (!s.url) throw new Error(`${s.name} 没有 url`);
    if (/^[a-z][a-z0-9+.-]*:/i.test(s.url)) continue;
    if (!plan.baseUrl) throw new Error(`${s.name} 的 url 是相对的，计划里要写 baseUrl`);
    s.url = plan.baseUrl.replace(/\/$/, '') + (s.url.startsWith('/') ? s.url : `/${s.url}`);
  }
  return shots;
}

// ── 浏览器 ──────────────────────────────────────────────────────────────

function findChrome() {
  if (process.env.CHROME_BIN) {
    if (!fs.existsSync(process.env.CHROME_BIN)) throw new Error(`CHROME_BIN 指的文件不存在：${process.env.CHROME_BIN}`);
    return process.env.CHROME_BIN;
  }
  const win = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const fixed = process.platform === 'darwin'
    ? ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`)
    : process.platform === 'win32'
      ? win.flatMap((d) => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe')])
      : (process.env.PATH ?? '').split(path.delimiter).flatMap((d) => ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map((n) => path.join(d, n)));
  const hit = fixed.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('没找到 Chrome / Chromium / Edge，设 CHROME_BIN 指向可执行文件。');
  return hit;
}

/** 起一个看不见的浏览器。配置目录按输出目录固定，重复用、不堆积；页面都开在独立的无痕上下文里，互不带登录和本地存储。 */
async function launch(outDir) {
  const profile = path.join(os.tmpdir(), 'app-ui-walkthrough', createHash('sha1').update(path.resolve(outDir)).digest('hex').slice(0, 12));
  fs.mkdirSync(profile, { recursive: true });
  const portFile = path.join(profile, 'DevToolsActivePort');
  fs.writeFileSync(portFile, '');
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--mute-audio', '--hide-scrollbars',
    ...(process.env.CHROME_ARGS ?? '').split(/\s+/).filter(Boolean), 'about:blank'];
  const proc = spawn(findChrome(), args, { stdio: 'ignore' });
  let exited = null;
  proc.on('exit', (c) => { exited = c ?? 'signal'; });
  proc.on('error', (e) => { exited = e.message; });
  let lines = [];
  for (let i = 0; i < 150 && lines.length < 2; i++) {
    if (exited != null) throw new Error(`浏览器没起来（${exited}）`);
    await sleep(100);
    lines = fs.readFileSync(portFile, 'utf8').split('\n').filter(Boolean);
  }
  if (lines.length < 2) { proc.kill(); throw new Error('浏览器 15 秒内没有准备好'); }
  const ws = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('连不上浏览器的调试端口')); });

  let id = 0;
  const waiting = new Map();
  const listeners = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) w?.bad(new Error(`${w.method}：${m.error.message}`)); else w?.ok(m.result);
    } else listeners.get(m.sessionId)?.(m.method, m.params);
  };
  ws.onclose = () => { for (const w of waiting.values()) w.bad(new Error('浏览器断开了')); waiting.clear(); };
  const send = (method, params = {}, sessionId) => new Promise((ok, bad) => {
    const n = ++id;
    waiting.set(n, { ok, bad, method });
    ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  return { send, listeners, async close() { await send('Browser.close').catch(() => {}); proc.kill(); } };
}

async function openPage(browser) {
  const { browserContextId } = await browser.send('Target.createBrowserContext');
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  const state = { loaded: false, status: null, frame: null, problems: [] };
  browser.listeners.set(sessionId, (method, p) => {
    if (method === 'Page.loadEventFired') state.loaded = true;
    else if (method === 'Network.responseReceived' && p.type === 'Document' && p.frameId === state.frame) state.status = p.response.status;
    else if (method === 'Runtime.exceptionThrown') state.problems.push(`异常：${(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text).slice(0, 300)}`);
    else if (method === 'Runtime.consoleAPICalled' && p.type === 'error') state.problems.push(`console.error：${p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)}`);
    else if (method === 'Log.entryAdded' && p.entry.level === 'error') state.problems.push(`日志：${p.entry.text.slice(0, 200)}${p.entry.url ? `（${p.entry.url.slice(0, 120)}）` : ''}`);
    else if (method === 'Page.javascriptDialogOpening') {
      state.problems.push(`弹出了浏览器自带的 ${p.type} 框：${p.message.slice(0, 200)}（已自动处理）`);
      send('Page.handleJavaScriptDialog', { accept: p.type === 'beforeunload' }).catch(() => {});
    }
  });
  for (const d of ['Page', 'Runtime', 'Log', 'Network']) await send(`${d}.enable`);
  state.frame = (await send('Page.getFrameTree')).frameTree.frame.id;
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).split('\n')[0]);
    return r.result.value;
  };
  return { send, evaluate, state, close: async () => { browser.listeners.delete(sessionId); await browser.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {}); } };
}

// ── 页面里用的小函数 ────────────────────────────────────────────────────
// 定位：CSS 选择器；'text=文字' 找看得见、包含这段文字的最小元素；末尾加 '>>2' 取第 2 个。

const IN_PAGE = `(() => {
  const shown = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const find = (loc) => {
    const m = /^(.*?)(?:>>(\\d+))?$/s.exec(loc); const q = m[1].trim(); const nth = Number(m[2] ?? 1) - 1;
    if (!q.startsWith('text=')) { const all = [...document.querySelectorAll(q)]; return all.filter(shown)[nth] ?? null; }
    const want = q.slice(5).trim();
    const hits = [...document.querySelectorAll('body *')].filter((e) => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(e.tagName) && (e.innerText ?? e.textContent ?? '').includes(want) && shown(e));
    return hits.filter((e) => !hits.some((x) => x !== e && e.contains(x)))[nth] ?? null;
  };
  const point = (loc) => {
    const e = find(loc); if (!e) return null;
    e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = e.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return { x, y, covered: !!top && top !== e && !e.contains(top) && !top.contains(e) ? top.tagName.toLowerCase() + (top.id ? '#' + top.id : '') : null };
  };
  const mark = (loc, label, color) => {
    const e = find(loc); if (!e) return false;
    const r = e.getBoundingClientRect(); const pad = 5; const sx = scrollX; const sy = scrollY;
    const put = (css, text) => { const d = document.createElement('div'); d.dataset.walkthroughMark = ''; Object.assign(d.style, { position: 'absolute', zIndex: 2147483647, pointerEvents: 'none', boxSizing: 'border-box', margin: 0, ...css }); if (text) d.textContent = text; document.documentElement.append(d); return d; };
    put({ left: r.left + sx - pad + 'px', top: r.top + sy - pad + 'px', width: r.width + 2 * pad + 'px', height: r.height + 2 * pad + 'px', border: '2.5px solid ' + color, borderRadius: '8px' });
    if (label) {
      const t = put({ left: '0px', top: '0px', background: color, color: '#fff', font: '600 13px/20px sans-serif', padding: '0 8px', borderRadius: '5px', whiteSpace: 'nowrap' }, label);
      const w = t.getBoundingClientRect().width;
      t.style.left = Math.max(sx + 4, Math.min(r.left + sx - pad, sx + innerWidth - w - 4)) + 'px';
      const above = r.top - pad - 24; const below = r.bottom + pad + 4;
      t.style.top = sy + (above >= 2 ? above : below + 20 <= innerHeight ? below : r.top + 4) + 'px';
    }
    return true;
  };
  // 最近 ms 毫秒里页面没有再变（最多等 max），字体也好了
  const quiet = async (ms, max) => {
    await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, max))]);
    await new Promise((done) => {
      let t = setTimeout(end, ms); const cap = setTimeout(end, max);
      const ob = new MutationObserver(() => { clearTimeout(t); t = setTimeout(end, ms); });
      function end() { clearTimeout(t); clearTimeout(cap); ob.disconnect(); done(); }
      ob.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    });
  };
  return { find, point, mark, quiet };
})()`;
const inPage = (call) => `(${IN_PAGE}).${call}`;
const j = JSON.stringify;

async function waitFor(page, loc, timeout) {
  const end = Date.now() + timeout;
  for (;;) {
    if (await page.evaluate(inPage(`find(${j(loc)}) !== null`)).catch(() => false)) return;
    if (Date.now() > end) throw new Error(`等了 ${timeout} 毫秒，没等到 ${loc}`);
    await sleep(100);
  }
}

const KEYS = { Tab: 9, Enter: 13, Escape: 27, Space: 32, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Backspace: 8, Delete: 46 };

async function runStep(page, step, shot) {
  const [kind] = Object.keys(step);
  const v = step[kind];
  const mouse = (type, p, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...extra });
  const locate = async (loc) => {
    await waitFor(page, loc, shot.timeout);
    const p = await page.evaluate(inPage(`point(${j(loc)})`));
    if (!p) throw new Error(`找不到 ${loc}`);
    return p;
  };
  if (kind === 'click') {
    const p = await locate(v);
    if (p.covered) throw new Error(`${v} 被 <${p.covered}> 挡住了，点不到`);
    await mouse('mouseMoved', p);
    await mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseReleased', p, { button: 'left', clickCount: 1 });
  } else if (kind === 'hover') await mouse('mouseMoved', await locate(v));
  else if (kind === 'fill') {
    await locate(v.target);
    await page.evaluate(`(() => { const e = (${IN_PAGE}).find(${j(v.target)}); e.focus(); e.select?.(); })()`);
    await page.send('Input.insertText', { text: String(v.text) });
  } else if (kind === 'press') {
    if (!(v in KEYS)) throw new Error(`不认识的按键 ${v}（支持 ${Object.keys(KEYS).join('、')}）`);
    const key = v === 'Space' ? ' ' : v;
    const text = { Enter: '\r', Space: ' ' }[v];
    await page.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code: v, windowsVirtualKeyCode: KEYS[v], ...(text ? { text } : {}) });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: v, windowsVirtualKeyCode: KEYS[v] });
  } else if (kind === 'scrollTo') await locate(v);
  else if (kind === 'waitFor') await waitFor(page, v, shot.timeout);
  else if (kind === 'wait') await sleep(Number(v));
  else if (kind === 'eval') return page.evaluate(`(async () => { ${v} })()`);
  else throw new Error(`不认识的步骤 ${kind}`);
  return undefined;
}

async function takeShot(browser, shot, outDir) {
  const page = await openPage(browser);
  const result = { name: shot.name, url: shot.url, width: shot.width, height: shot.height, theme: shot.theme, ok: false };
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: shot.width, height: shot.height, deviceScaleFactor: shot.scale, mobile: !!shot.mobile });
    if (shot.mobile) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: shot.theme }, { name: 'prefers-reduced-motion', value: shot.reduceMotion ? 'reduce' : 'no-preference' }] });
    const nav = await page.send('Page.navigate', { url: shot.url });
    if (nav.errorText) throw new Error(`打不开页面（${nav.errorText}），服务起来了吗`);
    for (const end = Date.now() + shot.timeout; !page.state.loaded;) {
      if (Date.now() > end) { page.state.problems.push('load 事件一直没来，按当时的样子截的'); break; }
      await sleep(50);
    }
    if (page.state.status >= 400) page.state.problems.push(`页面本身返回 ${page.state.status}`);
    if (shot.waitFor) await waitFor(page, shot.waitFor, shot.timeout);
    const quiet = () => page.evaluate(inPage(`quiet(${shot.settle}, ${Math.max(shot.settle, 3000)})`));
    await quiet();
    const values = [];
    for (const [i, step] of (shot.steps ?? []).entries()) {
      try { const v = await runStep(page, step, shot); if (v !== undefined) values.push(v); } catch (e) { throw new Error(`第 ${i + 1} 步 ${j(step).slice(0, 120)}：${e.message}`); }
      await quiet();
    }
    if (values.length) result.values = values;
    const box = await page.evaluate('({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight })');
    if (box.sw > box.cw + 1) result.overflowX = box.sw - box.cw;
    for (const m of shot.marks ?? []) {
      if (!(await page.evaluate(inPage(`mark(${j(m.target)}, ${j(m.label ?? '')}, ${j(m.color ?? shot.markColor)})`)))) throw new Error(`要标注的 ${m.target} 不在页面上`);
    }
    const params = { format: 'png' };
    if (shot.full) {
      if (box.sh > MAX_FULL_HEIGHT) page.state.problems.push(`页面高 ${box.sh}，只截了前 ${MAX_FULL_HEIGHT}`);
      params.captureBeyondViewport = true;
      params.clip = { x: 0, y: 0, width: Math.max(shot.width, box.sw), height: Math.min(MAX_FULL_HEIGHT, Math.max(shot.height, box.sh)), scale: 1 };
    }
    const data = Buffer.from((await page.send('Page.captureScreenshot', params)).data, 'base64');
    fs.writeFileSync(path.join(outDir, `${shot.name}.png`), data);
    result.file = `${shot.name}.png`;
    result.hash = createHash('sha1').update(data).digest('hex');
    result.ok = true;
  } catch (e) { result.error = e.message; }
  if (page.state.problems.length) result.problems = [...new Set(page.state.problems)];
  await page.close();
  return result;
}

export async function runPlan(plan, outDir, log = console.log) {
  const shots = expandPlan(plan);
  if (!shots.length) throw new Error('计划里一张图都没有');
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await launch(outDir);
  const results = [];
  try {
    for (const shot of shots) {
      const r = await takeShot(browser, shot, outDir);
      results.push(r);
      log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.error ? `  ${r.error}` : ''}${r.overflowX ? `  横向多出 ${r.overflowX}px` : ''}${r.values ? `  ${j(r.values).slice(0, 500)}` : ''}`);
      for (const p of r.problems ?? []) log(`       ${p}`);
    }
  } finally { await browser.close(); }
  // 一模一样的图多半是步骤没生效，或者截到了同一个加载页、错误页
  const same = new Map();
  for (const r of results) if (r.hash) same.set(r.hash, [...(same.get(r.hash) ?? []), r.name]);
  const duplicates = [...same.values()].filter((x) => x.length > 1);
  for (const d of duplicates) log(`注意：这几张一模一样，看看是不是没截对：${d.join('、')}`);
  fs.writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify({ results, duplicates }, null, 2)}\n`);
  const failed = results.filter((r) => !r.ok).length;
  log(`${results.length - failed} 张成功，${failed} 张失败，在 ${outDir}`);
  return { results, duplicates, failed };
}

// ── 对照图 ──────────────────────────────────────────────────────────────

export async function makeSheets(dir, { per = 6, cols = 3, width = 600, crop = 460 } = {}, log = console.log) {
  const files = fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
  if (!files.length) throw new Error(`${dir} 里没有图片`);
  const out = path.join(dir, '_sheets');
  fs.mkdirSync(out, { recursive: true });
  const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const shots = [];
  for (let i = 0, k = 1; i < files.length; i += per, k++) {
    const cells = files.slice(i, i + per).map((f) => `<figure><figcaption>${esc(f)}</figcaption><div><img src="${esc(pathToFileURL(path.resolve(dir, f)).href)}"></div></figure>`).join('');
    const name = `sheet-${String(k).padStart(2, '0')}`;
    const html = path.join(out, `${name}.html`);
    fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:12px;background:#b8b8b8;display:grid;grid-template-columns:repeat(${cols},${width}px);gap:12px;align-items:start;font:14px sans-serif}figure{margin:0}figcaption{padding:0 0 6px;overflow-wrap:anywhere}div{max-height:${crop}px;overflow:hidden}img{display:block;max-width:${width}px}</style>${cells}`);
    shots.push({ name, url: pathToFileURL(path.resolve(html)).href, width: cols * (width + 12) + 12, height: 300, full: true });
  }
  return runPlan({ shots }, out, log);
}

// ── 命令行 ──────────────────────────────────────────────────────────────

async function main(argv) {
  if (argv[0] === '--sheet' && argv[1]) {
    const opt = {};
    for (let i = 2; i < argv.length; i += 2) {
      const key = argv[i]?.replace(/^--/, '');
      const n = Number(argv[i + 1]);
      if (!['per', 'cols', 'width', 'crop'].includes(key) || !(n > 0)) throw new Error(`不认识的选项 ${argv[i]} ${argv[i + 1] ?? ''}`);
      opt[key] = n;
    }
    return (await makeSheets(argv[1], opt)).failed;
  }
  if (argv.length !== 2 || argv[0].startsWith('--')) {
    console.log('用法：node shoot.mjs <plan.json> <输出目录>\n      node shoot.mjs --sheet <图片目录> [--per 6] [--cols 3] [--width 600] [--crop 460]');
    return 2;
  }
  return (await runPlan(JSON.parse(fs.readFileSync(argv[0], 'utf8')), argv[1])).failed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  if (typeof WebSocket === 'undefined') { console.error(`要 Node 22 以上（现在是 ${process.version}）`); process.exit(2); }
  main(process.argv.slice(2)).then((code) => { process.exitCode = code ? Math.min(code, 2) : 0; }, (e) => { console.error(e.message); process.exitCode = 2; });
}
