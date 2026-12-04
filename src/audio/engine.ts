import { playBed, type BedHandle } from './bed-loop.js';
import { musicAsset, musicLoops, sampleUrl, type MusicId, type SfxId } from './catalog.js';
import {
  CROSSFADE_LOOPS,
  KEY_GAINS,
  KEY_RATES,
  KEY_VARIANTS,
  LOOP_ACCENTS,
  LOOP_GAINS,
  SFX_TRIM,
  SPEECH_SFX,
  TAUNT_VARIANTS,
  THROTTLED_TYPING_SFX,
  TYPING_SFX,
} from './config.js';
import { startLoopAccents, type AccentHandle } from './loop-accents.js';
import { LOOP_TAKES, pickTake } from './loop-takes.js';
import { SOUND_SOURCES, TYPING_MIN_INTERVAL_MS, TYPING_SOUND_SOURCES } from './limits.js';
import { attachTabFocus } from './tab-focus.js';
import { pickCappedSlot } from './voices.js';

export interface AudioGraph {
  readonly live: boolean;
  setMuted(muted: boolean): void;
  setVolume(volume: number): void;
  play(id: SfxId): void;
  loop(id: SfxId, on: boolean): void;
  bed(id: MusicId | null): void;
  hold(paused: boolean): void;
  dispose(): void;
}

const SILENT: AudioGraph = {
  live: false,
  setMuted() {},
  setVolume() {},
  play() {},
  loop() {},
  bed() {},
  hold() {},
  dispose() {},
};

type Loader = (group: 'sfx' | 'music', id: string) => Promise<AudioBuffer | null>;

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function makeLoader(ctx: AudioContext): Loader {
  const cache = new Map<string, Promise<AudioBuffer | null>>();
  return (group, id) => {
    const url = sampleUrl(group, id);
    if (!url) return Promise.resolve(null);
    const hit = cache.get(url);
    if (hit) return hit;
    const pending = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(res.statusText))))
      .then((raw) => ctx.decodeAudioData(raw))
      .catch((err: unknown) => {
        console.warn('[audio] sample failed', url, err);
        return null;
      });
    cache.set(url, pending);
    return pending;
  };
}

interface VoiceSlot {
  node: AudioBufferSourceNode;
  amp: GainNode;
}

function spawnVoice(
  ctx: AudioContext,
  master: GainNode,
  buffer: AudioBuffer,
  gain: number,
  loop: boolean,
  offset = 0,
  duration?: number,
  rate = 1,
): VoiceSlot {
  const node = ctx.createBufferSource();
  const amp = ctx.createGain();
  amp.gain.value = gain;
  node.buffer = buffer;
  node.loop = loop;
  if (rate !== 1 && node.playbackRate) node.playbackRate.value = rate;
  node.connect(amp).connect(master);
  if (!loop && duration !== undefined) node.start(0, offset, duration);
  else if (offset > 0) node.start(0, offset);
  else node.start();
  return { node, amp };
}

function nextPlayStyle(id: SfxId, variantSteps: Map<SfxId, number>): { cue: SfxId; rate: number; gain: number } {
  const keyVars = KEY_VARIANTS[id];
  if (keyVars) {
    const step = variantSteps.get(id) ?? 0;
    variantSteps.set(id, step + 1);
    return {
      cue: keyVars[step % keyVars.length] ?? id,
      rate: KEY_RATES[step % KEY_RATES.length] ?? 1,
      gain: KEY_GAINS[step % KEY_GAINS.length] ?? 0.9,
    };
  }
  const tauntVars = TAUNT_VARIANTS[id];
  if (tauntVars) {
    const last = variantSteps.get(id);
    let idx = Math.floor(Math.random() * tauntVars.length);
    if (last !== undefined && tauntVars.length > 1 && idx === last) {
      idx = (idx + 1 + Math.floor(Math.random() * (tauntVars.length - 1))) % tauntVars.length;
    }
    variantSteps.set(id, idx);
    return { cue: tauntVars[idx] ?? id, rate: 1, gain: 0.92 };
  }
  return { cue: id, rate: 1, gain: 0.9 };
}

