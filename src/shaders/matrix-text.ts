import * as THREE from 'three';

/**
 * Palette colors (0xRRGGBB) supplied from `ZONES` in `src/procgen/core/palette.ts`.
 * Converted directly to sRGB 0..1 vectors because `CinematicStage.crispPass` renders
 * after `OutputPass` into the sRGB display buffer (just before `crtPass`).
 */
export interface MatrixTextPalette {
  ink: number;
  deep: number;
  mid: number;
  bright: number;
  glow: number;
  head: number;
}

function srgbVec3(hex: number): THREE.Vector3 {
  return new THREE.Vector3(((hex >> 16) & 0xff) / 255, ((hex >> 8) & 0xff) / 255, (hex & 0xff) / 255);
}

const MATRIX_TEXT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const MATRIX_TEXT_FRAG = /* glsl */ `
uniform sampler2D uMask;
uniform vec2 uTexel;
uniform float uTime;
uniform float uReveal;
uniform float uAspect;
uniform float uCols;
uniform vec3 uInk;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uBright;
uniform vec3 uGlow;
uniform vec3 uHead;
varying vec2 vUv;

float mtHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float mtGlyph(vec2 cellUv, float col, float row, float glyphTick) {
  float inBox = step(0.11, cellUv.x) * step(cellUv.x, 0.89) * step(0.09, cellUv.y) * step(cellUv.y, 0.91);
  vec2 px = floor(vec2((cellUv.x - 0.11) / 0.78, (cellUv.y - 0.09) / 0.82) * 5.0);
  float hStroke = step(0.46, mtHash(vec2(col * 7.0 + px.y, row * 13.0 + glyphTick)));
  float vStroke = step(0.50, mtHash(vec2(col * 11.0 + px.x, row * 5.0 + glyphTick + 3.1)));
  float coreH = hStroke * step(abs(px.x - 2.0), 1.6);
  float coreV = vStroke * step(abs(px.y - 2.0), 1.6);
  float corner = step(0.76, mtHash(vec2(col * 3.0 + px.x, row * 17.0 + px.y + glyphTick)));
  return inBox * step(0.5, max(max(coreH, coreV), corner));
}

void main() {
  vec4 mask = texture2D(uMask, vUv);
  if (mask.a < 0.01) discard;

  float fill = mask.r;
  float outline = mask.g;
  float shadow = mask.b;

  // Stepped 12 fps comic-on-twos Matrix cadence.
  float tick = floor(uTime * 12.0);
  float rows = max(8.0, floor(uCols / max(uAspect, 1.0) * 0.78));
  vec2 gridPos = vec2(vUv.x * uCols, (1.0 - vUv.y) * rows);
  vec2 cellId = floor(gridPos);
  vec2 cellUv = fract(gridPos);

  float colRnd = mtHash(vec2(cellId.x, 3.17));
  float speed = 0.62 + colRnd * 1.08;
  float phase = mtHash(vec2(cellId.x, 11.73));
  float rowFrac = (cellId.y + 0.5) / rows;
  float headA = fract(phase + tick * speed * 0.082);
  float headB = fract(phase + 0.52 + tick * (speed * 0.74) * 0.082);
  float trail = min(fract(headA - rowFrac), fract(headB - rowFrac) + 0.14);

  float glyphTick = floor(tick * 0.5 + colRnd * 19.0);
  float glyph = mtGlyph(cellUv, cellId.x, cellId.y, glyphTick);

  // Stepped cel bands inside the letter body using palette uniforms only.
  float isHead = step(trail, 0.13);
  float isBright = step(trail, 0.34);
  float isMid = step(trail, 0.62);
  float isTail = step(trail, 0.86);

  vec3 streamCol = uDeep * 0.65;
  streamCol = mix(streamCol, uDeep, isTail);
  streamCol = mix(streamCol, uMid, isMid);
  streamCol = mix(streamCol, uBright, isBright);
  streamCol = mix(streamCol, uHead, isHead);

  vec3 bgCell = mix(uDeep * 0.52, uDeep * 0.95, isMid);
  vec3 letterCol = mix(bgCell, streamCol, glyph);
  letterCol = mix(letterCol, uHead, isHead * glyph);

  // Crisp 1-2 texel inner phosphor rim so giant letters stay sharp on any frame.
  float nL = texture2D(uMask, vUv - vec2(uTexel.x, 0.0)).r;
  float nR = texture2D(uMask, vUv + vec2(uTexel.x, 0.0)).r;
  float nD = texture2D(uMask, vUv - vec2(0.0, uTexel.y)).r;
  float nU = texture2D(uMask, vUv + vec2(0.0, uTexel.y)).r;
  float eroded = min(min(nL, nR), min(nD, nU));
  float innerRim = clamp(fill - eroded, 0.0, 1.0);
  letterCol = mix(letterCol, uGlow, innerRim * 0.92);

  // Decode-in frontier pulse while characters are still locking in left-to-right.
  float decoding = step(uReveal, 0.999);
  float frontDist = abs(vUv.x - uReveal);
  float frontier = decoding * step(frontDist, 0.032);
  letterCol = mix(letterCol, mix(uBright, uHead, glyph), frontier * 0.85);

  vec3 frameCol = mix(uInk * 0.75, uInk, clamp(outline / max(outline + shadow, 0.001), 0.0, 1.0));
  vec3 col = mix(frameCol, letterCol, fill);
  gl_FragColor = vec4(col, mask.a);
}`;

/**
 * Crisp post-pixel GLSL Matrix-rain text material for `CinematicStage.crispScene`.
 * Clips stepped 12 fps phosphor-green falling code rain inside a channel-packed RGBA letter mask.
 */
export function createMatrixTextMaterial(
  mask: THREE.Texture,
  palette: MatrixTextPalette,
  cols = 124,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMask: { value: mask },
      uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 192) },
      uTime: { value: 0 },
      uReveal: { value: 1 },
      uAspect: { value: 5.5 },
      uCols: { value: cols },
      uInk: { value: srgbVec3(palette.ink) },
      uDeep: { value: srgbVec3(palette.deep) },
      uMid: { value: srgbVec3(palette.mid) },
      uBright: { value: srgbVec3(palette.bright) },
      uGlow: { value: srgbVec3(palette.glow) },
      uHead: { value: srgbVec3(palette.head) },
    },
    vertexShader: MATRIX_TEXT_VERT,
    fragmentShader: MATRIX_TEXT_FRAG,
    transparent: true,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
  });
}

/** Update per-frame Matrix text uniforms without allocating. */
export function updateMatrixTextUniforms(
  mat: THREE.ShaderMaterial,
  time: number,
  aspect: number,
  reveal: number,
  texW: number,
  texH: number,
): void {
  mat.uniforms.uTime!.value = time;
  mat.uniforms.uAspect!.value = Math.max(0.5, aspect);
  mat.uniforms.uReveal!.value = Math.min(1, Math.max(0, reveal));
  (mat.uniforms.uTexel!.value as THREE.Vector2).set(1.5 / Math.max(1, texW), 1.5 / Math.max(1, texH));
}
