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

/* 只启用三张代表卡：18×12=216（可选扩展）、6+7=13（进位加法）、11−2=9（退位减法）。
   顺序学习 + 整组通背下队列顺序稳定，每轮只有一张卡。 */
const prelude = [
  '<script>',
  '(function () {',
  '  var flags = {};',
  '  for (var a = 11; a <= 19; a++) {',
  '    for (var b = 1; b <= 9; b++) { if (!(a === 18 && b === 12)) flags["mul-" + a + "-" + b] = 0; }',
  '    for (var b2 = 11; b2 <= 19; b2++) { if (!(a === 18 && b2 === 12)) flags["mul-" + a + "-" + b2] = 0; }',
  '  }',
  '  flags["mul-18-12"] = 1;',
  '  for (var ab = 6; ab <= 9; ab++) {',
  '    for (var aa = 11 - ab; aa <= ab; aa++) { if (!(aa === 6 && ab === 7)) flags["add-" + aa + "-" + ab] = 0; }',
  '  }',
  '  for (var sb = 2; sb <= 9; sb++) {',
  '    for (var sa = 1; sa < sb; sa++) { if (!(sa === 1 && sb === 2)) flags["sub-" + (10 + sa) + "-" + sb] = 0; }',
  '  }',
  '  localStorage.setItem("sucan-jichu-v2", JSON.stringify({',
  '    v: 2, settings: { newPerDay: 20, theme: "light", voice: true, autoSpeak: true, rate: 1, revealSpeak: "answer", studyMode: "seq", seqMode: "whole" },',
  '    flags: flags, cards: {}, days: {}, wrong: {}, total: 0, guide: true',
  '  }));',
  '})();',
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
  '  out.id = "replay-revealed-full-result";',
  '  function payload(value) {',
  '    out.textContent = "REPLAY_REVEALED_FULL_RESULT:" + encodeURIComponent(JSON.stringify(value));',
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
  '  function pressS() {',
  '    document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true, cancelable: true }));',
  '  }',
  '  function eqText() {',
  '    return Array.prototype.map.call(document.querySelectorAll(".eq > span"), function (el) { return el.textContent; }).join(" ");',
  '  }',
  '  async function caseOf(scope, expectedQuestion, expectedAnswer) {',
  '    var started = await heard(function () { one("[data-action=start][data-scope=" + scope + "]").click(); });',
  '    var entry = { scope: scope, eqBefore: eqText(), start: started };',
  '    entry.frontManual = await heard(function () { one(".card-speak").click(); });',
  '    entry.reveal = await heard(function () { one("[data-action=reveal]").click(); });',
  '    entry.eqAfter = eqText();',
  '    entry.revealManual = await heard(function () { one(".card-speak").click(); });',
  '    entry.revealKeyS = await heard(pressS);',
  '    one("[data-action=rate][data-ok=\\"1\\"]").click();',
  '    if (!document.querySelector(".done")) throw new Error(scope + " 的单卡一轮没有结束");',
  '    entry.expectedQuestion = expectedQuestion;',
  '    entry.expectedAnswer = expectedAnswer;',
  '    one("[data-action=home]").click();',
  '    return entry;',
  '  }',
  '  try {',
  '    await wait(30);',
  '    var result = {};',
  '    result.mul = await caseOf("mul", ["一八", "一二"], ["二一六"]);',
  '    result.add = await caseOf("add", ["六", "七"], ["三"]);',
  '    result.sub = await caseOf("sub", ["一", "二"], ["九"]);',
  '    one("[data-action=settings]").click();',
  '    one("[data-action=reveal-speak][data-mode=full]").click();',
  '    one("[data-action=home]").click();',
  '    result.fullSettingMul = await caseOf("mul", ["一八", "一二"], ["二一六"]);',
  '    payload({ ok: true, result: result });',
  '  } catch (error) {',
  '    payload({ ok: false, error: String(error && error.stack || error), partial: audit.plays.slice() });',
  '  }',
  '})();',
  '</script>'
].join('\n');

function runBrowser() {
  const pageDir = mkdtempSync(join(tmpdir(), 'sucan-replay-page-'));
  const profileDir = mkdtempSync(join(tmpdir(), 'sucan-replay-profile-'));
  try {
    const html = source.replace(anchor, prelude + '\n' + anchor).replace('</body>', runner + '\n</body>');
    const page = join(pageDir, 'replay-revealed-full-test.html');
    writeFileSync(page, html, 'utf8');
    const stdout = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--mute-audio',
      '--hide-scrollbars', '--disable-background-networking',
      '--user-data-dir=' + profileDir, '--virtual-time-budget=30000',
      '--dump-dom', pathToFileURL(page).href
    ], { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const match = stdout.match(/<pre id="replay-revealed-full-result">REPLAY_REVEALED_FULL_RESULT:([^<]+)<\/pre>/);
    assert.ok(match, '浏览器没有输出测试结果');
    return JSON.parse(decodeURIComponent(match[1]));
  } finally {
    rmSync(pageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

test('已翻面时重听读完整题目和答案，未翻面只读题目，翻面自动朗读仍按设置', () => {
  const result = runBrowser();
  assert.equal(result.ok, true, result.error);

  const cases = [
    ['mul', '18 × 12 = 216', '18 × 12 = ?', '18 × 12 = 216'],
    ['add', '6 + 7 = 13', '6 + 7 = 1?', '6 + 7 = 13'],
    ['sub', '11 − 2 = 9', '11 − 2 = ?', '11 − 2 = 9']
  ];
  for (const [key, label, before, after] of cases) {
    const entry = result.result[key];
    assert.ok(entry, key + ' 用例应存在');
    const full = entry.expectedQuestion.concat(entry.expectedAnswer);
    assert.equal(entry.eqBefore, before, label + ' 翻面前题面');
    assert.equal(entry.eqAfter, after, label + ' 翻面后题面');
    assert.deepEqual(entry.start, entry.expectedQuestion, label + ' 出题自动只读题目');
    assert.deepEqual(entry.frontManual, entry.expectedQuestion, label + ' 未翻面时重听只读题目');
    assert.deepEqual(entry.reveal, entry.expectedAnswer, label + ' 默认「只读答案」翻面自动朗读保持不变');
    assert.deepEqual(entry.revealManual, full, label + ' 已翻面时点重听应读完整题目和答案');
    assert.deepEqual(entry.revealKeyS, full, label + ' 已翻面时按 S 重听应读完整题目和答案');
  }

  const full = result.result.fullSettingMul;
  assert.deepEqual(full.start, ['一八', '一二'], '「题目和答案」模式出题仍只读题目');
  assert.deepEqual(full.frontManual, ['一八', '一二'], '「题目和答案」模式未翻面重听只读题目');
  assert.deepEqual(full.reveal, ['一八', '一二', '二一六'], '「题目和答案」模式翻面自动读完整题目和答案');
  assert.deepEqual(full.revealManual, ['一八', '一二', '二一六'], '「题目和答案」模式翻面后重听读完整题目和答案');
  assert.deepEqual(full.revealKeyS, ['一八', '一二', '二一六'], '「题目和答案」模式翻面后按 S 读完整题目和答案');
});
