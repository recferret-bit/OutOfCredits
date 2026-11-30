import * as THREE from 'three';
import { ZONES } from '../procgen/core/palette.js';
import { createMatrixTextMaterial, updateMatrixTextUniforms } from '../shaders/matrix-text.js';
import type { PanelLetter } from './spec-types.js';
import { hash, type CinematicStage, type Shot } from './stage.js';

type MatrixBannerSpec = Extract<PanelLetter, { kind: 'matrix_banner' }>;

const MASK_W = 1024;
const MASK_H = 256;
const DEFAULT_DECODE_DUR = 0.8;
const FONT_STACK = '"Chakra Petch", "Arial Narrow", system-ui, sans-serif';
/** ASCII/code glyphs guaranteed present in bundled Chakra Petch / IBM Plex Mono (zero tofu boxes). */
const MATRIX_GLYPHS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ#$%&*@+=<>/?![]';
const NARROW_GLYPHS = '.:;!|1\'';
const NARROW_CHARS = new Set(['.', ':', ';', '!', ',', '\'', '|', 'I']);

const MATRIX_PALETTE = {
  ink: ZONES.ink.color,
  deep: ZONES.matrixDark.color,
  mid: ZONES.matrixBright.color,
  bright: ZONES.phosphor.color,
  glow: ZONES.matrixGlow.color,
  head: ZONES.glass.color,
} as const;

/**
 * Deterministic left-to-right Matrix glyph decode over `progress` in `[0, 1]` at stepped `tick`.
 * Always returns a string of the exact same length as `target` so fixed character slots never jitter.
 */
export function decodeMatrixText(target: string, progress: number, tick: number): string {
  const upper = target.toUpperCase();
  if (progress >= 1) return upper;
  const len = upper.length;
  if (len === 0) return '';
  let out = '';
  for (let i = 0; i < len; i++) {
    const ch = upper[i]!;
    if (ch === ' ') {
      out += ' ';
      continue;
    }
    const start = (i / Math.max(1, len)) * 0.35;
    const lock = 0.25 + (i / Math.max(1, len)) * 0.75;
    if (progress < start) {
      out += ' ';
    } else if (progress < lock) {
      const pool = NARROW_CHARS.has(ch) ? NARROW_GLYPHS : MATRIX_GLYPHS;
      const idx = Math.floor(hash(i * 19.3 + tick * 7.1 + 0.37) * pool.length);
      out += pool[idx] ?? '0';
    } else {
      out += ch;
    }
  }
  return out;
}

/** Resolve decode progress `[0, 1]` from elapsed seconds since `at` and optional `decodeDur`. */
export function matrixRevealProgress(elapsedSec: number, decodeDur?: number): number {
  const dur = decodeDur ?? DEFAULT_DECODE_DUR;
  if (dur <= 1e-6) return 1;
  return Math.min(1, Math.max(0, elapsedSec / dur));
}

function measureFixedSlots(
  ctx: CanvasRenderingContext2D,
  upper: string,
  vw: number,
  vh: number,
): { fontPx: number; centers: number[]; widths: number[] } {
  ctx.font = `900 100px ${FONT_STACK}`;
  const refW = Math.max(1, ctx.measureText(upper).width);
  const fitW = (vw * 0.93 * 100) / refW;
  const fitH = vh * 0.82;
  const fontPx = Math.max(14, Math.min(fitW, fitH));
  ctx.font = `900 ${fontPx}px ${FONT_STACK}`;
  const totalW = ctx.measureText(upper).width;
  const leftX = (vw - totalW) * 0.5;
  const centers: number[] = [];
  const widths: number[] = [];
  for (let i = 0; i < upper.length; i++) {
    const prefixW = i > 0 ? ctx.measureText(upper.slice(0, i)).width : 0;
    const charW = ctx.measureText(upper[i]!).width;
    centers.push(leftX + prefixW + charW * 0.5);
    widths.push(Math.max(4, charW));
  }
  return { fontPx, centers, widths };
}

