/**
 * Pure, layer-safe lightweight Markdown parser, safe clamping, and ANSI mirror formatter for in-game dialogs.
 * Supports inline code (`...`), fenced code blocks (```...```), explicit newlines (`\n` / `\n\n`),
 * bold (`**...**`), italic (`*...*`), and unordered bullet lists (`- item`). Zero HTML parsing or `innerHTML`.
 */

export type DialogInline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong'; children: DialogInline[] }
  | { kind: 'em'; children: DialogInline[] };

export type DialogBlock =
  | { kind: 'paragraph'; lines: DialogInline[][] }
  | { kind: 'list'; items: DialogInline[][] }
  | { kind: 'code_block'; lang: string; lines: string[] };

const FENCE_OPEN_RX = /^\s*```([a-zA-Z0-9_+-]*)\s*$/;
const FENCE_CLOSE_RX = /^\s*```\s*$/;
const BULLET_RX = /^\s*-\s+(.+)$/;
const WORD_CHAR_RX = /[A-Za-z0-9]/;

function pushText(out: DialogInline[], text: string): void {
  if (!text) return;
  const prev = out[out.length - 1];
  if (prev && prev.kind === 'text') prev.text += text;
  else out.push({ kind: 'text', text });
}

function findClosingStar(s: string, from: number, doubleStar: boolean): number {
  if (!doubleStar) {
    if (from >= s.length || /\s/.test(s[from]!) || s[from] === '*') return -1;
    if (from >= 2 && WORD_CHAR_RX.test(s[from - 2]!)) return -1;
  }
  const limit = doubleStar ? s.length - 1 : s.length;
  for (let i = from; i < limit; i++) {
    if (s[i] === '`') {
      const end = s.indexOf('`', i + 1);
      if (end > i + 1) {
        i = end;
        continue;
      }
    }
    if (s[i] !== '*') continue;
    if (doubleStar) {
      if (s[i + 1] === '*' && i > from && s.slice(from, i).trim().length > 0) return i;
    } else if (s[i + 1] === '*') {
      i += 1;
    } else if (i > from && !/\s/.test(s[i - 1]!)) {
      return i;
    }
  }
  return -1;
}

