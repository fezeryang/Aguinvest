/**
 * Safe, zero-HTML-injection Markdown block & inline parser + resilient LLM JSON recovery.
 * Designed for A-share institutional research prose rendered via pure React nodes.
 */

export type InlineMarkdownToken =
  | { type: 'text'; value: string }
  | { type: 'strong'; children: InlineMarkdownToken[] }
  | { type: 'em'; children: InlineMarkdownToken[] }
  | { type: 'del'; children: InlineMarkdownToken[] }
  | { type: 'code'; value: string }
  | { type: 'link'; label: string; href: string };

export type MarkdownTableAlign = 'left' | 'center' | 'right';

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'paragraph'; lines: string[] }
  | { type: 'ul'; items: Array<{ text: string; indent: number }> }
  | { type: 'ol'; items: Array<{ indexLabel: string; text: string; indent: number }> }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'hr' }
  | {
      type: 'table';
      headers: string[];
      alignments: MarkdownTableAlign[];
      rows: string[][];
    };

/**
 * Safely extract and parse a JSON object from LLM text, tolerating markdown code fences,
 * trailing commas, and unescaped raw newlines inside string literals.
 */
export function parseLooseJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const candidates: string[] = [];
  const fencedMatches = trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi);
  for (const m of fencedMatches) {
    if (m[1]?.trim()) candidates.push(m[1].trim());
  }
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    candidates.push(trimmed);
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    // 1. Direct strict parse
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // continue to sanitized parse
    }

    // 2. Escape raw control newlines inside double-quoted JSON strings + strip trailing commas
    const sanitized = escapeRawNewlinesInJsonStrings(candidate).replace(/,\s*([}\]])/g, '$1');
    try {
      const parsed = JSON.parse(sanitized);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // continue to next candidate
    }
  }

  return null;
}

function escapeRawNewlinesInJsonStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        // drop raw CR inside JSON strings
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

/**
 * Unwrap accidental JSON-blob fallback content (e.g. from older records or truncated LLM JSON)
 * and normalize literal escaped "\n" sequences into real newlines before Markdown parsing.
 */