function paintChannelMask(
  ctx: CanvasRenderingContext2D,
  upper: string,
  displayText: string,
  aspect: number,
): { vw: number; vh: number } {
  const vw = MASK_W;
  const vh = MASK_W / Math.max(0.5, aspect);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, MASK_W, MASK_H);
  ctx.save();
  ctx.scale(MASK_W / vw, MASK_H / vh);
  const { fontPx, centers, widths } = measureFixedSlots(ctx, upper, vw, vh);
  ctx.font = `900 ${fontPx}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  const cy = vh * 0.50;
  const strokeW = Math.max(4, fontPx * 0.18);
  const shDx = Math.max(3, fontPx * 0.068);
  const shDy = Math.max(3, fontPx * 0.078);

  const drawPass = (mode: 'fill' | 'stroke', color: string, ox: number, oy: number, lineW = 0): void => {
    if (mode === 'stroke') {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineW;
    } else {
      ctx.fillStyle = color;
    }
    for (let i = 0; i < displayText.length; i++) {
      const ch = displayText[i]!;
      if (ch === ' ') continue;
      const cx = centers[i] ?? vw * 0.5;
      const maxW = (widths[i] ?? fontPx) * 1.06;
      if (mode === 'stroke') ctx.strokeText(ch, cx + ox, cy + oy, maxW);
      else ctx.fillText(ch, cx + ox, cy + oy, maxW);
    }
  };

  // Channel-packed RGBA mask: B = drop shadow, G = comic ink outline, R = Matrix-rain interior fill.
  drawPass('stroke', '#0000ff', shDx, shDy, strokeW);
  drawPass('fill', '#0000ff', shDx, shDy);
  drawPass('stroke', '#00ff00', 0, 0, strokeW);
  drawPass('fill', '#ff0000', 0, 0);
  ctx.restore();
  return { vw, vh };
}

/**
 * Crisp WebGL Matrix-rain banner rendered in `CinematicStage.crispScene` (post-pixel, pre-CRT).
 * Reuses the existing stage WebGL context with zero extra contexts and zero 2D redraws once decoded.
 */
export class MatrixBanner {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly upper: string;
  private lastKey = '';
  private lastVw = MASK_W;
  private lastVh = MASK_H;

  constructor(
    stage: CinematicStage,
    private readonly spec: MatrixBannerSpec,
    private readonly at: number,
    private readonly until: number,
  ) {
    this.upper = spec.text.toUpperCase();
    this.canvas = document.createElement('canvas');
    this.canvas.width = MASK_W;
    this.canvas.height = MASK_H;
    this.ctx = this.canvas.getContext('2d');
    this.texture = stage.own(new THREE.CanvasTexture(this.canvas));
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.material = stage.own(createMatrixTextMaterial(this.texture, MATRIX_PALETTE));
    const geo = stage.own(new THREE.PlaneGeometry(1, 1));
    this.mesh = new THREE.Mesh(geo, this.material);
    // Camera sits on -z looking toward +z with +x = screen-left; 180° Y flip keeps UV left-to-right.
    this.mesh.rotation.y = Math.PI;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;
    stage.crispScene.add(this.mesh);
  }

  /** Sync visibility, decoded mask, uniforms, and camera-frustum placement for frame `t`. */
  update(t: number, frustum: Shot, panelW: number, panelH: number, panelActive: boolean): boolean {
    const on = panelActive && t >= this.at && t < this.until;
    this.mesh.visible = on;
    if (!on) return false;

    const bw = Math.max(32, panelW * this.spec.w);
    const bh = Math.max(16, panelH * this.spec.h);
    const aspect = bw / bh;
    const progress = matrixRevealProgress(t - this.at, this.spec.decodeDur);
    const tick = Math.floor(t * 12);
    const displayText = decodeMatrixText(this.upper, progress, tick);
    const fontsReady = typeof document !== 'undefined' && document.fonts?.status === 'loaded' ? 1 : 0;
    const aspectBucket = Math.round(aspect * 20);
    const key = `${displayText}|${aspectBucket}|${fontsReady}`;
    if (key !== this.lastKey && this.ctx) {
      this.lastKey = key;
      const dims = paintChannelMask(this.ctx, this.upper, displayText, aspect);
      this.lastVw = dims.vw;
      this.lastVh = dims.vh;
      this.texture.needsUpdate = true;
    }

    const worldX = frustum.x + (0.5 - this.spec.x) * frustum.w;
    const worldY = frustum.y + (0.5 - this.spec.y) * frustum.h;
    this.mesh.position.set(worldX, worldY, -2);
    this.mesh.scale.set(this.spec.w * frustum.w, this.spec.h * frustum.h, 1);
    updateMatrixTextUniforms(this.material, t, aspect, progress, this.lastVw, this.lastVh);
    return true;
  }
}