function stopAt(node: AudioBufferSourceNode | null | undefined, when?: number): void {
  if (!node) return;
  try {
    if (when === undefined) node.stop();
    else node.stop(when);
  } catch {
    // The node already ended.
  }
}

function rampOut(amp: GainNode, at: number, sec: number): void {
  amp.gain.cancelScheduledValues(at);
  amp.gain.setValueAtTime(Math.max(0.0001, amp.gain.value), at);
  amp.gain.linearRampToValueAtTime(0.0001, at + sec);
}

function stopVoice(ctx: AudioContext, voice: VoiceSlot | null | undefined, fadeSec = 0): void {
  if (!voice) return;
  if (fadeSec > 0 && ctx.state === 'running') {
    const t = ctx.currentTime;
    rampOut(voice.amp, t, fadeSec);
    stopAt(voice.node, t + fadeSec + 0.005);
    return;
  }
  stopAt(voice.node);
}

interface LoopEntry {
  node?: AudioBufferSourceNode;
  bed?: BedHandle;
  accents?: AccentHandle;
  buffer: AudioBuffer;
  startedAt: number;
  pos: number;
}

function stopLoopEntry(entry: LoopEntry | undefined): void {
  stopAt(entry?.node);
  entry?.bed?.stop();
  entry?.accents?.stop();
}

function attachLoopAccents(
  id: string,
  ctx: AudioContext,
  master: GainNode,
  load: Loader,
  still: () => boolean,
): AccentHandle | undefined {
  const spec = LOOP_ACCENTS[id as SfxId];
  if (!spec) return undefined;
  return startLoopAccents({
    spec,
    still,
    play(cue, gain, rate) {
      void load('sfx', cue).then((buf) => {
        if (!buf || !still()) return;
        spawnVoice(ctx, master, buf, gain, false, 0, undefined, rate);
      });
    },
  });
}

function startCrossfadedLoop(
  ctx: AudioContext,
  master: GainNode,
  buffer: AudioBuffer,
  gain: number,
  offset: number,
  still: () => boolean,
  accents?: AccentHandle,
): LoopEntry {
  const amp = ctx.createGain();
  amp.gain.value = gain;
  amp.connect(master);
  const bed = playBed({ ctx, dest: amp, bed: buffer, intro: null, startPos: offset, looping: true, still });
  return { bed, accents, buffer, startedAt: ctx.currentTime, pos: offset };
}

interface Slots {
  play(id: SfxId): void;
  loop(id: SfxId, on: boolean): void;
  hold(paused: boolean): void;
  cutOneShots(): void;
  stopAll(): void;
}

function releaseVoices(
  ctx: AudioContext,
  voices: (VoiceSlot | null)[],
  speechSlots: boolean[],
  typingSlots: boolean[],
  order: number[],
): void {
  for (let i = 0; i < voices.length; i += 1) {
    stopVoice(ctx, voices[i]);
    voices[i] = null;
    order[i] = -1;
    typingSlots[i] = false;
    speechSlots[i] = false;
  }
}


function fadeActiveSpeech(
  ctx: AudioContext,
  voices: (VoiceSlot | null)[],
  speechSlots: boolean[],
): void {
  for (let i = 0; i < voices.length; i += 1) {
    if (!speechSlots[i] || !voices[i]) continue;
    stopVoice(ctx, voices[i], 0.025);
    voices[i] = null;
    speechSlots[i] = false;
  }
}

