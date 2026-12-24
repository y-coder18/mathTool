import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const chrome = process.env.CHROME_PATH || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find(existsSync);
assert.ok(chrome, '未找到 Chrome/Edge，请设置 CHROME_PATH');

const source = readFileSync(join(root, 'quick-calculate.html'), 'utf8').replace(/\r\n/g, '\n');
const anchor = "<script>\n(function () {\n  'use strict';";
assert.ok(source.includes(anchor), '找不到主脚本注入点');

const prelude = [
  '<script>',
  'localStorage.setItem("sucan-jichu-v2", JSON.stringify({',
  '  v: 2, settings: { newPerDay: 20, theme: "light", voice: true, autoSpeak: true, rate: 1, revealSpeak: "answer", studyMode: "seq", seqMode: "whole" },',
  '  flags: {}, cards: {}, days: {}, wrong: { "sub-11-2": { n: 1, streak: 0, last: 0 } }, total: 0, guide: true',
  '}));',
  'window.__voiceAudit = { plays: [] };',
  '(function () {',
  '  var audit = window.__voiceAudit;',
  '  var clips = JSON.parse(document.getElementById("voice-data").textContent);',
  '  var bySource = {};',
  '  Object.keys(clips).forEach(function (text) { bySource["data:audio/mpeg;base64," + clips[text]] = text; });',
  '  var realSetTimeout = window.setTimeout;',
  '  window.__realSetTimeout = realSetTimeout;',
  '  function FakeAudio() { this.preload = ""; this.src = ""; this.onended = null; this.onerror = null; this._gen = 0; }',
  '  FakeAudio.prototype.play = function () {',
  '    var self = this, gen = ++self._gen, ended = self.onended;',
  '    audit.plays.push(bySource[self.src] || "UNKNOWN");',
  '    realSetTimeout(function () { if (gen !== self._gen) return; if (ended) ended(); }, 0);',
  '    return Promise.resolve();',
  '  };',
  '  FakeAudio.prototype.pause = function () { this._gen++; };',
  '  window.Audio = FakeAudio;',
  '})();',
  '</script>'
].join('\n');

const runner = [
  '<script>',
  '(async function () {',
  '  var audit = window.__voiceAudit;',
  '  var wait = function (ms) { return new Promise(function (resolve) { window.__realSetTimeout(resolve, ms); }); };',
  '  var out = document.createElement("pre");',
  '  out.id = "subtraction-voice-test-result";',
  '  function payload(value) {',
  '    out.textContent = "SUBTRACTION_VOICE_RESULT:" + encodeURIComponent(JSON.stringify(value));',
  '    document.body.appendChild(out);',
  '  }',
  '  function one(selector) {',
  '    var el = document.querySelector(selector);',
  '    if (!el) throw new Error("找不到元素 " + selector);',
  '    return el;',
  '  }',
  '  async function heard(actions) {',
  '    audit.plays.length = 0;',
  '    actions();',
  '    await wait(180);',
  '    return audit.plays.slice();',
  '  }',
  '  function currentCard() {',
  '    var spans = document.querySelectorAll(".eq > span");',
  '    if (spans.length !== 5) throw new Error("学习卡片结构异常，span 数为 " + spans.length);',
  '    return { left: Number(spans[0].textContent), right: Number(spans[2].textContent) };',
  '  }',
  '  try {',
  '    await wait(50);',
  '    var wrongAudio = await heard(function () { one("[data-action=wrong-view]").click(); });',
  '    wrongAudio = await heard(function () { one("[data-action=speak-card][data-id=\\"sub-11-2\\"]").click(); });',
  '    one("[data-action=home]").click();',
  '    one("[data-action=table]").click();',
  '    one("[data-action=table-tab][data-tab=sub]").click();',
  '    var tableAudio = await heard(function () { one("[data-action=speak-card][data-id=\\"sub-11-2\\"]").click(); });',
  '    one("[data-action=home]").click();',
  '    var defaultPass = [];',
  '    var frontAudio = await heard(function () { one("[data-action=start][data-scope=sub]").click(); });',
  '    for (var i = 0; i < 36; i++) {',
  '      var card = currentCard();',
  '      var speak = one(".card-speak");',
  '      var entry = { left: card.left, right: card.right, q: speak.getAttribute("data-q"), a: speak.getAttribute("data-a"), front: frontAudio };',
  '      entry.frontManual = await heard(function () { one(".card-speak").click(); });',
  '      entry.frontAttr = one(".card-speak").getAttribute("data-q");',
  '      var revealAudio = await heard(function () { one("[data-action=reveal]").click(); });',
  '      entry.reveal = revealAudio;',
  '      entry.revealManual = await heard(function () { one(".card-speak").click(); });',
  '      var answerSpan = document.querySelector(".eq .ans");',
  '      if (!answerSpan) throw new Error("翻面后找不到答案");',
  '      entry.answer = Number(answerSpan.textContent);',
  '      defaultPass.push(entry);',
  '      frontAudio = await heard(function () { one("[data-action=rate][data-ok=\\"1\\"]").click(); });',
  '    }',
  '    if (!document.querySelector(".done")) throw new Error("第一轮没有结束");',
  '    one("[data-action=home]").click();',
  '    one("[data-action=settings]").click();',
  '    one("[data-action=reveal-speak][data-mode=full]").click();',
  '    if (!one("[data-action=reveal-speak][data-mode=full]").classList.contains("active")) throw new Error("未切到题目和答案模式");',
  '    one("[data-action=home]").click();',
  '    var fullPass = [];',
  '    frontAudio = await heard(function () { one("[data-action=start][data-scope=sub]").click(); });',
  '    for (var j = 0; j < 36; j++) {',
  '      var nextCard = currentCard();',
  '      var nextEntry = { left: nextCard.left, right: nextCard.right, front: frontAudio };',
  '      nextEntry.reveal = await heard(function () { one("[data-action=reveal]").click(); });',
  '      nextEntry.revealManual = await heard(function () { one(".card-speak").click(); });',
  '      fullPass.push(nextEntry);',
  '      frontAudio = await heard(function () { one("[data-action=rate][data-ok=\\"1\\"]").click(); });',
  '    }',
  '    if (!document.querySelector(".done")) throw new Error("第二轮没有结束");',
  '    payload({ ok: true, defaultPass: defaultPass, fullPass: fullPass, tableAudio: tableAudio, wrongAudio: wrongAudio });',
  '  } catch (error) {',
  '    payload({ ok: false, error: String(error && error.stack || error), partial: audit.plays.slice() });',
  '  }',
  '})();',
  '</script>'
].join('\n');

