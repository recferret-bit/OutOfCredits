import * as THREE from 'three';
import type { TerminalSessionSpec } from './spec-types.js';
import type { CinematicStage } from './stage.js';

const CANVAS_W = 320;
const CANVAS_H = 224;
const CRISP_SCALE = 2;
const AGENT_FONT = '900 16px "IBM Plex Mono", ui-monospace, monospace';
const CHAT_CMD_FONT = '900 17px "IBM Plex Mono", ui-monospace, monospace';
const CHAT_OUT_FONT = '900 18px "IBM Plex Mono", ui-monospace, monospace';
const TITLE_FONT = '900 14px "IBM Plex Mono", ui-monospace, monospace';
const SPINNERS = ['[=  ] RUN', '[== ] RUN', '[===] RUN', '[ ==] RUN'] as const;

/**
 * 3D monitor terminal inside `CinematicStage`: `mesh` paints the opaque backdrop & agent bay in
 * `stage.scene` (receiving pixel-art + depth behind 3D bay agents), while `crispMesh` mirrors it in
 * `stage.crispScene` at 2x resolution after `pixelPass` so terminal text stays sharp under `crtPass`.
 */
export class TerminalScreen {
  readonly mesh: THREE.Mesh;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly crispCanvas: HTMLCanvasElement;
  private readonly crispCtx: CanvasRenderingContext2D | null;
  private readonly crispTexture: THREE.CanvasTexture;
  private readonly crispMesh: THREE.Mesh;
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

    this.crispCanvas = document.createElement('canvas');
    this.crispCanvas.width = CANVAS_W * CRISP_SCALE;
    this.crispCanvas.height = CANVAS_H * CRISP_SCALE;
    this.crispCtx = this.crispCanvas.getContext('2d');
    this.crispTexture = stage.own(new THREE.CanvasTexture(this.crispCanvas));
    this.crispTexture.magFilter = THREE.LinearFilter;
    this.crispTexture.minFilter = THREE.LinearFilter;
    this.crispTexture.generateMipmaps = false;
    this.crispTexture.colorSpace = THREE.NoColorSpace;
    const crispMat = stage.own(new THREE.MeshBasicMaterial({
      map: this.crispTexture,
      transparent: true,
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
    }));
    this.crispMesh = new THREE.Mesh(geo, crispMat);
    this.crispMesh.renderOrder = 1;
    stage.addCrispMirror(this.mesh, this.crispMesh);
  }

  update(t: number, relT: number, sessionIdx = 0, typeDur = 0.65, outputStep = 0.42): void {
    const ctx = this.ctx;
    const crispCtx = this.crispCtx;
    if (!ctx || !crispCtx || this.sessions.length === 0) return;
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
    const isChat = layout === 'chat';
    drawBaseBackdrop(ctx, isChat, accent);
    this.texture.needsUpdate = true;

    crispCtx.clearRect(0, 0, this.crispCanvas.width, this.crispCanvas.height);
    crispCtx.save();
    crispCtx.scale(CRISP_SCALE, CRISP_SCALE);
    drawWindowChrome(crispCtx, ses.title, accent, isChat);
    drawScreenBody(crispCtx, ses, accent, typedN, outLines, cursorOn, relT < typeSpan + 0.2, SPINNERS[spinIdx]!, isChat);
    crispCtx.restore();
    this.crispTexture.needsUpdate = true;
  }
}

function drawBaseBackdrop(ctx: CanvasRenderingContext2D, isChat: boolean, accent: string): void {
  ctx.fillStyle = '#0b0e17';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = '#1b2133';
  ctx.fillRect(0, 0, CANVAS_W, 28);
  if (!isChat) {
    ctx.fillStyle = '#12182b';
    ctx.fillRect(200, 34, 112, 180);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(200, 34, 112, 180);
  }
}

function drawWindowChrome(ctx: CanvasRenderingContext2D, title: string, accent: string, isChat: boolean): void {
  ctx.fillStyle = '#0b0e17';
  if (isChat) ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  else ctx.fillRect(0, 29, 196, CANVAS_H - 29);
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
  ctx.fillText(title, 46, 19, isChat ? 212 : 264);
  if (isChat) {
    ctx.fillStyle = accent;
    ctx.fillRect(266, 5, 46, 18);
    ctx.font = '900 12px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = '#0b0e17';
    ctx.fillText('MCP', 277, 18);
  }
}

function drawScreenBody(
  ctx: CanvasRenderingContext2D,
  ses: TerminalSessionSpec,
  accent: string,
  typedN: number,
  outLines: number,
  cursorOn: number,
  showCursor: boolean,
  spinner: string,
  isChat: boolean,
): void {
  const maxTextW = isChat ? CANVAS_W - 20 : 182;
  if (!isChat) {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(200, 34, 112, 180);
    ctx.font = '900 12px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('LIVE', 240, 48);
  }

  ctx.font = AGENT_FONT;
  ctx.fillStyle = '#39ff88';
  ctx.fillText(ses.prompt, 10, isChat ? 48 : 52, maxTextW);

  const typed = ses.command.slice(0, typedN);
  ctx.font = isChat ? CHAT_CMD_FONT : AGENT_FONT;
  ctx.fillStyle = '#fffbe8';
  ctx.fillText(typed, 10, isChat ? 70 : 74, maxTextW);
  if (cursorOn && showCursor) {
    const cx = 12 + Math.min(maxTextW, ctx.measureText(typed).width);
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(Math.min(isChat ? 300 : 182, Math.round(cx)), isChat ? 55 : 60, isChat ? 10 : 9, isChat ? 17 : 15);
  }

  if (isChat) {
    ctx.fillStyle = '#1f2842';
    ctx.fillRect(10, 80, CANVAS_W - 20, 2);
  }

  const cap = isChat ? 4 : 3;
  const visible = Math.min(cap, outLines);
  ctx.font = isChat ? CHAT_OUT_FONT : AGENT_FONT;
  for (let i = 0; i < visible; i++) {
    const line = ses.output[i] ?? '';
    const isLatest = i === visible - 1;
    const isTag = isChat && (line.startsWith('[') || line.startsWith('@'));
    ctx.fillStyle = isLatest ? '#fffbe8' : isTag ? accent : isChat ? '#c8d6f7' : accent;
    ctx.fillText(line, 10, (isChat ? 106 : 108) + i * 26, maxTextW);
  }

  ctx.font = TITLE_FONT;
  ctx.fillStyle = outLines > 0 ? (isChat ? '#39ff88' : '#ffd166') : '#8696c2';
  const status = outLines > 0 ? (isChat ? `${spinner}  MCP MESH` : spinner) : isChat ? '[...] DIAL MCP' : '[...] TYPE';
  ctx.fillText(status, 10, isChat ? 212 : 204, maxTextW);
  if (cursorOn && outLines > 0) {
    const statusCursorX = Math.min(CANVAS_W - 20, Math.round(16 + ctx.measureText(status).width));
    ctx.fillStyle = isChat ? '#ffd166' : '#39ff88';
    ctx.fillRect(statusCursorX, isChat ? 199 : 191, isChat ? 10 : 9, 15);
  }
}