/** Parses one line of inline dialog Markdown safely; unmatched delimiters fall back to literal text. */
function parseDialogInline(line: string): DialogInline[] {
  const out: DialogInline[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === '`') {
      const close = line.indexOf('`', i + 1);
      if (close > i + 1) {
        out.push({ kind: 'code', text: line.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
      pushText(out, ch);
      i += 1;
      continue;
    }
    if (ch === '*' && line[i + 1] === '*') {
      const close = findClosingStar(line, i + 2, true);
      if (close > i + 2) {
        out.push({ kind: 'strong', children: parseDialogInline(line.slice(i + 2, close)) });
        i = close + 2;
        continue;
      }
      pushText(out, '**');
      i += 2;
      continue;
    }
    if (ch === '*') {
      const close = findClosingStar(line, i + 1, false);
      if (close > i + 1) {
        out.push({ kind: 'em', children: parseDialogInline(line.slice(i + 1, close)) });
        i = close + 1;
        continue;
      }
      pushText(out, ch);
      i += 1;
      continue;
    }
    let next = i + 1;
    while (next < line.length && line[next] !== '`' && line[next] !== '*') next += 1;
    pushText(out, line.slice(i, next));
    i = next;
  }
  return out;
}

function findFenceClose(lines: readonly string[], start: number): number {
  for (let j = start; j < lines.length; j++) {
    if (FENCE_CLOSE_RX.test(lines[j]!)) return j;
  }
  return -1;
}

/** Parses lightweight Markdown into paragraph, bullet list, and fenced code blocks. */
export function parseDialogMarkdown(raw: string): DialogBlock[] {
  const normalized = String(raw ?? '').replace(/\r\n?/g, '\n');
  if (!normalized.trim()) return [];
  const rawLines = normalized.split('\n');
  const blocks: DialogBlock[] = [];
  let paraLines: DialogInline[][] = [];
  let listItems: DialogInline[][] = [];

  const flushPara = (): void => {
    if (paraLines.length > 0) {
      blocks.push({ kind: 'paragraph', lines: paraLines });
      paraLines = [];
    }
  };
  const flushList = (): void => {
    if (listItems.length > 0) {
      blocks.push({ kind: 'list', items: listItems });
      listItems = [];
    }
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    const openFence = FENCE_OPEN_RX.exec(line);
    if (openFence) {
      const closeIdx = findFenceClose(rawLines, i + 1);
      if (closeIdx > i) {
        flushPara();
        flushList();
        const codeLines = rawLines.slice(i + 1, closeIdx);
        if (codeLines.length > 0) {
          blocks.push({ kind: 'code_block', lang: openFence[1] ?? '', lines: codeLines });
        }
        i = closeIdx;
        continue;
      }
    }
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    const bullet = BULLET_RX.exec(line);
    if (bullet) {
      flushPara();
      listItems.push(parseDialogInline(bullet[1]!));
      continue;
    }
    flushList();
    paraLines.push(parseDialogInline(line));
  }
  flushPara();
  flushList();
  return blocks;
}

function flattenInline(nodes: readonly DialogInline[]): string {
  let out = '';
  for (const n of nodes) {
    if (n.kind === 'text' || n.kind === 'code') out += n.text;
    else out += flattenInline(n.children);
  }
  return out;
}

/** Flattens parsed dialog blocks into readable plain text without Markdown delimiters. */
export function dialogPlainText(blocks: readonly DialogBlock[]): string {
  return blocks
    .map((b) => {
      if (b.kind === 'paragraph') return b.lines.map(flattenInline).join('\n');
      if (b.kind === 'list') return b.items.map((item) => `- ${flattenInline(item)}`).join('\n');
      return b.lines.join('\n');
    })
    .join('\n\n');
}

function fenceIndices(lines: readonly string[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (FENCE_OPEN_RX.test(lines[i]!) || FENCE_CLOSE_RX.test(lines[i]!)) out.push(i);
  }
  return out;
}

/** Bounds dialog length safely without leaving an unclosed code fence or dangling inline backtick. */
export function clampDialogText(raw: string, maxLen: number): string {
  const clean = String(raw ?? '').replace(/\r\n?/g, '\n').trim();
  if (maxLen <= 0 || !clean) return '';
  if (clean.length <= maxLen) return clean;
  if (maxLen <= 1) return '…';

  let cut = clean.slice(0, maxLen - 1).trimEnd();
  let lines = cut.split('\n');
  const fences = fenceIndices(lines);

  if (fences.length % 2 === 1) {
    const openIdx = fences[fences.length - 1]!;
    const closeSuffix = '\n```';
    if (openIdx < lines.length - 1 && maxLen >= closeSuffix.length + 2) {
      const budget = maxLen - closeSuffix.length - 1;
      const body = clean.slice(0, Math.max(0, budget)).trimEnd();
      const bodyLines = body.split('\n');
      const bodyFences = fenceIndices(bodyLines);
      if (bodyFences.length % 2 === 1 && bodyFences[bodyFences.length - 1]! < bodyLines.length - 1) {
        return `${body}…${closeSuffix}`;
      }
    }
    lines = lines.slice(0, openIdx);
    cut = lines.join('\n').trimEnd();
    if (!cut) {
      const plain = clean.replace(/`/g, '').trim();
      return plain ? `${plain.slice(0, maxLen - 1).trimEnd()}…` : '…';
    }
    return `${cut.slice(0, maxLen - 1).trimEnd()}…`;
  }

  const last = lines[lines.length - 1] ?? '';
  if (!FENCE_CLOSE_RX.test(last)) {
    let ticks = 0;
    for (const ch of last) if (ch === '`') ticks += 1;
    if (ticks % 2 === 1) {
      lines[lines.length - 1] = last.slice(0, last.lastIndexOf('`')).trimEnd();
      cut = lines.join('\n').trimEnd();
    }
  }
  return cut ? `${cut.slice(0, maxLen - 1).trimEnd()}…` : '…';
}

const ANSI_RESET = '\x1b[0m';
const ANSI_INLINE_CODE = '\x1b[1;38;2;255;209;102;48;2;20;15;18m';
const ANSI_BLOCK_CODE = '\x1b[38;2;6;214;160;48;2;20;15;18m';

interface AnsiStyle {
  bold: boolean;
  italic: boolean;
}

function ansiPrefix(baseSgr: string, style: AnsiStyle): string {
  const mods = [style.bold ? '1' : '0'];
  if (style.italic) mods.push('3');
  if (baseSgr) mods.push(baseSgr);
  return `\x1b[${mods.join(';')}m`;
}

function renderAnsiInline(nodes: readonly DialogInline[], baseSgr: string, style: AnsiStyle): string {
  let out = '';
  for (const n of nodes) {
    if (n.kind === 'text') {
      out += n.text;
    } else if (n.kind === 'code') {
      out += `${ANSI_INLINE_CODE} ${n.text} ${ansiPrefix(baseSgr, style)}`;
    } else if (n.kind === 'strong') {
      const next: AnsiStyle = { ...style, bold: true };
      out += `${ansiPrefix(baseSgr, next)}${renderAnsiInline(n.children, baseSgr, next)}${ansiPrefix(baseSgr, style)}`;
    } else {
      const next: AnsiStyle = { ...style, italic: true };
      out += `${ansiPrefix(baseSgr, next)}${renderAnsiInline(n.children, baseSgr, next)}${ansiPrefix(baseSgr, style)}`;
    }
  }
  return out;
}

/**
 * Formats dialog Markdown as ANSI-styled terminal text, preserving speaker colour (`baseSgr`) across
 * multi-line continuations and stripping raw Markdown delimiters cleanly.
 */
export function formatDialogAnsi(raw: string, baseSgr: string): string {
  const blocks = parseDialogMarkdown(raw);
  if (blocks.length === 0) return '';
  const base: AnsiStyle = { bold: false, italic: false };
  const lead = ansiPrefix(baseSgr, base);
  const renderedBlocks = blocks.map((b) => {
    if (b.kind === 'paragraph') {
      return b.lines.map((line) => `${lead}${renderAnsiInline(line, baseSgr, base)}${ANSI_RESET}`).join('\n');
    }
    if (b.kind === 'list') {
      return b.items.map((item) => `${lead}  \u2022 ${renderAnsiInline(item, baseSgr, base)}${ANSI_RESET}`).join('\n');
    }
    return b.lines
      .map((line) => (line.length > 0 ? `  ${ANSI_BLOCK_CODE} ${line} ${ANSI_RESET}` : ''))
      .join('\n');
  });
  let out = '';
  for (let i = 0; i < renderedBlocks.length; i++) {
    if (i > 0) {
      const prev = blocks[i - 1]!;
      const cur = blocks[i]!;
      out += prev.kind === 'paragraph' && cur.kind === 'paragraph' ? '\n\n' : '\n';
    }
    out += renderedBlocks[i]!;
  }
  return out;
}
