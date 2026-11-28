import { bootPlay } from './boot.js';
import { bindPlayInput, mountPlayHud, mountPlayShell } from './input.js';
import { armPlayClock, wirePlayLoop } from './loop.js';
import { wirePlayOutro } from './outro.js';

export function startPlay(): void {
  void runPlay().catch((err) => {
    console.error(err);
  });
}

async function runPlay(): Promise<void> {
  const play = await bootPlay();
  mountPlayShell(play);
  wirePlayLoop(play);
  wirePlayOutro(play);
  mountPlayHud(play);
  bindPlayInput(play);
  if (import.meta.env.DEV) {
    const { mountPlayDev } = await import('./dev.js');
    mountPlayDev(play);
  }
  armPlayClock(play);
  play.events.emit({ kind: 'run-start' });
}
