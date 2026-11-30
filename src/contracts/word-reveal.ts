/**
 * Shared, layer-safe Markdown-aware word-by-word dialog reveal primitive (`src/ui` + `src/renderer`).
 * Pre-mounts full semantic DOM from frame 0 with hidden tokens/containers so boxes and balloon tails never reflow.
 */
import {
  dialogPlainText,
  parseDialogMarkdown,
  type DialogBlock,
  type DialogInline,
} from './dialog-markdown.js';
import { el } from './dom.js';

/** Default ms elapsed per revealed word/code step (~8.3 steps/s). */
export const WORD_REVEAL_STEP_MS = 120;
/** Minimum reading hold kept after the final step appears on gameplay-duration lines. */
export const MIN_POST_REVEAL_HOLD_MS = 900;

export interface WordRevealPlan {
  readonly stepMs: number;
  readonly holdMs: number;
  readonly revealMs: number;
}

export interface WordRevealHandle {
  readonly wordCount: number;
  showWords(count: number): void;
  atMs(elapsedMs: number, stepMs: number): void;
  showAll(): void;
}

/** Computes progressive reveal cadence and total hold duration for a step count and authored hold budget. */
export function planWordReveal(
  wordCount: number,
  holdMs: number,
  opts: { instant?: boolean; maxHoldMs?: number } = {},
): WordRevealPlan {
  const safeHold = Math.max(0, holdMs);
  if (opts.instant || wordCount <= 1 || safeHold === 0) {
    return { stepMs: 0, holdMs: safeHold, revealMs: 0 };
  }
  const gaps = wordCount - 1;
  if (safeHold < 1000) {
    const stepMs = Math.min(WORD_REVEAL_STEP_MS, Math.max(10, Math.floor((safeHold * 0.6) / gaps)));
    return { stepMs, holdMs: safeHold, revealMs: gaps * stepMs };
  }
  let stepMs = WORD_REVEAL_STEP_MS;
  if (opts.maxHoldMs !== undefined && opts.maxHoldMs > MIN_POST_REVEAL_HOLD_MS) {
    const maxReveal = opts.maxHoldMs - MIN_POST_REVEAL_HOLD_MS;
    if (gaps * stepMs > maxReveal) {
      stepMs = Math.max(12, Math.floor(maxReveal / gaps));
    }
  }
  const revealMs = gaps * stepMs;
  const minTotal = revealMs + MIN_POST_REVEAL_HOLD_MS;
  const totalHold = opts.maxHoldMs !== undefined
    ? Math.min(opts.maxHoldMs, Math.max(safeHold, minTotal))
    : Math.max(safeHold, minTotal);
  return { stepMs, holdMs: totalHold, revealMs };
}

/** Checks OS `prefers-reduced-motion: reduce` safely in both browser and headless Node environments. */
export function isReducedMotionPreferred(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? Boolean(window.matchMedia('(prefers-reduced-motion: reduce)')?.matches)
    : false;
}

interface RevealGate {
  el: HTMLElement;
  atStep: number;
}

function countInlineSteps(nodes: readonly DialogInline[]): number {
  let total = 0;
  for (const node of nodes) {
    if (node.kind === 'text') {
      const words = node.text.match(/\S+/g);
      if (words) total += words.length;
    } else if (node.kind === 'code') {
      total += 1;
    } else {
      total += countInlineSteps(node.children);
    }
  }
  return total;
}

/** Counts exact reveal steps (prose words, atomic inline code chips, fenced code lines) for pure headless pacing. */
export function countRevealSteps(text: string): number {
  let total = 0;
  for (const b of parseDialogMarkdown(text)) {
    if (b.kind === 'paragraph') {
      for (const line of b.lines) total += countInlineSteps(line);
    } else if (b.kind === 'list') {
      for (const item of b.items) total += countInlineSteps(item);
    } else {
      total += b.lines.length;
    }
  }
  return total;
}

function makeTextSpan(cls: string, text: string): HTMLElement {
  const node = el('span', cls);
  node.textContent = text;
  return node;
}