function runBrowser() {
  const pageDir = mkdtempSync(join(tmpdir(), 'sucan-sub-voice-page-'));
  const profileDir = mkdtempSync(join(tmpdir(), 'sucan-sub-voice-profile-'));
  try {
    const html = source.replace(anchor, prelude + '\n' + anchor).replace('</body>', runner + '\n</body>');
    const page = join(pageDir, 'subtraction-voice-test.html');
    writeFileSync(page, html, 'utf8');
    const stdout = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--mute-audio',
      '--hide-scrollbars', '--disable-background-networking',
      '--user-data-dir=' + profileDir, '--virtual-time-budget=60000',
      '--dump-dom', pathToFileURL(page).href
    ], { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const match = stdout.match(/<pre id="subtraction-voice-test-result">SUBTRACTION_VOICE_RESULT:([^<]+)<\/pre>/);
    assert.ok(match, '浏览器没有输出测试结果');
    return JSON.parse(decodeURIComponent(match[1]));
  } finally {
    rmSync(pageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

function digitsOf(n) {
  const map = '零一二三四五六七八九';
  return String(n).split('').map((digit) => map[Number(digit)]).join('');
}

function expectedFront(left, right) {
  return [digitsOf(left % 10), digitsOf(right)];
}

test('退位减法朗读省略被减数十位的 1，保留个位、减数与答案', () => {
  const result = runBrowser();
  assert.equal(result.ok, true, result.error);
  assert.equal(result.defaultPass.length, 36);
  assert.equal(result.fullPass.length, 36);
  assert.deepEqual(result.tableAudio, ['一', '二', '九']);
  assert.deepEqual(result.wrongAudio, ['一', '二', '九']);

  const seenDefault = new Set();
  for (const entry of result.defaultPass) {
    const key = entry.left + '-' + entry.right;
    seenDefault.add(key);
    const front = expectedFront(entry.left, entry.right);
    const answer = digitsOf(entry.answer);
    const full = front.concat(answer);
    const label = key + '：';
    assert.equal(entry.answer, entry.left - entry.right, label + '答案应与题面一致');
    assert.deepEqual(entry.front, front, label + '出题自动朗读');
    assert.deepEqual(entry.frontManual, front, label + '题目状态下手动重听');
    assert.equal(entry.q, front.join(' '), label + '重听按钮的题目朗读文本');
    assert.equal(entry.a, answer, label + '重听按钮的答案朗读文本');
    assert.deepEqual(entry.reveal, [answer], label + '默认翻面只读答案');
    assert.deepEqual(entry.revealManual, full, label + '默认翻面后手动重听应读完整题目和答案');
  }
  assert.equal(seenDefault.size, 36, '第一轮应覆盖全部 36 张退位减法卡');

  const seenFull = new Set();
  for (const entry of result.fullPass) {
    const key = entry.left + '-' + entry.right;
    seenFull.add(key);
    const front = expectedFront(entry.left, entry.right);
    const full = front.concat(digitsOf(entry.left - entry.right));
    const label = key + '：';
    assert.deepEqual(entry.front, front, label + '出题自动朗读');
    assert.deepEqual(entry.reveal, full, label + '「题目和答案」翻面自动朗读');
    assert.deepEqual(entry.revealManual, full, label + '「题目和答案」翻面后手动重听');
  }
  assert.equal(seenFull.size, 36, '第二轮应覆盖全部 36 张退位减法卡');
});
