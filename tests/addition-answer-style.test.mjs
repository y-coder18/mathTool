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
  '  out.id = "addition-answer-style-result";',
  '  function payload(value) {',
  '    out.textContent = "ADDITION_ANSWER_STYLE_RESULT:" + encodeURIComponent(JSON.stringify(value));',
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
  '  function readAnswer() {',
  '    var ans = one(".eq .ans");',
  '    var carry = ans.querySelectorAll(".ans-carry");',
  '    var spans = document.querySelectorAll(".eq > span");',
  '    var leftStyle = getComputedStyle(spans[0]);',
  '    var rightStyle = getComputedStyle(spans[2]);',
  '    var ansStyle = getComputedStyle(ans);',
  '    return {',
  '      answer: ans.textContent,',
  '      ansColor: ansStyle.color,',
  '      ansWeight: Number(ansStyle.fontWeight),',
  '      ansSize: ansStyle.fontSize,',
  '      leftColor: leftStyle.color,',
  '      rightColor: rightStyle.color,',
  '      leftWeight: Number(leftStyle.fontWeight),',
  '      rightWeight: Number(rightStyle.fontWeight),',
  '      leftSize: leftStyle.fontSize,',
  '      rightSize: rightStyle.fontSize,',
  '      carryCount: carry.length,',
  '      carryText: carry.length === 1 ? carry[0].textContent : null,',
  '      carryColor: carry.length === 1 ? getComputedStyle(carry[0]).color : null,',
  '      carryWeight: carry.length === 1 ? Number(getComputedStyle(carry[0]).fontWeight) : null,',
  '      trailText: ans.lastChild && ans.lastChild.nodeType === 3 ? ans.lastChild.textContent : null',
  '    };',
  '  }',
  '  try {',
  '    var cue = colorProbe("--cue");',
  '    var accent = colorProbe("--accent");',
  '    var ink = colorProbe("--ink");',
  '    one("[data-action=start][data-scope=add]").click();',
  '    var addition = [];',
  '    for (var i = 0; i < 20; i++) {',
  '      var spans = document.querySelectorAll(".eq > span");',
  '      if (spans.length !== 5) throw new Error("学习卡片结构异常，span 数为 " + spans.length);',
  '      var left = Number(spans[0].textContent);',
  '      var right = Number(spans[2].textContent);',
  '      var blank = one(".eq .blank");',
  '      var before = {',
  '        text: blank.textContent,',
  '        carryCount: blank.querySelectorAll(".ans-carry").length,',
  '        leftColor: getComputedStyle(spans[0]).color,',
  '        rightColor: getComputedStyle(spans[2]).color',
  '      };',
  '      one("[data-action=reveal]").click();',
  '      var after = readAnswer();',
  '      addition.push({ left: left, right: right, before: before, after: after });',
  '      one("[data-action=rate][data-ok=\\"1\\"]").click();',
  '    }',
  '    if (!document.querySelector(".done")) throw new Error("加法组没有完成");',
  '    one("[data-action=home]").click();',
  '    one("[data-action=start][data-scope=mul]").click();',
  '    one("[data-action=reveal]").click();',
  '    var multiplication = readAnswer();',
  '    payload({ ok: true, cue: cue, accent: accent, ink: ink, addition: addition, multiplication: multiplication });',
  '  } catch (error) {',
  '    payload({ ok: false, error: String(error && error.stack || error) });',
  '  }',
  '})();',
  '</script>'
].join('\n');

function runBrowser() {
  const pageDir = mkdtempSync(join(tmpdir(), 'sucan-add-style-page-'));
  const profileDir = mkdtempSync(join(tmpdir(), 'sucan-add-style-profile-'));
  try {
    const html = source.replace(anchor, prelude + '\n' + anchor).replace('</body>', runner + '\n</body>');
    const page = join(pageDir, 'addition-answer-style-test.html');
    writeFileSync(page, html, 'utf8');
    const stdout = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--mute-audio',
      '--hide-scrollbars', '--disable-background-networking',
      '--user-data-dir=' + profileDir, '--virtual-time-budget=10000',
      '--dump-dom', pathToFileURL(page).href
    ], { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const match = stdout.match(/<pre id="addition-answer-style-result">ADDITION_ANSWER_STYLE_RESULT:([^<]+)<\/pre>/);
    assert.ok(match, '浏览器没有输出测试结果');
    return JSON.parse(decodeURIComponent(match[1]));
  } finally {
    rmSync(pageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

test('进位加法看答案后，两个加数与答案个位同色同样式，进位的 1 弱化显示', () => {
  const result = runBrowser();
  assert.equal(result.ok, true, result.error);
  assert.equal(result.addition.length, 20);
  const seen = new Set();
  for (const entry of result.addition) {
    const sum = entry.left + entry.right;
    const label = entry.left + ' + ' + entry.right + ' = ' + sum + '：';
    assert.equal(entry.before.text, '1?', label + '看答案前仍只留进位 1 和问号');
    assert.equal(entry.before.carryCount, 0, label + '看答案前不应出现弱化样式');
    assert.equal(entry.before.leftColor, result.ink, label + '看答案前左加数保持原样式');
    assert.equal(entry.before.rightColor, result.ink, label + '看答案前右加数保持原样式');
    assert.equal(entry.after.answer, String(sum), label + '答案数字应完整');
    assert.equal(entry.after.carryCount, 1, label + '应单独标记进位的 1');
    assert.equal(entry.after.carryText, '1', label + '弱化的是进位的 1');
    assert.equal(entry.after.trailText, String(sum % 10), label + '个位仍应是突出的答案数字');
    assert.equal(entry.after.ansColor, result.accent, label + '个位继续使用答案强调色');
    assert.equal(entry.after.leftColor, result.accent, label + '左加数应与答案个位同色');
    assert.equal(entry.after.rightColor, result.accent, label + '右加数应与答案个位同色');
    assert.equal(entry.after.leftWeight, entry.after.ansWeight, label + '左加数应与答案个位同字重');
    assert.equal(entry.after.rightWeight, entry.after.ansWeight, label + '右加数应与答案个位同字重');
    assert.equal(entry.after.leftSize, entry.after.ansSize, label + '左加数应与答案个位同字号');
    assert.equal(entry.after.rightSize, entry.after.ansSize, label + '右加数应与答案个位同字号');
    assert.equal(entry.after.carryColor, result.cue, label + '进位的 1 应改用专门的弱化文字色');
    assert.notEqual(entry.after.carryColor, result.ink, label + '进位的 1 应与正文黑色明显区分');
    assert.notEqual(entry.after.carryColor, entry.after.ansColor, label + '进位的 1 不应与个位同色');
    assert.ok(entry.after.carryWeight <= 500, label + '进位的 1 字重应更轻');
    assert.ok(entry.after.ansWeight >= 700, label + '个位保持强调字重');
    seen.add(entry.left + '+' + entry.right);
  }
  assert.equal(seen.size, 20, '应覆盖全部 20 张进位加法卡');

  assert.equal(result.multiplication.answer, '11');
  assert.equal(result.multiplication.carryCount, 0, '其他卡组的答案数字应保持统一样式');
  assert.equal(result.multiplication.ansColor, result.accent);
});
