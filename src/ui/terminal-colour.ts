import { formatDialogAnsi } from '../contracts/dialog-markdown.js';
import { AGENTS } from './tutorial.js';

const ERROR_LINE = /^(?:[\w./-]+: .*(?:no such file|permission denied|command not found|not a directory|is a directory|missing operand|invalid option|too many levels|not permitted|cannot |unknown|bad )|syntax error|usage: |-?bash: )/i;

type Rgb = [number, number, number];

/** One colour per speaker tag: the AI agents and Kiro share the card colours, the human developer is gold, Dad is teal. */
const SPEAKER_RGB: Record<string, Rgb> = {
  vibecoder: [255, 209, 102],
  clod: AGENTS.clod.rgb,
  gork: AGENTS.gork.rgb,
  codec: AGENTS.codec.rgb,
  antigravy: AGENTS.antigravy.rgb,
  kiro: AGENTS.kiro.rgb,
  advisor: AGENTS.kiro.rgb,
  old: [6, 214, 160],
  dad: [6, 214, 160],
};

const SPEAKER_TAG = /^\[([A-Z][A-Z.-]*)(?: [^\]]*)?\]/;
const FENCE_LINE_RX = /^\s*```/;
const SEPARATOR_RX = /^(?:===|---)/;

function isSocketBanner(line: string): boolean {
  return line.startsWith('\x1b[35m[ ') && line.endsWith(' ]\x1b[0m') && line.includes(' // ');
}

function matchSpeaker(line: string): { tag: string; rest: string; ink: string } | null {
  const tag = SPEAKER_TAG.exec(line);
  if (!tag) return null;
  const key = tag[1]!.toLowerCase().replace(/-/g, '').replace(/\.d$/, '');
  const rgb = SPEAKER_RGB[key];
  if (!rgb) return null;
  return {
    tag: tag[0],
    rest: line.slice(tag[0].length),
    ink: `38;2;${rgb[0]};${rgb[1]};${rgb[2]}`,
  };
}

function isStopLine(line: string, errs: ReadonlySet<string> | null): boolean {
  if (line.includes('\x1b')) return true;
  if (line.startsWith('[')) return true;
  if (SEPARATOR_RX.test(line.trim())) return true;
  return errs ? errs.has(line.trim()) : ERROR_LINE.test(line);
}

function nextNonEmptyStop(lines: readonly string[], from: number, errs: ReadonlySet<string> | null): boolean {
  for (let k = from; k < lines.length; k++) {
    const candidate = lines[k]!;
    if (!candidate.trim()) continue;
    return isStopLine(candidate, errs);
  }
  return true;
}

function collectDialogChunk(
  lines: readonly string[],
  startIdx: number,
  seed: string[],
  errs: ReadonlySet<string> | null,
): { chunk: string[]; nextIdx: number } {
  const chunk = [...seed];
  let inFence = seed.length > 0 && FENCE_LINE_RX.test(seed[0]!);
  let j = startIdx;
  while (j < lines.length) {
    const next = lines[j]!;
    if (!inFence) {
      if (!next.trim()) {
        if (nextNonEmptyStop(lines, j + 1, errs)) break;
      } else if (isStopLine(next, errs)) {
        break;
      }
    }
    chunk.push(next);
    if (FENCE_LINE_RX.test(next)) inFence = !inFence;
    j += 1;
  }
  return { chunk, nextIdx: j };
}

/**
 * Colour speaker lines (including multi-line Markdown dialogs, socket banners, and code blocks) in the speaker's colour
 * and error lines red (only lines with no ANSI of their own). With `stderr` (the session's error text) a line is red
 * when it is one of the stderr lines; without it, error-shaped lines are guessed.
 */
export function colourise(text: string, stderr?: string): string {
  const errs = stderr !== undefined ? new Set(stderr.split('\n').map((l) => l.trim()).filter(Boolean)) : null;
  const lines = text.split('\n');
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (isSocketBanner(line)) {
      out.push(line);
      const { chunk, nextIdx } = collectDialogChunk(lines, i + 1, [], errs);
      if (chunk.length > 0) {
        const body = formatDialogAnsi(chunk.join('\n'), '');
        if (body) out.push(body);
        i = nextIdx - 1;
      }
      continue;
    }
    if (!line || line.includes('\x1b')) {
      out.push(line);
      continue;
    }
    const spoken = matchSpeaker(line);
    if (spoken) {
      const { chunk, nextIdx } = collectDialogChunk(lines, i + 1, [spoken.rest.trimStart()], errs);
      const body = formatDialogAnsi(chunk.join('\n'), spoken.ink);
      out.push(body ? `\x1b[1;${spoken.ink}m${spoken.tag}\x1b[0m ${body}` : `\x1b[1;${spoken.ink}m${spoken.tag}\x1b[0m`);
      i = nextIdx - 1;
      continue;
    }
    const isErr = errs ? errs.has(line.trim()) : ERROR_LINE.test(line);
    out.push(isErr ? `\x1b[1;31m${line}\x1b[0m` : line);
  }

  return out.join('\n');
}
