/** Sound follows the focused, visible document. The fade ends on the audio clock, because a hidden tab clamps timers and a bed would skip ahead. */

export const FOCUS_FADE_SEC = 0.15;

interface FocusDoc {
  hidden?: boolean;
  hasFocus?: () => boolean;
}

/** `null` when this document has no focus API, so the headless harness keeps today's playback. */
export function documentAudible(doc: FocusDoc | null | undefined): boolean | null {
  if (!doc) return null;
  const hasHide = typeof doc.hidden === 'boolean';
  const hasFocusFn = typeof doc.hasFocus === 'function';
  if (!hasHide && !hasFocusFn) return null;
  if (hasHide && doc.hidden) return false;
  if (hasFocusFn && doc.hasFocus && !doc.hasFocus()) return false;
  return true;
}

interface FocusSink {
  ramp(value: number, sec: number): void;
  suspend(): void;
  resume(): void;
  cutOneShots(): void;
  unlocked(): boolean;
}

interface FocusGate {
  setAudible(next: boolean | null): void;
  allowsOneShots(): boolean;
  allowsRunning(): boolean;
  dispose(): void;
}

type Mode = 'off' | 'open' | 'closing' | 'closed';

/** Fade the focus gain, then pause the clock. `schedule` fires on the audio clock, in seconds. */
export function createFocusGate(
  sink: FocusSink,
  audible: boolean | null,
  schedule: (sec: number, fn: () => void) => () => void,
): FocusGate {
  let mode: Mode = 'off';
  let disposed = false;
  let cancelEnd: (() => void) | null = null;

  const clearEnd = (): void => {
    cancelEnd?.();
    cancelEnd = null;
  };

  const finishClose = (): void => {
    cancelEnd = null;
    if (disposed || mode !== 'closing') return;
    mode = 'closed';
    sink.cutOneShots();
    sink.suspend();
  };

  const apply = (next: boolean | null): void => {
    if (next === null || disposed) return;
    if (next) {
      if (mode === 'open') return;
      const reopen = mode === 'closed' || mode === 'closing';
      clearEnd();
      mode = 'open';
      if (!reopen) return;
      if (sink.unlocked()) sink.resume();
      sink.ramp(1, FOCUS_FADE_SEC);
      return;
    }
    if (mode === 'closed' || mode === 'closing') return;
    if (mode === 'off') {
      mode = 'closed';
      sink.ramp(0, 0);
      sink.suspend();
      return;
    }
    mode = 'closing';
    sink.ramp(0, FOCUS_FADE_SEC);
    cancelEnd = schedule(FOCUS_FADE_SEC, finishClose);
  };

  apply(audible);

  return {
    setAudible: apply,
    allowsOneShots: () => mode === 'off' || mode === 'open',
    allowsRunning: () => mode === 'off' || mode === 'open' || mode === 'closing',
    dispose() {
      disposed = true;
      clearEnd();
    },
  };
}

function rampParam(param: AudioParam, now: number, value: number, sec: number): void {
  param.cancelScheduledValues(now);
  if (sec <= 0) {
    param.setValueAtTime(value, now);
    return;
  }
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(value, now + sec);
}

function scheduleOnAudioClock(ctx: AudioContext): (sec: number, fn: () => void) => () => void {
  return (sec, fn) => {
    let live = true;
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(mute);
    mute.connect(ctx.destination);
    src.onended = () => { if (live) fn(); };
    const t = ctx.currentTime;
    src.start(t);
    src.stop(t + Math.max(0, sec));
    return () => {
      live = false;
      try { src.stop(); } catch { /* The end marker already stopped. */ }
    };
  };
}

interface Listenable {
  addEventListener?(type: string, fn: () => void): void;
  removeEventListener?(type: string, fn: () => void): void;
}

function watchDocumentAudible(
  doc: FocusDoc & Listenable,
  win: Listenable | null | undefined,
  onChange: (audible: boolean) => void,
): () => void {
  const emit = (): void => {
    const next = documentAudible(doc);
    if (next !== null) onChange(next);
  };
  doc.addEventListener?.('visibilitychange', emit);
  win?.addEventListener?.('focus', emit);
  win?.addEventListener?.('blur', emit);
  win?.addEventListener?.('pageshow', emit);
  return () => {
    doc.removeEventListener?.('visibilitychange', emit);
    win?.removeEventListener?.('focus', emit);
    win?.removeEventListener?.('blur', emit);
    win?.removeEventListener?.('pageshow', emit);
  };
}

export function attachTabFocus(host: {
  ctx: AudioContext;
  focus: GainNode;
  cutOneShots(): void;
  resume(): void;
  unlocked(): boolean;
}): { allowsOneShots(): boolean; allowsRunning(): boolean; dispose(): void } {
  const doc = typeof document === 'undefined' ? undefined : document;
  const gate = createFocusGate({
    ramp: (value, sec) => rampParam(host.focus.gain, host.ctx.currentTime, value, sec),
    suspend: () => {
      if (host.ctx.state === 'running') void host.ctx.suspend().catch(() => {});
    },
    resume: () => host.resume(),
    cutOneShots: () => host.cutOneShots(),
    unlocked: () => host.unlocked(),
  }, documentAudible(doc), scheduleOnAudioClock(host.ctx));
  const unwatch = doc === undefined || documentAudible(doc) === null
    ? () => {}
    : watchDocumentAudible(doc, typeof window === 'undefined' ? undefined : window, (next) => gate.setAudible(next));
  return {
    allowsOneShots: () => gate.allowsOneShots(),
    allowsRunning: () => gate.allowsRunning(),
    dispose() {
      unwatch();
      gate.dispose();
    },
  };
}
