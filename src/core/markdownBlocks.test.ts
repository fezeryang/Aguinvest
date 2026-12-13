import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeMarkdownSource,
  parseInlineMarkdown,
  parseLooseJsonObject,
  parseMarkdownBlocks,
} from './markdownBlocks.ts';

test('parseMarkdownBlocks renders headings, GFM tables, lists, blockquotes, hr, and code blocks cleanly', () => {
  const sample = [
    '### 1. 次日情绪演变推演',
    '',
    '> 严禁无量追高跟风杂毛，**仅做先手确认**。',
    '',
    '| 标的 | 触发价 | 失效位 |',
    '| :--- | ---: | :---: |',
    '| **宋城演艺** (`300144.SZ`) | ¥5.65 | ¥5.20 |',
    '| 新奥股份 | ¥22.00 | ¥20.72 |',
    '',
    '#### 次日早盘盯盘时间轴',
    '- 09:25 观察 `000721.SZ` 封单强度',
    '  - 若炸板则立刻降仓',
    '1. 确认主线中军放量',
    '2. 严守 T+1 止损红线',
    '',
    '---',
    '```text',
    'trigger >= 5.65 && volRatio >= 1.5',
    '```',
  ].join('\n');

  const blocks = parseMarkdownBlocks(sample);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[0].level, 3);
  assert.equal(blocks[1].type, 'blockquote');
  assert.equal(blocks[2].type, 'table');
  if (blocks[2].type === 'table') {
    assert.deepEqual(blocks[2].headers, ['标的', '触发价', '失效位']);
    assert.deepEqual(blocks[2].alignments, ['left', 'right', 'center']);
    assert.equal(blocks[2].rows.length, 2);
  }
  assert.equal(blocks[3].type, 'heading');
  if (blocks[3].type === 'heading') {
    assert.equal(blocks[3].level, 4);
    assert.equal(blocks[3].text, '次日早盘盯盘时间轴');
  }
  assert.equal(blocks[4].type, 'ul');
  if (blocks[4].type === 'ul') {
    assert.equal(blocks[4].items[1].indent, 1);
  }
  assert.equal(blocks[5].type, 'ol');
  assert.equal(blocks[6].type, 'hr');
  assert.equal(blocks[7].type, 'code');
});

test('parseInlineMarkdown handles bold, italic, code, strikethrough, and blocks unsafe javascript links', () => {
  const tokens = parseInlineMarkdown(
    '**高位分歧**与 `T+1` ~~盲目追高~~，参考 [公告原文](https://static.cninfo.com.cn/a.pdf) 与 [恶意](javascript:alert(1))',
  );
  assert.equal(tokens[0].type, 'strong');
  assert.ok(tokens.some((t) => t.type === 'code' && t.value === 'T+1'));
  assert.ok(tokens.some((t) => t.type === 'del'));
  assert.ok(tokens.some((t) => t.type === 'link' && t.href.startsWith('https://')));
  assert.equal(
    tokens.some((t) => t.type === 'link' && t.href.startsWith('javascript:')),
    false,
  );
});

test('parseLooseJsonObject & normalizeMarkdownSource recover fenced JSON with raw newlines and unwrapped answerMarkdown', () => {
  const rawWithNewline = '```json\n{\n  "contrarianTraps": ["**陷阱1**：高位放量滞涨"],\n  "answerMarkdown": "### 结论\n- 严禁追高",\n}\n```';
  const parsed = parseLooseJsonObject(rawWithNewline);
  assert.ok(parsed);
  assert.deepEqual(parsed?.contrarianTraps, ['**陷阱1**：高位放量滞涨']);
  assert.equal(parsed?.answerMarkdown, '### 结论\n- 严禁追高');

  const unwrapped = normalizeMarkdownSource(rawWithNewline);
  assert.equal(unwrapped, '### 结论\n- 严禁追高');

  // Double-escaped literal \n recovery
  assert.equal(normalizeMarkdownSource('1. 第一步\\n2. 第二步'), '1. 第一步\n2. 第二步');
});
