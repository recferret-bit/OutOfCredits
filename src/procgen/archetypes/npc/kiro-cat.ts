/**
 * `npc.kiro_cat`: the Vibecoder's real-world white cat named Kiro.
 * Stands on four paws facing screen-left (+x) in 3/4 profile with upright pointed ears,
 * expressive ink eyes, pink-copper nose, whiskers, orange collar & gold bell, and a swishing tail.
 */
import { hashSeed, makeRng } from '../../core/rng.js';
import type { AnimTag, ModelSpec, PartSpec, Vec2, Vec3 } from '../../core/types.js';
import {
  kitDisc, kitPlate, outlineEllipse, outlineRoundRect, outlineStroke,
} from '../../kit/greebles.js';

export function buildKiroCat(seed: number): ModelSpec {
  const rng = makeRng(hashSeed('npc.kiro_cat', seed));
  const tailSpeed = rng.range(0.95, 1.2);

  const breath: AnimTag = { type: 'breathe', speed: 0.45, amp: 0.04, pivot: [-0.03, 0.22, 0] };
  const nod: AnimTag = { type: 'bob', axis: 'y', speed: 0.45, amp: 0.012, phase: 0.1 };
  const tailSwing: AnimTag = { type: 'swing', axis: 'z', speed: tailSpeed, amp: 0.24, pivot: [-0.21, 0.31, 0] };

  const leg = (name: string, x: number, z: number, phase: number): PartSpec =>
    kitPlate(name, outlineRoundRect(0.088, 0.21, 0.034, 2), 0.095, 'paper', [x, 0.115, z], {
      bevel: 0.01,
      anim: { type: 'legWalk', axis: 'x', amp: 0.42, phase, pivot: [x, 0.21, z] },
    });

  const earOuterL: Vec2[] = [[-0.075, -0.02], [0.075, -0.02], [0.02, 0.17]];
  const earOuterR: Vec2[] = [[-0.075, -0.02], [0.075, -0.02], [-0.02, 0.17]];
  const earInnerL: Vec2[] = [[-0.038, 0], [0.038, 0], [0.01, 0.095]];
  const earInnerR: Vec2[] = [[-0.038, 0], [0.038, 0], [-0.01, 0.095]];
  const noseTri: Vec2[] = [[-0.026, 0.016], [0.026, 0.016], [0, -0.02]];
  const tailPath: Vec2[] = [[-0.21, 0.31], [-0.34, 0.39], [-0.4, 0.54], [-0.33, 0.67]];
  const collarPoly: Vec2[] = [
    [-0.072, 0.004], [-0.062, 0.014], [-0.03, 0.011], [0.005, 0.007],
    [0.04, 0.009], [0.085, 0.014], [0.12, 0.016], [0.132, 0.005],
    [0.128, -0.008], [0.11, -0.017], [0.07, -0.022], [0.01, -0.025],
    [-0.03, -0.022], [-0.056, -0.016], [-0.068, -0.007],
  ];

  const parts: PartSpec[] = [
    // Four paws/legs grounded at y = 0 (back legs behind body z, front legs toward camera).
    leg('leg.br', -0.2, 0.04, 0),
    leg('leg.fr', 0.06, 0.04, 0.5),
    leg('leg.bl', -0.14, -0.045, 0.5),
    leg('leg.fl', 0.14, -0.045, 0),

    // Swishing fluffy white tail.
    kitPlate('tail', outlineStroke(tailPath, 0.09), 0.1, 'paper', [0, 0, 0.02], { bevel: 0.01, anim: tailSwing }),

    // Plump white cat body + chest ruff.
    kitPlate('body', outlineRoundRect(0.46, 0.24, 0.1, 3), 0.22, 'paper', [-0.03, 0.29, 0], { bevel: 0.02, anim: breath }),
    kitPlate('chest', outlineEllipse(0.13, 0.125, 12), 0.17, 'paper', [0.16, 0.31, -0.025], { bevel: 0.012, anim: breath }),

    // Orange hoodie-matched collar + shiny gold bell.
    kitPlate('collar', collarPoly, 0.275, 'hoodie', [0.172, 0.348, -0.025], {
      bevel: 0.008,
      anim: nod,
    }),
    kitDisc('collar.bell', 0.04, 0.055, 'gold', [0.2, 0.306, -0.175], { sides: 10, anim: nod }),

    // Rounded head + pointed ears.
    kitPlate('ear.l', earOuterL, 0.085, 'paper', [0.29, 0.67, -0.035], { anim: nod }),
    kitPlate('ear.r', earOuterR, 0.085, 'paper', [0.12, 0.67, -0.035], { anim: nod }),
    kitPlate('ear_inner.l', earInnerL, 0.022, 'copper', [0.29, 0.69, -0.086], { outline: false, anim: nod }),
    kitPlate('ear_inner.r', earInnerR, 0.022, 'copper', [0.12, 0.69, -0.086], { outline: false, anim: nod }),
    kitPlate('head', outlineEllipse(0.195, 0.175, 16), 0.24, 'paper', [0.21, 0.53, -0.03], { bevel: 0.018, anim: nod }),

    // Expressive face on the -z side (head front face sits at z = -0.168).
    kitPlate('eye.l', outlineEllipse(0.028, 0.044, 10), 0.024, 'ink', [0.3, 0.555, -0.168], { outline: false, anim: nod }),
    kitPlate('eye.r', outlineEllipse(0.028, 0.044, 10), 0.024, 'ink', [0.165, 0.555, -0.168], { outline: false, anim: nod }),
    kitPlate('nose', noseTri, 0.024, 'copper', [0.245, 0.505, -0.17], { outline: false, anim: nod }),
    kitPlate('mouth', outlineStroke([[-0.042, 0.01], [0, -0.012], [0.042, 0.01]], 0.018), 0.02, 'ink', [0.245, 0.468, -0.168], {
      outline: false,
      anim: nod,
    }),
    kitPlate('whisker.l', outlineStroke([[0.01, 0.008], [0.09, 0.022]], 0.015), 0.018, 'ink', [0.31, 0.495, -0.165], {
      outline: false,
      anim: nod,
    }),
    kitPlate('whisker.r', outlineStroke([[-0.01, 0.008], [-0.09, 0.022]], 0.015), 0.018, 'ink', [0.18, 0.495, -0.165], {
      outline: false,
      anim: nod,
    }),
  ];

  const sockets: Record<string, Vec3> = {
    bubble: [0.21, 0.88, 0],
    label: [0.1, 0.9, 0],
    eye: [0.235, 0.555, -0.185],
    fx: [0.05, 0.35, -0.2],
  };

  return {
    id: 'npc.kiro_cat',
    category: 'npc',
    label: 'Kiro (White Cat)',
    tags: ['real-world'],
    parts,
    sockets,
  };
}