export function normalizeMarkdownSource(rawContent: string): string {
  let text = (rawContent ?? '').trim();
  if (!text) return '';

  // Strip outer markdown fence if the entire payload was wrapped in ```markdown ... ```
  const mdFence = text.match(/^```(?:markdown|md)\s*\r?\n([\s\S]*?)\r?\n```$/i);
  if (mdFence && mdFence[1]) {
    text = mdFence[1].trim();
  }

  // If rawContent is actually a JSON object (complete or fenced), extract answerMarkdown cleanly
  if (text.startsWith('{') || /^```(?:json)?\s*\{/i.test(text)) {
    const parsed = parseLooseJsonObject(text);
    if (parsed) {
      const field =
        (typeof parsed.answerMarkdown === 'string' && parsed.answerMarkdown.trim()) ||
        (typeof parsed.summary === 'string' && parsed.summary.trim()) ||
        (typeof parsed.content === 'string' && parsed.content.trim()) ||
        null;
      if (field) {
        text = field;
      }
    } else {
      // Truncated JSON recovery: extract `"answerMarkdown": "..."` substring if present
      const partial = text.match(/"answerMarkdown"\s*:\s*"([\s\S]+?)(?:"\s*,\s*"[a-zA-Z]|"\s*\}|$)/);
      if (partial && partial[1]) {
        text = partial[1]
          .replace(/\\n/g, '\n')
          .replace(/\\t/g, '  ')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\')
          .trim();
      }
    }
  }

  // Convert literal "\\n" sequences when the prose has no real newlines (double-escaped LLM output)
  if (!text.includes('\n') && /\\n/.test(text)) {
    text = text.replace(/\\n/g, '\n');
  }

  return text;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableCells(trimmed);
  if (cells.length === 0) return false;
  return cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function splitTableCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cur += '|';
      i += 1;
    } else if (s[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += s[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseTableAlignments(separatorLine: string): MarkdownTableAlign[] {
  return splitTableCells(separatorLine).map((cell) => {
    const t = cell.trim();
    const left = t.startsWith(':');
    const right = t.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function isHorizontalRule(line: string): boolean {
  return /^(?:[-*_]\s*){3,}$/.test(line.trim());
}

function matchHeading(line: string): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const m = line.trim().match(/^(#{1,6})\s+(.+?)\s*#*$/);
  if (!m) return null;
  const level = Math.min(6, Math.max(1, m[1].length)) as 1 | 2 | 3 | 4 | 5 | 6;
  return { level, text: m[2].trim() };
}

function matchUnorderedItem(rawLine: string): { indent: number; text: string } | null {
  const m = rawLine.match(/^(\s*)[-*+•]\s+(.+)$/);
  if (!m) return null;
  return { indent: Math.min(3, Math.floor(m[1].length / 2)), text: m[2].trim() };
}

function matchOrderedItem(rawLine: string): { indent: number; indexLabel: string; text: string } | null {
  const m = rawLine.match(/^(\s*)(\d+[.)]|①|②|③|④|⑤|⑥|⑦|⑧|⑨|⑩)\s+(.+)$/);
  if (!m) return null;
  return {
    indent: Math.min(3, Math.floor(m[1].length / 2)),
    indexLabel: m[2],
    text: m[3].trim(),
  };
}

/**
 * Parse GFM-style Markdown into structured block nodes.
 */
export function parseMarkdownBlocks(rawContent: string): MarkdownBlock[] {
  const normalized = normalizeMarkdownSource(rawContent);
  if (!normalized) return [];

  const lines = normalized.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Fenced Code Block
    const fenceMatch = trimmed.match(/^```([\w-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // 2. Horizontal Rule
    if (isHorizontalRule(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // 3. ATX Heading (# .. ######)
    const heading = matchHeading(trimmed);
    if (heading) {
      blocks.push({ type: 'heading', level: heading.level, text: heading.text });
      i += 1;
      continue;
    }

    // 4. GFM Pipe Table (header row + separator row)
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableCells(trimmed);
      const alignments = parseTableAlignments(lines[i + 1]);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const rowTrimmed = lines[i].trim();
        if (!rowTrimmed || !rowTrimmed.includes('|')) break;
        const cells = splitTableCells(rowTrimmed);
        // Pad or trim cells to header length
        const normalizedRow = headers.map((_, colIdx) => cells[colIdx] ?? '');
        rows.push(normalizedRow);
        i += 1;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // 5. Blockquote (> ...)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // 6. Unordered List (- / * / • / +)
    const ulFirst = matchUnorderedItem(rawLine);
    if (ulFirst) {
      const items: Array<{ text: string; indent: number }> = [ulFirst];
      i += 1;
      while (i < lines.length) {
        const nextUl = matchUnorderedItem(lines[i]);
        if (nextUl) {
          items.push(nextUl);
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // 7. Ordered List (1. / 2. / 1) / ①)
    const olFirst = matchOrderedItem(rawLine);
    if (olFirst) {
      const items: Array<{ indexLabel: string; text: string; indent: number }> = [olFirst];
      i += 1;
      while (i < lines.length) {
        const nextOl = matchOrderedItem(lines[i]);
        if (nextOl) {
          items.push(nextOl);
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // 8. Paragraph (collect contiguous plain lines until blank line or structural marker)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const nextRaw = lines[i];
      const nextTrimmed = nextRaw.trim();
      if (
        !nextTrimmed ||
        /^```/.test(nextTrimmed) ||
        isHorizontalRule(nextTrimmed) ||
        Boolean(matchHeading(nextTrimmed)) ||
        /^>\s?/.test(nextTrimmed) ||
        Boolean(matchUnorderedItem(nextRaw)) ||
        Boolean(matchOrderedItem(nextRaw)) ||
        (nextTrimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrimmed);
      i += 1;
    }
    blocks.push({ type: 'paragraph', lines: paraLines });
  }

  return blocks;
}

/**
 * Parse inline markdown syntax (`**bold**`, `__bold__`, `*italic*`, `` `code` ``,
 * `~~del~~`, safe `[label](https://...)` links) into a safe token tree.
 */
export function parseInlineMarkdown(input: string, depth = 0): InlineMarkdownToken[] {
  if (!input) return [];
  if (depth > 4) return [{ type: 'text', value: input }];

  const tokens: InlineMarkdownToken[] = [];
  let cursor = 0;

  // Ordered priority regex: inline code, bold (** or __), strikethrough (~~), safe link, italic (*...*)
  const pattern =
    /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(~~[^~\n]+?~~)|(\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\))|(\*[^*\n]+?\*)/g;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(input)) !== null) {
    if (match.index > cursor) {
      tokens.push({ type: 'text', value: input.slice(cursor, match.index) });
    }

    if (match[1]) {
      tokens.push({ type: 'code', value: match[1].slice(1, -1) });
    } else if (match[2]) {
      const inner = match[2].slice(2, -2);
      tokens.push({ type: 'strong', children: parseInlineMarkdown(inner, depth + 1) });
    } else if (match[3]) {
      const inner = match[3].slice(2, -2);
      tokens.push({ type: 'del', children: parseInlineMarkdown(inner, depth + 1) });
    } else if (match[4] && match[5] && match[6]) {
      tokens.push({ type: 'link', label: match[5], href: match[6] });
    } else if (match[7]) {
      const inner = match[7].slice(1, -1);
      tokens.push({ type: 'em', children: parseInlineMarkdown(inner, depth + 1) });
    }

    cursor = match.index + match[0].length;
  }

  if (cursor < input.length) {
    tokens.push({ type: 'text', value: input.slice(cursor) });
  }

  return tokens;
}
