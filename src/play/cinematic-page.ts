import '../contracts/migrate-storage.js';
import { startPageAudio } from '../audio/page.js';
import { cineScene } from '../cinematic/audio.js';
import { COMIX_MANIFESTS, playComix } from '../cinematic/index.js';
import { bootCinematicPreview } from '../cinematic/preview.js';
import type { MusicSurface } from '../contracts/app-bus.js';

const params = new URLSearchParams(location.search);
const silent = params.get('muted') === '1' || params.get('mute') === '1';
const audio = silent ? null : startPageAudio(null, document);

if (import.meta.env.DEV) {
  bootCinematicPreview(audio?.bus ?? null);
} else {
  const host = document.getElementById('host');
  const requested = params.get('play') ?? '';
  const manifest = COMIX_MANIFESTS.find((m) => m.id === requested && m.status === 'playable');
  if (!host || !manifest) {
    location.replace('/comix.html');
  } else {
    const surface: MusicSurface = manifest.role === 'opening' ? 'cine-intro' : manifest.role === 'ending' ? 'cine-outro' : 'comic';
    if (!silent) audio?.bus.emit({ kind: 'scene', scene: cineScene(surface) });
    void playComix(manifest.id, host, { muted: silent, skippable: true, bus: audio?.bus ?? undefined }).finally(() => {
      location.replace('/comix.html');
    });
  }
}
