import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const source = readFileSync(join(root, 'quick-calculate.html'), 'utf8');
const voiceMatch = source.match(/<script type="application\/json" id="voice-data">([\s\S]*?)<\/script>/);
assert.ok(voiceMatch, '找不到内置语音数据');
const clips = JSON.parse(voiceMatch[1]);

test('每个三位数答案都有整段内置语音，不依赖单字拼接', () => {
  const digitMap = '零一二三四五六七八九';
  const digitsOf = (n) => String(n).split('').map((d) => digitMap[Number(d)]).join('');
  const answers = new Set();
  for (let a = 11; a <= 19; a++) {
    for (let b = 1; b <= 9; b++) answers.add(a * b);
    for (let b = 11; b <= 19; b++) answers.add(a * b);
  }
  const threeDigitAnswers = [...answers].map(digitsOf).filter((text) => text.length === 3).sort();
  assert.equal(threeDigitAnswers.length, 63, '应覆盖全部 63 个不同的三位数答案');

  const missing = threeDigitAnswers.filter((text) => !clips[text]);
  assert.deepEqual(missing, [], '这些三位数答案仍缺少整段语音：' + missing.join('、'));

  for (const text of threeDigitAnswers) {
    assert.ok(typeof clips[text] === 'string' && clips[text].length > 0, text + ' 的整段语音为空');
  }
});
