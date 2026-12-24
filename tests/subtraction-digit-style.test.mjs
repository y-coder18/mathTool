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
  '  v: 2, settings: { newPerDay: 20, theme: "light", voice: false, autoSpeak: false, rate: 1, revealSpeak: "answer", studyMode: "seq", seqMode: "whole" },',
  '  flags: {}, cards: {}, days: {}, wrong: {}, total: 0, guide: true',
  '}));',
  '</script>'
].join('\n');

const runner = [
  '<script>',
  '(function () {',
  '  var out = document.createElement("pre");',
  '  out.id = "subtraction-digit-style-result";',
  '  function payload(value) {',
  '    out.textContent = "SUBTRACTION_DIGIT_STYLE_RESULT:" + encodeURIComponent(JSON.stringify(value));',
  '    document.body.appendChild(out);',
  '  }',
  '  function one(selector) {',
  '    var el = document.querySelector(selector);',
  '    if (!el) throw new Error("找不到元素 " + selector);',
  '    return el;',
  '  }',
  '  function colorProbe(property) {',
  '    var probe = document.createElement("span");',
  '    probe.style.color = "var(" + property + ")";',
  '    probe.style.display = "none";',
  '    document.body.appendChild(probe);',
  '    var color = getComputedStyle(probe).color;',
  '    probe.remove();',
  '    return color;',
  '  }',
  '  function inspect() {',
  '    var eq = one(".eq");',
  '    var spans = eq.querySelectorAll(":scope > span");',
  '    if (spans.length !== 5) throw new Error("学习卡片结构异常，span 数为 " + spans.length);',
  '    var left = spans[0], right = spans[2];',
  '    var cue = left.querySelector(".borrow-cue");',
  '    var ones = left.querySelector(".ones-digit");',
  '    var leftStyle = getComputedStyle(left), rightStyle = getComputedStyle(right);',
  '    var cueStyle = cue && getComputedStyle(cue), onesStyle = ones && getComputedStyle(ones);',
  '    return {',
  '      leftText: left.textContent,',
  '      rightText: right.textContent,',
  '      cueCount: left.querySelectorAll(".borrow-cue").length,',
  '      cueText: cue ? cue.textContent : null,',
  '      cueColor: cueStyle ? cueStyle.color : null,',
  '      cueWeight: cueStyle ? Number(cueStyle.fontWeight) : null,',
  '      onesCount: left.querySelectorAll(".ones-digit").length,',
  '      onesText: ones ? ones.textContent : null,',
  '      onesColor: onesStyle ? onesStyle.color : null,',
  '      onesWeight: onesStyle ? Number(onesStyle.fontWeight) : null,',
  '      onesSize: onesStyle ? onesStyle.fontSize : null,',
  '      beforeFocusCount: eq.querySelectorAll(".focus-digit").length,',
  '      rightColor: rightStyle.color,',
  '      rightWeight: Number(rightStyle.fontWeight),',
  '      rightSize: rightStyle.fontSize',
  '    };',
  '  }',
  '  function inspectAnswer(operands) {',
  '    var ans = one(".eq .ans"), ansStyle = getComputedStyle(ans);',
  '    return Object.assign({}, operands, {',
  '      answer: ans.textContent,',
  '      ansColor: ansStyle.color,',
  '      ansWeight: Number(ansStyle.fontWeight),',
  '      ansSize: ansStyle.fontSize,',
  '      ansCarryCount: ans.querySelectorAll(".ans-carry").length,',
  '      focusCount: one(".eq").querySelectorAll(".focus-digit").length',
  '    });',
  '  }',
  '  try {',
  '    var cue = colorProbe("--cue");',
  '    var accent = colorProbe("--accent");',
  '    var ink = colorProbe("--ink");',
  '    one("[data-action=start][data-scope=sub]").click();',
  '    var subtraction = [];',
  '    for (var i = 0; i < 36; i++) {',
  '      var before = inspect();',
  '      var left = Number(before.leftText), right = Number(before.rightText);',
  '      one("[data-action=reveal]").click();',
  '      var after = inspectAnswer(inspect());',
  '      subtraction.push({ left: left, right: right, before: before, after: after });',
  '      one("[data-action=rate][data-ok=\\"1\\"]").click();',
  '    }',
  '    if (!document.querySelector(".done")) throw new Error("减法组没有完成");',
  '    payload({ ok: true, cue: cue, accent: accent, ink: ink, subtraction: subtraction });',
  '  } catch (error) {',
  '    payload({ ok: false, error: String(error && error.stack || error) });',
  '  }',
  '})();',
  '</script>'
].join('\n');

