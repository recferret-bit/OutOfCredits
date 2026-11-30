import '../contracts/migrate-storage.js';
import { installFullscreenKey } from '../chapters/fullscreen.js';
import { bootHubPage } from './boot.js';
import { startHubRouter } from './router.js';
import { resolveHubTarget, tabOfPath } from './tabs.js';

// The one script of every hub page (Home, Desktop Builds, Achievements, Comix, Current Chapter, Workshop):
// the header and waitlist dialog once, then the router mounts the page on screen and switches tabs without reload.
const bootTab = tabOfPath(location.pathname) ?? 'home';
const resolved = resolveHubTarget(location);
bootHubPage(resolved?.tab ?? bootTab);
if (document.getElementById('hub-header')) startHubRouter(bootTab);

// F11 toggles full screen on this page (spec .kiro/specs/fullscreen-mode/).
installFullscreenKey();