function makeSlots(
  ctx: AudioContext,
  master: GainNode,
  count: number,
  typingCap: number,
  typingMinIntervalSec: number,
  load: Loader,
  alive: () => boolean,
  shotsOk: () => boolean,
): Slots {
  let seq = 0;
  let held = false;
  let lastTypingAt = -Infinity;
  const variantSteps = new Map<SfxId, number>();
  const order = Array.from({ length: count }, () => -1);
  const typingSlots = Array.from({ length: count }, () => false);
  const speechSlots = Array.from({ length: count }, () => false);
  const voices: (VoiceSlot | null)[] = Array.from({ length: count }, () => null);
  const loops = new Map<string, LoopEntry>();
  const loopOn = new Set<string>();
  const loopPos = new Map<string, number>();

  const loopTake = new Map<string, string>();

  const startLoop = (id: string): void => {
    const takes = LOOP_TAKES[id as SfxId];
    const file = takes ? pickTake(takes, loopTake.get(id)) : id;
    void load('sfx', file).then((buffer) => {
      if (!buffer || !alive() || ctx.state === 'closed' || held || !loopOn.has(id) || loops.has(id)) return;
      const gain = LOOP_GAINS[id as SfxId] ?? 0.35;
      if (takes) {
        // A playlist: this take plays once, and its end starts the next one while the loop is still on.
        loopTake.set(id, file);
        const { node } = spawnVoice(ctx, master, buffer, gain, false);
        node.onended = () => {
          if (loops.get(id)?.node !== node) return;
          loops.delete(id);
          startLoop(id);
        };
        loops.set(id, { node, buffer, startedAt: ctx.currentTime, pos: 0 });
        return;
      }
      const offset = buffer.duration > 0 ? (loopPos.get(id) ?? 0) % buffer.duration : 0;
      const still = (): boolean => alive() && !held && loopOn.has(id);
      const accents = attachLoopAccents(id, ctx, master, load, still);
      if (CROSSFADE_LOOPS.has(id as SfxId)) {
        loops.set(id, startCrossfadedLoop(ctx, master, buffer, gain, offset, still, accents));
        return;
      }
      const { node } = spawnVoice(ctx, master, buffer, gain, true, offset);
      loops.set(id, { node, accents, buffer, startedAt: ctx.currentTime, pos: offset });
    });
  };

  return {
    play(id) {
      if (typingMinIntervalSec > 0 && THROTTLED_TYPING_SFX.has(id)) {
        const now = ctx.currentTime;
        if (now - lastTypingAt < typingMinIntervalSec) return;
        lastTypingAt = now;
      }
      const { cue, rate, gain } = nextPlayStyle(id, variantSteps);
      void load('sfx', cue).then((buffer) => {
        if (!buffer || !alive() || ctx.state === 'closed' || !shotsOk()) return;
        const isTyping = TYPING_SFX.has(cue);
        const isSpeech = SPEECH_SFX.has(cue);
        if (isSpeech) fadeActiveSpeech(ctx, voices, speechSlots);
        const slot = pickCappedSlot(order, typingSlots, isTyping, typingCap);
        stopVoice(ctx, voices[slot], 0.012);
        const trim = SFX_TRIM[cue];
        const offset = trim && buffer.duration > trim.offset + 0.05 ? trim.offset : 0;
        const duration = trim?.duration !== undefined && buffer.duration > offset + trim.duration ? trim.duration : undefined;
        const voice = spawnVoice(ctx, master, buffer, gain, false, offset, duration, rate);
        voices[slot] = voice;
        order[slot] = ++seq;
        typingSlots[slot] = isTyping;
        speechSlots[slot] = isSpeech;
        voice.node.onended = () => {
          if (voices[slot] !== voice) return;
          voices[slot] = null;
          order[slot] = -1;
          typingSlots[slot] = false;
          speechSlots[slot] = false;
        };
      });
    },
    loop(id, on) {
      if (!on) {
        loopOn.delete(id);
        loopPos.delete(id);
        stopLoopEntry(loops.get(id));
        loops.delete(id);
        return;
      }
      if (loopOn.has(id)) return;
      loopOn.add(id);
      if (!held) startLoop(id);
    },
    hold(paused) {
      if (paused === held) return;
      held = paused;
      if (paused) {
        for (const [id, entry] of loops) {
          const dur = entry.buffer.duration || 0;
          const raw = entry.pos + Math.max(0, ctx.currentTime - entry.startedAt);
          loopPos.set(id, dur > 0 ? raw % dur : 0);
          stopLoopEntry(entry);
        }
        loops.clear();
        return;
      }
      for (const id of loopOn) startLoop(id);
    },
    cutOneShots() {
      lastTypingAt = -Infinity;
      releaseVoices(ctx, voices, speechSlots, typingSlots, order);
    },
    stopAll() {
      lastTypingAt = -Infinity;
      variantSteps.clear();
      loopOn.clear();
      loopPos.clear();
      for (const entry of loops.values()) stopLoopEntry(entry);
      loops.clear();
      releaseVoices(ctx, voices, speechSlots, typingSlots, order);
    },
  };
}