function runBrowser() {
  const pageDir = mkdtempSync(join(tmpdir(), 'sucan-sub-style-page-'));
  const profileDir = mkdtempSync(join(tmpdir(), 'sucan-sub-style-profile-'));
  try {
    const html = source.replace(anchor, prelude + '\n' + anchor).replace('</body>', runner + '\n</body>');
    const page = join(pageDir, 'subtraction-digit-style-test.html');
    writeFileSync(page, html, 'utf8');
    const stdout = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--mute-audio',
      '--hide-scrollbars', '--disable-background-networking',
      '--user-data-dir=' + profileDir, '--virtual-time-budget=10000',
      '--dump-dom', pathToFileURL(page).href
    ], { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const match = stdout.match(/<pre id="subtraction-digit-style-result">SUBTRACTION_DIGIT_STYLE_RESULT:([^<]+)<\/pre>/);
    assert.ok(match, '浏览器没有输出测试结果');
    return JSON.parse(decodeURIComponent(match[1]));
  } finally {
    rmSync(pageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

test('退位减法看答案后，被减数个位、减数与差同色同样式，十位的借位 1 弱化显示', () => {
  const result = runBrowser();
  assert.equal(result.ok, true, result.error);
  assert.equal(result.subtraction.length, 36);
  const seen = new Set();
  for (const entry of result.subtraction) {
    const difference = entry.left - entry.right;
    const label = entry.left + ' − ' + entry.right + ' = ' + difference + '：';
    assert.equal(entry.before.leftText, String(entry.left), label + '题面应保留完整的被减数');
    assert.equal(entry.before.cueCount, 1, label + '应单独标出被减数十位的借位 1');
    assert.equal(entry.before.cueText, '1', label + '借位提示应为十位的 1');
    assert.equal(entry.before.cueColor, result.cue, label + '借位 1 应改用专门的弱化文字色');
    assert.notEqual(entry.before.cueColor, result.ink, label + '借位 1 应与正文黑色明显区分');
    assert.ok(entry.before.cueWeight <= 500, label + '借位 1 字重应更轻');
    assert.equal(entry.before.onesCount, 1, label + '应单独标出被减数个位');
    assert.equal(entry.before.onesText, String(entry.left % 10), label + '被减数个位应正确');
    assert.equal(entry.before.onesColor, result.ink, label + '看答案前个位保持普通文字色');
    assert.equal(entry.before.rightColor, result.ink, label + '看答案前减数保持普通文字色');
    assert.equal(entry.before.beforeFocusCount, 0, label + '看答案前不应出现重点数字样式');

    assert.equal(entry.after.answer, String(difference), label + '差应正确');
    assert.equal(entry.after.ansCarryCount, 0, label + '减法答案不应套用加法的进位样式');
    assert.equal(entry.after.onesText, String(entry.left % 10), label + '被减数个位应正确');
    assert.equal(entry.after.rightText, String(entry.right), label + '减数应正确');
    assert.equal(entry.after.onesColor, result.accent, label + '被减数个位应与差同色');
    assert.equal(entry.after.rightColor, result.accent, label + '减数应与差同色');
    assert.equal(entry.after.ansColor, result.accent, label + '差继续使用强调色');
    assert.equal(entry.after.onesWeight, entry.after.ansWeight, label + '被减数个位应与差同字重');
    assert.equal(entry.after.rightWeight, entry.after.ansWeight, label + '减数应与差同字重');
    assert.equal(entry.after.onesSize, entry.after.ansSize, label + '被减数个位应与差同字号');
    assert.equal(entry.after.rightSize, entry.after.ansSize, label + '减数应与差同字号');
    assert.equal(entry.after.focusCount, 2, label + '只重点标出被减数个位与减数，由答案沿用同一强调样式');
    assert.equal(entry.after.cueColor, result.cue, label + '翻面后借位 1 继续弱化');
    assert.notEqual(entry.after.cueColor, entry.after.ansColor, label + '借位 1 不应与重点数字同色');
    assert.ok(entry.after.cueWeight < entry.after.ansWeight, label + '借位 1 字重应明显更轻');
    seen.add(entry.left + '-' + entry.right);
  }
  assert.equal(seen.size, 36, '应覆盖全部 36 张退位减法卡');
});