function appendInlineNodes(parent: HTMLElement, nodes: readonly DialogInline[], steps: HTMLElement[]): void {
  for (const node of nodes) {
    if (node.kind === 'text') {
      for (const m of node.text.matchAll(/\s+|\S+/g)) {
        const part = m[0];
        if (/^\s+$/.test(part)) {
          parent.append(makeTextSpan('wr-sp', part));
        } else {
          const tok = makeTextSpan('wr-tok', part);
          steps.push(tok);
          parent.append(tok);
        }
      }
    } else if (node.kind === 'code') {
      const code = el('code', 'md-code wr-tok');
      code.textContent = node.text;
      steps.push(code);
      parent.append(code);
    } else if (node.kind === 'strong') {
      const strong = el('strong', 'md-strong');
      appendInlineNodes(strong, node.children, steps);
      parent.append(strong);
    } else {
      const em = el('em', 'md-em');
      appendInlineNodes(em, node.children, steps);
      parent.append(em);
    }
  }
}

function buildBlockNode(block: DialogBlock, steps: HTMLElement[], gates: RevealGate[]): HTMLElement {
  if (block.kind === 'paragraph') {
    const p = el('p', 'md-p');
    block.lines.forEach((line, idx) => {
      if (idx > 0) p.append(el('br', ''));
      appendInlineNodes(p, line, steps);
    });
    return p;
  }
  if (block.kind === 'list') {
    const ul = el('ul', 'md-list');
    for (const item of block.items) {
      const startStep = steps.length + 1;
      const li = el('li', 'md-li');
      appendInlineNodes(li, item, steps);
      if (steps.length >= startStep) gates.push({ el: li, atStep: startStep });
      ul.append(li);
    }
    return ul;
  }
  const startStep = steps.length + 1;
  const pre = el('pre', 'md-pre');
  if (block.lang) pre.dataset.lang = block.lang;
  const code = el('code', 'md-code-block');
  for (const line of block.lines) {
    const lineEl = makeTextSpan('md-code-line wr-tok', line.length > 0 ? line : '\u00A0');
    steps.push(lineEl);
    code.append(lineEl);
  }
  pre.append(code);
  if (steps.length >= startStep) gates.push({ el: pre, atStep: startStep });
  return pre;
}

function setTokenVisible(node: HTMLElement, visible: boolean): void {
  node.style.visibility = visible ? '' : 'hidden';
  if (visible) {
    node.classList.add('wr-shown');
    node.classList.remove('wr-ghost');
    if (typeof node.removeAttribute === 'function') node.removeAttribute('aria-hidden');
    else node.setAttribute('aria-hidden', 'false');
  } else {
    node.classList.add('wr-ghost');
    node.classList.remove('wr-shown');
    node.setAttribute('aria-hidden', 'true');
  }
}

/**
 * Mounts pre-sized semantic Markdown DOM inside `host` with per-step visibility toggles so container
 * geometry never jumps as words, atomic inline code chips, and fenced code lines reveal.
 */
export function mountWordReveal(host: HTMLElement, text: string): WordRevealHandle {
  const blocks = parseDialogMarkdown(text);
  const steps: HTMLElement[] = [];
  const gates: RevealGate[] = [];
  const blockEls = blocks.map((b) => buildBlockNode(b, steps, gates));

  host.textContent = dialogPlainText(blocks);
  host.replaceChildren(...blockEls);

  let lastCount = -1;
  const showWords = (count: number): void => {
    const n = Math.max(0, Math.min(steps.length, Math.floor(count)));
    if (n === lastCount) return;
    lastCount = n;
    for (let i = 0; i < steps.length; i++) {
      setTokenVisible(steps[i]!, i < n);
    }
    for (const g of gates) {
      const visible = n >= g.atStep;
      g.el.style.visibility = visible ? '' : 'hidden';
      if (visible) g.el.classList.remove('wr-pending');
      else g.el.classList.add('wr-pending');
    }
  };
  showWords(0);

  return {
    wordCount: steps.length,
    showWords,
    atMs(elapsedMs: number, stepMs: number): void {
      if (!Number.isFinite(elapsedMs) || stepMs <= 0) {
        showWords(steps.length);
        return;
      }
      showWords(1 + Math.floor(Math.max(0, elapsedMs) / stepMs));
    },
    showAll(): void {
      showWords(steps.length);
    },
  };
}