interface BedRun {
  id: MusicId;
  bedBuffer: AudioBuffer;
  introBuffer: AudioBuffer | null;
  startedAt: number;
  startPos: number;
  looping: boolean;
}

interface Bed {
  set(id: MusicId | null): void;
  hold(paused: boolean): void;
  stopAll(): void;
}

function fadeOutGain(ctx: AudioContext, fading: GainNode | null, handle: BedHandle | null): void {
  if (!fading && !handle) return;
  const t = ctx.currentTime;
  if (fading) rampOut(fading, t, 0.25);
  handle?.stop(t + 0.26);
}

function makeBed(ctx: AudioContext, master: GainNode, load: Loader, alive: () => boolean): Bed {
  let bedId: MusicId | null = null;
  let held = false;
  let active: BedRun | null = null;
  let bedGain: GainNode | null = null;
  let handle: BedHandle | null = null;

  const startRun = (run: BedRun, fadeSec: number): void => {
    if (!alive() || ctx.state === 'closed' || held || bedId !== run.id) return;
    const introDur = run.introBuffer ? run.introBuffer.duration : 0;
    if (!run.looping && run.startPos >= introDur + run.bedBuffer.duration) return;
    const amp = ctx.createGain();
    const t = ctx.currentTime;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(0.55, t + fadeSec);
    amp.connect(master);
    handle = playBed({
      ctx,
      dest: amp,
      bed: run.bedBuffer,
      intro: run.introBuffer,
      startPos: run.startPos,
      looping: run.looping,
      still: () => alive() && !held && bedId === run.id,
    });
    run.startedAt = t;
    bedGain = amp;
  };

  return {
    set(id) {
      if (id === bedId) return;
      bedId = id;
      active = null;
      const fading = bedGain;
      const old = handle;
      bedGain = null;
      handle = null;
      if (ctx.state === 'closed' || !alive()) return;
      fadeOutGain(ctx, fading, old);
      if (!id) return;
      const wanted = id;
      const asset = musicAsset(wanted);
      void Promise.all([
        load('music', asset.bed),
        asset.intro ? load('music', asset.intro) : Promise.resolve(null),
      ]).then(([buffer, intro]) => {
        if (!buffer || !alive() || ctx.state === 'closed' || bedId !== wanted) return;
        active = {
          id: wanted,
          bedBuffer: buffer,
          introBuffer: intro,
          startedAt: ctx.currentTime,
          startPos: 0,
          looping: musicLoops(wanted),
        };
        if (!held) startRun(active, 0.25);
      });
    },
    hold(paused) {
      if (paused === held) return;
      held = paused;
      if (paused) {
        if (active && handle) active.startPos = handle.position(ctx.currentTime);
        handle?.stop();
        handle = null;
        if (bedGain) {
          const t = ctx.currentTime;
          bedGain.gain.cancelScheduledValues(t);
          bedGain.gain.setValueAtTime(0, t);
        }
        bedGain = null;
        return;
      }
      if (active && active.id === bedId && alive() && ctx.state !== 'closed') {
        startRun(active, 0.04);
      }
    },
    stopAll() {
      bedId = null;
      active = null;
      handle?.stop();
      handle = null;
      bedGain = null;
    },
  };
}

