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
  '  v: 2, settings: { newPerDay: 20, theme: "light", voice: true, autoSpeak: true, rate: 1, revealSpeak: "answer", studyMode: "mixed", seqMode: "plan" },',
  '  flags: {}, cards: {}, days: {}, wrong: {}, total: 0, guide: true',
  '}));',
  'window.__voiceAudit = { timers: [], plays: [] };',
  '(function () {',
  '  var audit = window.__voiceAudit;',
  '  var realSetTimeout = window.setTimeout;',
  '  window.__realSetTimeout = realSetTimeout;',
  '  window.setTimeout = function (fn, delay) {',
  '    var args = Array.prototype.slice.call(arguments, 2);',
  '    var d = Number(delay);',
  '    if (d > 0) audit.timers.push(d);',
  '    return realSetTimeout(function () { fn.apply(window, args); }, delay);',
  '  };',
  '  function FakeAudio() {',
  '    this.preload = ""; this.src = ""; this.onended = null; this.onerror = null; this._gen = 0;',
  '  }',
  '  FakeAudio.prototype.play = function () {',
  '    var self = this, gen = ++self._gen, ended = self.onended;',
  '    audit.plays.push({ src: self.src, playbackRate: self.playbackRate });',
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
  '  out.id = "voice-preview-result";',
  '  function payload(value) {',
  '    out.textContent = "VOICE_PREVIEW_RESULT:" + encodeURIComponent(JSON.stringify(value));',
  '    document.body.appendChild(out);',
  '  }',
  '  try {',
  '    var clips = JSON.parse(document.getElementById("voice-data").textContent || "{}");',
  '    var bySrc = {};',
  '    Object.keys(clips).forEach(function (text) { bySrc["data:audio/mpeg;base64," + clips[text]] = text; });',
  '    function spoken() { return audit.plays.map(function (p) { return bySrc[p.src] || "<unknown>"; }); }',
  '    var settings = document.querySelector("[data-action=settings]");',
  '    if (!settings) throw new Error("找不到设置按钮");',
  '    settings.click();',
  '    var testBtn = document.querySelector("[data-action=voice-test]");',
  '    if (!testBtn) throw new Error("找不到试听按钮");',
  '    var text = document.querySelector(".page").innerText;',
  '    audit.timers.length = 0;',
  '    audit.plays.length = 0;',
  '    testBtn.click();',
  '    await wait(500);',
  '    var preview = { label: testBtn.textContent, parts: spoken(), gaps: audit.timers.slice(), rates: audit.plays.map(function (p) { return p.playbackRate; }) };',
  '    var tiers = [["0.85", 1.02, 47], ["1", 1.2, 40], ["1.15", 1.38, 15]];',
  '    var ratePreviews = [];',
  '    for (var i = 0; i < tiers.length; i++) {',
  '      var t = tiers[i];',
  '      audit.timers.length = 0;',
  '      audit.plays.length = 0;',
  '      var btn = document.querySelector("[data-action=voice-rate][data-rate=\\"" + t[0] + "\\"]");',
  '      if (!btn) throw new Error("找不到语速按钮 " + t[0]);',
  '      btn.click();',
  '      await wait(500);',
  '      ratePreviews.push({ tier: t[0], parts: spoken(), gaps: audit.timers.slice(), rates: audit.plays.map(function (p) { return p.playbackRate; }) });',
  '    }',
  '    payload({ ok: true, text: text, preview: preview, ratePreviews: ratePreviews });',
  '  } catch (error) {',
  '    payload({ ok: false, error: String(error && error.stack || error) });',
  '  }',
  '})();',
  '</script>'
].join('\n');

function runBrowser() {
  const pageDir = mkdtempSync(join(tmpdir(), 'sucan-voice-preview-page-'));
  const profileDir = mkdtempSync(join(tmpdir(), 'sucan-voice-preview-profile-'));
  try {
    const html = source.replace(anchor, prelude + '\n' + anchor).replace('</body>', runner + '\n</body>');
    const page = join(pageDir, 'voice-preview-test.html');
    writeFileSync(page, html, 'utf8');
    const stdout = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--mute-audio',
      '--hide-scrollbars', '--disable-background-networking',
      '--user-data-dir=' + profileDir, '--virtual-time-budget=5000',
      '--dump-dom', pathToFileURL(page).href
    ], { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const match = stdout.match(/<pre id="voice-preview-result">VOICE_PREVIEW_RESULT:([^<]+)<\/pre>/);
    assert.ok(match, '浏览器没有输出测试结果');
    return JSON.parse(decodeURIComponent(match[1]));
  } finally {
    rmSync(pageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

test('设置页试听演示 11 × 19 = 209，答案用整段语音而不是单字拼接', () => {
  const result = runBrowser();
  assert.equal(result.ok, true, result.error);

  assert.ok(result.text.includes('例如 11 × 19 读「一一 · 一九」'));
  assert.ok(!result.text.includes('12 × 3'));
  assert.ok(!result.text.includes('试听「一二 · 三 · 三六」'));

  const expectedParts = ['一一', '一九', '二零九'];
  assert.equal(result.preview.label, '试听「一一 · 一九 · 二零九」');
  assert.deepEqual(result.preview.parts, expectedParts);
  assert.ok(result.preview.gaps.length > 0);
  assert.ok(result.preview.gaps.every((gap) => gap === 40));
  assert.ok(result.preview.rates.every((rate) => Math.abs(rate - 1.2) < 1e-9));

  const expected = [
    { tier: '0.85', rate: 1.02, gap: 47 },
    { tier: '1', rate: 1.2, gap: 40 },
    { tier: '1.15', rate: 1.38, gap: 15 }
  ];
  assert.equal(result.ratePreviews.length, expected.length);
  for (let i = 0; i < expected.length; i++) {
    const exp = expected[i];
    const actual = result.ratePreviews[i];
    assert.equal(actual.tier, exp.tier);
    assert.deepEqual(actual.parts, expectedParts, exp.tier + ' 档应播放 11 × 19 = 209');
    assert.ok(actual.gaps.length > 0);
    assert.ok(actual.gaps.every((gap) => gap === exp.gap), exp.tier + ' 档间隔应为 ' + exp.gap + 'ms');
    assert.ok(actual.rates.every((rate) => Math.abs(rate - exp.rate) < 1e-9), exp.tier + ' 档倍率应为 ' + exp.rate);
  }
});
