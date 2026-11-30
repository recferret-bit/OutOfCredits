import type { RoomKind } from '../../../contracts/room-view.js';
import { ModelCatalog } from '../../core/catalog.js';
import { makeRng } from '../../core/rng.js';
import type { ModelSpec } from '../../core/types.js';
import { onWall, RoomBuilder, ROOM } from '../rooms/frame.js';
import { combOutline, led, pipe, seams, shell } from '../rooms/kit.js';
import { doorSockets } from '../rooms/real-world.js';

/**
 * `room.datacenter`: the cold-aisle server hall housing the real AI data centers in the outro comix.
 * Dark `pcbBlack` / `silicon` shell so the four AI villains, GPU props, and 3D MCP terminal screen pop cleanly.
 */
function buildDatacenterRoom(seed: number): ModelSpec {
  const rng = makeRng(seed);
  const b = new RoomBuilder('datacenter' as RoomKind, 'AI Data Center');
  shell(b, { floor: 5, wall: 'pcbBlack', ground: 'silicon', trim: 'pcbDark', groundTexture: 'tex.deck-plate' });
  seams(b, [-2.75, -0.95, 0.95, 2.75], 'silicon', 0.14, ROOM.height - 0.32);

  // Upper wall: overhead fiber cable tray comb and chilled-coolant manifolds above ACTOR_BAND (y > 2.4).
  b.relief('cable-tray', combOutline(7.8, 0.36, 16, 0.55, 0.08, true), 0.12, 'heatsink', [0, 4.48], {
    texture: 'tex.heatsink-fins',
  });
  const zp = onWall(0.18);
  pipe(b, [-4.1, 2.88], [4.1, 2.88], 0.075, 'copper', zp, null);
  pipe(b, [-4.1, 2.62], [4.1, 2.62], 0.06, 'solder', zp + 0.02, null);

  // Raised cold-aisle floor grate slits in the apron (y < 0).
  for (let i = 0; i < 6; i++) {
    b.box('floor-grate', [0.68, 0.1, 0.03], 'pcbDark', [-3.1 + i * 1.24, -0.32, ROOM.zApron - 0.02], { outline: false });
  }

  // Left-wing and far-right edge monolith server rack columns (leaving the center actor band clean and dark).
  const rackColumn = (x: number, w: number, h: number, z: number): void => {
    b.box('rack-frame', [w, h, 0.42], 'silicon', [x, h / 2, z]);
    b.box('rack-bay', [w - 0.18, h - 0.36, 0.06], 'pcbDark', [x, h / 2, z - 0.2]);
    b.box('rack-vent', [w - 0.28, 0.14, 0.03], 'heatsink', [x, h - 0.35, z - 0.24]);
    b.box('rack-vent', [w - 0.28, 0.14, 0.03], 'heatsink', [x, h * 0.52, z - 0.24]);
  };
  rackColumn(3.35, 1.15, 3.45, 0.62);
  rackColumn(-3.55, 0.95, 3.2, 0.68);

  // Sparse signal status LEDs on the upper wall & rack wings (<= 5 total).
  led(b, 'dataCyan', [3.7, 2.95, 0.37], 0.9, rng.next(), 0.08);
  led(b, 'phosphor', [3.0, 2.95, 0.37], 0.7, rng.next(), 0.08);
  led(b, 'dataCyan', [-3.55, 2.75, 0.43], 1.1, rng.next(), 0.08);
  led(b, 'powerAmber', [0, 4.18, onWall(0.06)], 0.6, rng.next(), 0.08);

  doorSockets(b);
  b.socket('caption', [3.75, 4.55, ROOM.zDressNear]);
  b.socket('vibecoder', [0, 0, ROOM.zActor]);
  const out = b.spec();
  out.tags = ['room', 'datacenter'];
  return out;
}

ModelCatalog.register({
  id: 'room.datacenter',
  category: 'room',
  label: 'AI Data Center',
  lore: 'Cold-aisle cloud server hall where the real AI models chat over MCP and plot world conquest.',
  build: buildDatacenterRoom,
});
