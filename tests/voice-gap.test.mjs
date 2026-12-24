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
  '    audit.plays.push({ playbackRate: self.playbackRate, defaultPlaybackRate: self.defaultPlaybackRate });',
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
  '  out.id = "voice-test-result";',
  '  function payload(value) {',
  '    out.textContent = "VOICE_TEST_RESULT:" + encodeURIComponent(JSON.stringify(value));',
  '    document.body.appendChild(out);',
  '  }',
  '  try {',
  '    var settings = document.querySelector("[data-action=settings]");',
  '    if (!settings) throw new Error("找不到设置按钮");',
  '    settings.click();',
  '    var tiers = [["0.85", 1.02, 47], ["1", 1.2, 40], ["1.15", 1.38, 15]];',
  '    var result = [];',
  '    for (var i = 0; i < tiers.length; i++) {',
  '      var t = tiers[i];',
  '      audit.timers.length = 0;',
  '      audit.plays.length = 0;',
  '      var btn = document.querySelector("[data-action=voice-rate][data-rate=\\"" + t[0] + "\\"]");',
  '      if (!btn) throw new Error("找不到语速按钮 " + t[0]);',
  '      btn.click();',
  '      await wait(500);',
  '      var saved = JSON.parse(localStorage.getItem("sucan-jichu-v2") || "{}");',
  '      var active = document.querySelector("[data-action=voice-rate].active");',
  '      result.push({',
  '        tier: t[0], gaps: audit.timers.slice(),',
  '        playRates: audit.plays.map(function (p) { return p.playbackRate; }),',
  '        defaultRates: audit.plays.map(function (p) { return p.defaultPlaybackRate; }),',
  '        savedRate: saved.settings && saved.settings.rate,',
  '        activeRate: active && active.getAttribute("data-rate")',
  '      });',
  '    }',
  '    payload({ ok: true, result: result });',
  '  } catch (error) {',
  '    payload({ ok: false, error: String(error && error.stack || error) });',
  '  }',
  '})();',
  '</script>'
].join('\n');

test('慢档和正常档保持原间隔，快档缩短到 15ms 且不改变播放倍率', () => {
  const pageDir = mkdtempSync(join(tmpdir(), 'sucan-voice-page-'));
  const profileDir = mkdtempSync(join(tmpdir(), 'sucan-voice-profile-'));
  try {
    const html = source.replace(anchor, prelude + '\n' + anchor).replace('</body>', runner + '\n</body>');
    const page = join(pageDir, 'voice-test.html');
    writeFileSync(page, html, 'utf8');
    const stdout = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--mute-audio',
      '--hide-scrollbars', '--disable-background-networking',
      '--user-data-dir=' + profileDir, '--virtual-time-budget=5000',
      '--dump-dom', pathToFileURL(page).href
    ], { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const match = stdout.match(/<pre id="voice-test-result">VOICE_TEST_RESULT:([^<]+)<\/pre>/);
    assert.ok(match, '浏览器没有输出测试结果');
    const payload = JSON.parse(decodeURIComponent(match[1]));
    assert.equal(payload.ok, true, payload.error);
    const expected = [
      { tier: '0.85', rate: 1.02, gap: 47 },
      { tier: '1', rate: 1.2, gap: 40 },
      { tier: '1.15', rate: 1.38, gap: 15 }
    ];
    assert.equal(payload.result.length, expected.length);
    for (let i = 0; i < expected.length; i++) {
      const exp = expected[i];
      const actual = payload.result[i];
      assert.equal(actual.tier, exp.tier);
      assert.ok(actual.playRates.length > 1, exp.tier + ' 档应播放多个片段');
      assert.ok(actual.gaps.length > 0, exp.tier + ' 档应记录到段间定时器');
      assert.ok(actual.gaps.every((gap) => gap === exp.gap), exp.tier + ' 档间隔应为 ' + exp.gap + 'ms，实际 ' + JSON.stringify(actual.gaps));
      assert.ok(actual.playRates.every((rate) => Math.abs(rate - exp.rate) < 1e-9), exp.tier + ' 档倍率应为 ' + exp.rate + '，实际 ' + JSON.stringify(actual.playRates));
      assert.ok(actual.defaultRates.every((rate) => Math.abs(rate - exp.rate) < 1e-9));
      assert.equal(actual.savedRate, Number(exp.tier));
      assert.equal(actual.activeRate, exp.tier);
    }
  } finally {
    rmSync(pageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
