import * as THREE from 'three';
import type { TerminalSessionSpec } from './spec-types.js';
import type { CinematicStage } from './stage.js';

const CANVAS_W = 320;
const CANVAS_H = 224;
const FONT = '900 15px "IBM Plex Mono", ui-monospace, monospace';
const TITLE_FONT = '900 14px "IBM Plex Mono", ui-monospace, monospace';
const SPINNERS = ['[=  ] RUN', '[== ] RUN', '[===] RUN', '[ ==] RUN'] as const;

/**
 * 3D monitor terminal canvas inside `CinematicStage.scene`, so its prompt, typed command,
 * output lines, and agent bay pass directly through the pixel-art and CRT post-shaders.
 */
export class TerminalScreen {
  readonly mesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private lastKey = '';

  constructor(
    stage: CinematicStage,
    at: THREE.Vector3,
    w: number,
    h: number,
    private readonly sessions: readonly TerminalSessionSpec[],
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d');
    this.texture = stage.own(new THREE.CanvasTexture(this.canvas));
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const geo = stage.own(new THREE.PlaneGeometry(w, h));
    const mat = stage.own(new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false }));
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.copy(at);
    // Camera sits on -z looking toward +z with +x = screen-left; 180° Y flip keeps left-to-right text un-mirrored.
    this.mesh.rotation.y = Math.PI;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    stage.scene.add(this.mesh);
  }

  update(t: number, relT: number, sessionIdx = 0, typeDur = 0.65, outputStep = 0.42): void {
    const ctx = this.ctx;
    if (!ctx || this.sessions.length === 0) return;
    const idx = Math.max(0, Math.min(this.sessions.length - 1, Math.floor(sessionIdx)));
    const ses = this.sessions[idx]!;
    const layout = ses.layout ?? 'agent-bay';
    const typeSpan = Math.max(0.05, typeDur);
    const typedN = Math.round(Math.min(1, Math.max(0, relT) / typeSpan) * ses.command.length);
    const outStep = Math.max(0.05, outputStep);
    const outLines = relT >= typeSpan ? Math.min(ses.output.length, Math.floor((relT - typeSpan) / outStep) + 1) : 0;
    const cursorOn = Math.floor(t * 3) % 2 === 0 ? 1 : 0;
    const spinIdx = Math.floor(t * 6) % SPINNERS.length;
    const key = `${idx}:${layout}:${typedN}:${outLines}:${cursorOn}:${spinIdx}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const accent = ses.accent ?? '#4cc9f0';
    drawWindowChrome(ctx, ses.title, accent, layout === 'chat');
    if (layout === 'chat') {
      drawChatBody(ctx, ses, accent, typedN, outLines, cursorOn, relT < typeSpan + 0.2, SPINNERS[spinIdx]!);
    } else {
      drawAgentBayBody(ctx, ses, accent, typedN, outLines, cursorOn, relT < typeSpan + 0.2, SPINNERS[spinIdx]!);
    }
    this.texture.needsUpdate = true;
  }
}

function drawWindowChrome(ctx: CanvasRenderingContext2D, title: string, accent: string, chatBadge: boolean): void {
  ctx.fillStyle = '#0b0e17';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = '#1b2133';
  ctx.fillRect(0, 0, CANVAS_W, 28);
  ctx.fillStyle = '#3a4675';
  ctx.fillRect(0, 27, CANVAS_W, 2);
  for (const [dx, col] of [[12, '#ef476f'], [24, '#ffd166'], [36, '#39ff88']] as const) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(dx, 14, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.font = TITLE_FONT;
  ctx.fillStyle = '#f4f1ea';
  ctx.fillText(title, 46, 19);
  if (chatBadge) {
    ctx.fillStyle = accent;
    ctx.fillRect(266, 5, 46, 18);
    ctx.font = '900 12px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = '#0b0e17';
    ctx.fillText('MCP', 277, 18);
  }
}

function drawPromptAndCursor(
  ctx: CanvasRenderingContext2D,
  ses: TerminalSessionSpec,
  typedN: number,
  cursorOn: number,
  showCursor: boolean,
  maxCursorX: number,
): void {
  ctx.font = FONT;
  ctx.fillStyle = '#39ff88';
  ctx.fillText(ses.prompt, 10, 52);
  const typed = ses.command.slice(0, typedN);
  ctx.fillStyle = '#fffbe8';
  ctx.fillText(typed, 10, 74);
  if (cursorOn && showCursor) {
    const cx = 12 + ctx.measureText(typed).width;
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(Math.min(maxCursorX, Math.round(cx)), 60, 9, 15);
  }
}

function drawAgentBayBody(
  ctx: CanvasRenderingContext2D,
  ses: TerminalSessionSpec,
  accent: string,
  typedN: number,
  outLines: number,
  cursorOn: number,
  showCursor: boolean,
  spinner: string,
): void {
  // Right agent bay framed cleanly behind the 3D agent actor
  ctx.fillStyle = '#12182b';
  ctx.fillRect(200, 34, 112, 180);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(200, 34, 112, 180);
  ctx.font = '900 12px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('LIVE', 240, 50);

  drawPromptAndCursor(ctx, ses, typedN, cursorOn, showCursor, 182);
  for (let i = 0; i < Math.min(3, outLines); i++) {
    ctx.fillStyle = i === Math.min(3, outLines) - 1 ? '#fffbe8' : accent;
    ctx.fillText(ses.output[i] ?? '', 10, 108 + i * 26);
  }
  ctx.font = TITLE_FONT;
  ctx.fillStyle = outLines > 0 ? '#ffd166' : '#8696c2';
  ctx.fillText(outLines > 0 ? spinner : '[...] TYPE', 10, 204);
  if (cursorOn && outLines > 0) {
    ctx.fillStyle = '#39ff88';
    ctx.fillRect(118, 191, 9, 15);
  }
}

function drawChatBody(
  ctx: CanvasRenderingContext2D,
  ses: TerminalSessionSpec,
  accent: string,
  typedN: number,
  outLines: number,
  cursorOn: number,
  showCursor: boolean,
  spinner: string,
): void {
  drawPromptAndCursor(ctx, ses, typedN, cursorOn, showCursor, 300);
  ctx.fillStyle = '#1f2842';
  ctx.fillRect(10, 84, CANVAS_W - 20, 2);

  const visible = Math.min(4, outLines);
  for (let i = 0; i < visible; i++) {
    const line = ses.output[i] ?? '';
    const isLatest = i === visible - 1;
    const isTag = line.startsWith('[') || line.startsWith('@');
    ctx.font = TITLE_FONT;
    ctx.fillStyle = isLatest ? '#fffbe8' : isTag ? accent : '#b9c6ea';
    ctx.fillText(line, 10, 106 + i * 22);
  }

  ctx.font = '900 13px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillStyle = outLines > 0 ? '#39ff88' : '#8696c2';
  ctx.fillText(outLines > 0 ? `${spinner}  PEER MESH` : '[...] DIAL MCP', 10, 206);
  if (cursorOn && outLines > 0) {
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(210, 194, 9, 14);
  }
}