/** One context, a pool of one-shot voices, loop slots, and a crossfaded music bed. */
export function createGraph(
  sources = SOUND_SOURCES,
  typingSources = TYPING_SOUND_SOURCES,
  typingMinIntervalMs = TYPING_MIN_INTERVAL_MS,
): AudioGraph {
  const ctx = context();
  if (!ctx) return SILENT;
  const master = ctx.createGain();
  const focusGain = ctx.createGain();
  focusGain.gain.value = 1;
  master.connect(focusGain).connect(ctx.destination);
  let muted = false;
  let volume = 1;
  let closed = false;
  let held = false;
  let shotsOk = (): boolean => true;
  const alive = (): boolean => !closed;
  const load = makeLoader(ctx);
  const poolSize = Math.max(1, Math.floor(sources));
  const typingCap = Math.min(poolSize, Math.max(1, Math.floor(typingSources)));
  const typingMinIntervalSec = Math.max(0, typingMinIntervalMs) / 1000;
  const slots = makeSlots(ctx, master, poolSize, typingCap, typingMinIntervalSec, load, alive, () => shotsOk());
  const bed = makeBed(ctx, master, load, alive);
  const apply = (): void => {
    master.gain.value = muted ? 0 : volume;
  };
  let unlocked = typeof window === 'undefined';
  let allowRun = (): boolean => true;
  let releaseFocus = (): void => {};
  let prewarmed = false;
  const prewarm = (): void => {
    if (prewarmed || closed || ctx.state !== 'running') return;
    prewarmed = true;
    for (const id of SPEECH_SFX) void load('sfx', id);
  };
  const unbindUnlock = (): void => {
    if (unlocked || typeof window === 'undefined') return;
    unlocked = true;
    for (const ev of ['pointerdown', 'keydown', 'touchstart'] as const) {
      window.removeEventListener(ev, onUnlock, true);
    }
  };
  const resume = (): void => {
    if (!allowRun()) return;
    if (ctx.state === 'running') {
      unbindUnlock();
      prewarm();
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (ctx.state === 'running') {
          unbindUnlock();
          prewarm();
        }
      }).catch(() => {});
    }
  };
  const onUnlock = (): void => {
    resume();
  };
  if (typeof window !== 'undefined' && ctx.state === 'suspended') {
    for (const ev of ['pointerdown', 'keydown', 'touchstart'] as const) {
      window.addEventListener(ev, onUnlock, { capture: true, passive: true });
    }
  }
  const tab = attachTabFocus({
    ctx,
    focus: focusGain,
    cutOneShots: () => slots.cutOneShots(),
    resume,
    unlocked: () => unlocked,
  });
  shotsOk = () => tab.allowsOneShots();
  allowRun = () => tab.allowsRunning();
  releaseFocus = () => tab.dispose();
  const syncGain = (nextMuted: boolean, nextVol: number): void => {
    muted = nextMuted;
    volume = Number.isFinite(nextVol) ? Math.min(1, Math.max(0, nextVol)) : 1;
    apply();
  };
  return {
    live: true,
    setMuted: (next) => syncGain(next, volume),
    setVolume: (next) => syncGain(muted, next),
    play(id) {
      if (!shotsOk()) return;
      resume();
      slots.play(id);
    },
    loop(id, on) {
      if (on && !held) resume();
      slots.loop(id, on);
    },
    bed(id) {
      if (id && !held) resume();
      bed.set(id);
    },
    hold(paused) {
      if (ctx.state === 'closed') return;
      held = paused;
      if (!paused) resume();
      slots.hold(paused);
      bed.hold(paused);
    },
    dispose() {
      closed = true;
      releaseFocus();
      unbindUnlock();
      slots.stopAll();
      bed.stopAll();
      if (ctx.state !== 'closed') void ctx.close().catch(() => {});
    },
  };
}
