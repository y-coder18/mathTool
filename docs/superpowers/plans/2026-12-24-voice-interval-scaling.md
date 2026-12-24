# 语音间隔随语速等比缩放 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 让内置音频与系统 TTS 的段间停顿随「慢 / 正常 / 快」档位等比缩放，正常档保持 40ms，并为更快的档位预留统一计算逻辑（下限 8ms）。

**Architecture:** 保持单文件应用结构不变，只改 `quick-calculate.html` 内的 `VOICE` 模块：由当前 `rateValue()` 推导段间等待时间，`VOICE.start()` 在相邻片段之间使用该值。用无第三方依赖的 Node 测试驱动无头 Chrome，注入仅存在于临时副本的测试桩，观察真实点击后的播放倍率与 `setTimeout` 间隔。

**Tech Stack:** 原生 HTML/CSS/JS、Node.js 26 内置模块、无头 Chrome（`--dump-dom` + 虚拟时间）

**Git 规则:** 用户尚未授权任何 Git 操作，因此本计划不执行 `git add` / `git commit` / `git diff`。所有步骤通过文件检查与测试验证。

---

### Task 1: 用浏览器回归测试锁定三档倍率与段间停顿

**Files:**
- Create: `tests/voice-gap.test.mjs`
- Test: `tests/voice-gap.test.mjs`

- [x] **Step 1: 写会失败的回归测试**

创建 `tests/voice-gap.test.mjs`：

```js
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
  '    var tiers = [["0.85", 1.02, 47], ["1", 1.2, 40], ["1.15", 1.38, 35]];',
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

test('段间停顿与内置音频倍率按慢/正常/快三档等比缩放', () => {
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
      { tier: '1.15', rate: 1.38, gap: 35 }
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
```

- [x] **Step 2: 运行测试并确认因功能缺失而失败**

Run: `node --test tests/voice-gap.test.mjs`

Expected: FAIL；三档音频倍率已分别约为 1.02 / 1.2 / 1.38，但 `慢` 档记录到的间隔仍全是 `40`，断言提示应为 `47ms`。若测试因找不到 Chrome、找不到注入点或语法错误失败，则先修正测试本身，直到因间隔未缩放而失败。

---

### Task 2: 让段间停顿由当前语速计算

**Files:**
- Modify: `quick-calculate.html:988-1016`
- Modify: `quick-calculate.html:1142-1155`
- Modify: `quick-calculate.html:1757-1764`
- Modify: `README.md:11`

- [x] **Step 1: 在语音模块内加入动态间隔计算**

把语音段落注释中的固定 40ms 描述改为：

```js
     逐位数字的音频内嵌在 #voice-data；缺失或播放失败时退回系统中文语音。
     自动播放被浏览器拦截时记住位置，等下一次用户点击再继续。
     parts 是一组要依次读出的数字，组间停顿随当前语速等比缩放（正常档 40ms，下限 8ms）。
```

在 `SPEED` 下增加基准间隔常量，并保留原有三档倍率：

```js
    var SPEED = 1.2; // 速算节奏：慢/正常/快三档整体再快 20%
    var GAP_MS = 40; // 正常档的组间停顿，其他档位随相对倍率等比缩放
```

在 `rateValue()` 后面增加由同一实际倍率推导的间隔函数：

```js
    function gapValue() {
      return Math.max(8, Math.round(GAP_MS * SPEED / rateValue()));
    }
```

在 `VOICE.start()` 中把写死的 `40` 换成 `gapValue()`：

```js
          if (i < parts.length) setTimeout(next, gapValue());
```

- [x] **Step 2: 运行回归测试并确认通过**

Run: `node --test tests/voice-gap.test.mjs`

Expected: PASS；慢/正常/快三档分别记录到全为 47 / 40 / 35ms 的段间停顿，音频倍率仍为 1.02 / 1.2 / 1.38，保存值和选中按钮同步。

- [x] **Step 3: 更新界面说明与 README，避免继续声称“间隔不变”**

设置页语速说明开头改为：

```js
小晓音色，数字逐位读，整体按速算节奏加快；组与组之间的停顿也会随语速等比缩放。翻面后默认只读答案，选「题目和答案」会连题一起重读；关闭朗读后，速查表和错题本的点读也会静音。
```

设置页内置音频说明改为：

```js
所有卡（含可选扩展）都由 80 段内置原声拼读：长数字会优先接上已有的两位数录音，再按所选语速整体播放，不联网也能读。只有内置音频无法播放时，才会改用系统中文语音。自动朗读被浏览器拦截时，点一下页面即可继续。
```

README 中语音说明改为：

```md
- 语音是内置的：所有卡（含可选扩展）的数字和答案都用内嵌 MP3（共 80 段，长数字由原声片段拼读），不联网、不依赖系统中文语音；原录音保持原声，播放时按所选「慢 / 正常 / 快」档位整体变速，段间停顿也随语速等比缩放；只有内置音频播放失败时才退回系统 TTS
```

---

### Task 3: 收尾复核

**Files:**
- Test: `tests/voice-gap.test.mjs`

- [x] **Step 1: 再跑一次完整测试**

Run: `node --test tests/voice-gap.test.mjs`

Expected: PASS，1 个测试通过，无浏览器未捕获错误。

- [x] **Step 2: 检查关键实现与文档已一致**

用文件读取检查以下事实：
- 设置页仍只有「慢 / 正常 / 快」三档，默认值和存储格式不变。
- `gapValue()` 使用 `rateValue()`，慢/正常/快结果为 47 / 40 / 35，最小值钳制为 8。
- `VOICE.start()` 的相邻片段调度使用 `gapValue()`。
- 设置页与 README 已明确“停顿随语速等比缩放”。

- [x] **Step 3: 清理并保留测试**

确认测试脚本的临时目录在 `finally` 中清理；保留 `tests/voice-gap.test.mjs` 作为回归测试，保留设计文档与实现计划。不要启动任何常驻服务，不执行 Git 操作。
