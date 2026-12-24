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
  '</script>'
].join('\n');

const runner = [
  '<script>',
  '(function () {',
  '  var out = document.createElement("pre");',
  '  out.id = "voice-ui-copy-result";',
  '  function payload(value) {',
  '    out.textContent = "VOICE_UI_COPY_RESULT:" + encodeURIComponent(JSON.stringify(value));',
  '    document.body.appendChild(out);',
  '  }',
  '  try {',
  '    var settings = document.querySelector("[data-action=settings]");',
  '    if (!settings) throw new Error("找不到设置按钮");',
  '    settings.click();',
  '    var page = document.querySelector(".page");',
  '    if (!page) throw new Error("设置页没有渲染");',
  '    var headings = Array.prototype.map.call(page.querySelectorAll("section.panel h2"), function (el) { return el.textContent; });',
  '    var rates = Array.prototype.map.call(page.querySelectorAll("[data-action=voice-rate]"), function (el) { return el.textContent; });',
  '    var revealModes = Array.prototype.map.call(page.querySelectorAll("[data-action=reveal-speak]"), function (el) { return el.textContent; });',
  '    payload({',
  '      ok: true,',
  '      text: page.innerText,',
  '      headings: headings,',
  '      rates: rates,',
  '      revealModes: revealModes,',
  '      hasVoice: !!page.querySelector("[data-action=toggle-voice]"),',
  '      hasAuto: !!page.querySelector("[data-action=toggle-auto]"),',
  '      hasTest: !!page.querySelector("[data-action=voice-test]")',
  '    });',
  '  } catch (error) {',
  '    payload({ ok: false, error: String(error && error.stack || error) });',
  '  }',
  '})();',
  '</script>'
].join('\n');

function runBrowser() {
  const pageDir = mkdtempSync(join(tmpdir(), 'sucan-ui-copy-page-'));
  const profileDir = mkdtempSync(join(tmpdir(), 'sucan-ui-copy-profile-'));
  try {
    const html = source.replace(anchor, prelude + '\n' + anchor).replace('</body>', runner + '\n</body>');
    const page = join(pageDir, 'voice-ui-copy-test.html');
    writeFileSync(page, html, 'utf8');
    const stdout = execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--mute-audio',
      '--hide-scrollbars', '--disable-background-networking',
      '--user-data-dir=' + profileDir, '--virtual-time-budget=5000',
      '--dump-dom', pathToFileURL(page).href
    ], { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    const match = stdout.match(/<pre id="voice-ui-copy-result">VOICE_UI_COPY_RESULT:([^<]+)<\/pre>/);
    assert.ok(match, '浏览器没有输出测试结果');
    return JSON.parse(decodeURIComponent(match[1]));
  } finally {
    rmSync(pageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

test('设置页和关于区不展示语音实现与单文件安装说明，同时保留语音设置控件', () => {
  const result = runBrowser();
  assert.equal(result.ok, true, result.error);

  const forbidden = [
    '小晓音色',
    '段间停顿',
    '压紧数字之间',
    '80 段内置原声拼读',
    '80 段数字音频',
    '长数字会优先接上',
    '长数字由原声片段拼读',
    '不联网也能读',
    '系统中文语音',
    '自动朗读被浏览器拦截时，点一下页面即可继续',
    '整个应用只有一个 HTML 文件',
    '双击就能打开',
    '不需要安装'
  ];
  for (const phrase of forbidden) {
    assert.ok(!result.text.includes(phrase), '设置页仍展示实现说明：' + phrase);
  }

  assert.ok(result.headings.includes('语音'));
  assert.ok(result.headings.includes('关于'));
  assert.equal(result.hasVoice, true);
  assert.equal(result.hasAuto, true);
  assert.equal(result.hasTest, true);
  assert.deepEqual(result.rates, ['慢', '正常', '快']);
  assert.deepEqual(result.revealModes, ['只读答案', '题目和答案']);
});
