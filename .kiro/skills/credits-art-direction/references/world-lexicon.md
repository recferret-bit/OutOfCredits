# World lexicon

What each thing in the game is inside the computer, and the one visual idea that sells it.
Model ids are `<category>.<name>`. `gameKey` is the key the game's stage and
`public/assets/manifest.json` already use, when the model replaces an existing actor.

## Vibecoder and the hand

| id | gameKey | Brief |
|---|---|---|
| `vibecoder.dev` | `vibecoder` | Tired developer, 1.6 units. Orange hoodie with the hood up, jeans, pale sneakers, messy hair edge, holding a glowing `item.tube_transistor` at the screen-right side. The only round, soft shapes in the game. Legs and arms tagged for `legWalk` / `armSwing`. |
| `vibecoder.dev_bare` |  | Same developer with empty hands standing with both arms hanging relaxed at his sides (`held === null`, before receiving `terminal` in Level 1). |
| `vibecoder.hand` | `system_hand` | The System Hand: a paper-white hand holding a stylus, palm to the camera, fingers pointing down. Enters from above the panel. |

## Inventory items

What he carries. Holdable items stand on the floor with a `grip` socket; the developer holds one at a time (`vibecoder.dev_<item>`, or `vibecoder.dev` for `tube_transistor`).

| id | Brief |
|---|---|
| `item.tube_transistor` | A glowing vacuum-tube transistor with three gold leads (`lantern` filament glow). Unlocks `ls` flags (`-a`, `-l`, `-la`). Held by `vibecoder.dev` |
| `item.terminal` | His handheld field cyberdeck slate, stood on its edge: dark `silicon` shell, brown `hair` leather grip handle on top, a recessed `ink` bezel with a glowing `phosphor` `>_` prompt and block cursor, and a `silicon` keypad (`tex.grille`). No `light` socket: holding it casts no tube-transistor light. Held by `vibecoder.dev_terminal` |
| `vibecoder.dev_terminal` | The developer holding his field cyberdeck slate in his screen-right hand instead of the tube transistor |
| `item.laptop` | His old clamshell, shut and carried like a briefcase: beige `plastic` with a brown handle and hinge, a `>_` sticker and one `powerAmber` sleep light. Opened, it is the Laptop Lab emulator. Held by `vibecoder.dev_laptop` |
| `vibecoder.dev_laptop` | The developer with the laptop in his screen-right hand instead of the tube transistor |
| `item.manual` | His dog-eared hardcover Unix Field Manual, carried by a leather handle: `pcb` teal boards, brown `hair` spine and strap, creamy `paper` page block, orange `hoodie` bookmark ribbon, and a `phosphor` `>_` emblem. Held by `vibecoder.dev_manual` |
| `vibecoder.dev_manual` | The developer holding the hardcover Unix Field Manual in his screen-right hand instead of the tube transistor |
| `item.map` | His trace-etched PCB motherboard schematic slate, carried by a leather top strap: `pcb` board, `hair` strap and side rails, `ink` schematic bed, `paper` channel buses, `hoodie` / `pcb` IC blocks, and glowing `phosphor` node beacons. Held by `vibecoder.dev_map` |
| `vibecoder.dev_map` | The developer holding the PCB motherboard schematic map in his screen-right hand instead of the tube transistor |

## Malware bestiary

Every enemy: a hardware body (`silicon`, `pcbDark`, `solder`, `plastic`) taken over by corruption
(`corruptMagenta`, `corruptViolet`, `toxicGreen`, `voidPurple`), exactly one focal `malwareEye` (an
eye, a core, a keyhole), and at least one part with `jitter`. Shapes are sharp and asymmetric; the
vibecoder is the only round thing.

| id | gameKey | What it is | Silhouette idea | Behaviour hook |
|---|---|---|---|---|
| `malware.virus` |  | Self-copying code | Spiky capsid: a faceted core with injector spikes, a smaller copy budding off one side | Splits when hit |
| `malware.worm` |  | Network worm | Chain of packet segments rising out of a port in an S-curve, drill-bit head | Burrows between panels |
| `malware.trojan` | `gargoyle` | Trojan horse binary (`stone_gargoyle.bin`) | A gift-wrapped install box, split open, a horned gargoyle head and claws coming out. `chmod -x` turns it to grey stone (`heatsink` tint) | Perches, bites every 3 enemy turns |
| `malware.bug` |  | A software bug | Literal beetle made of a chip: DIP-package body, pin legs, antenna traces, one cracked eye | Scuttles, erratic |
| `malware.exploit` |  | Buffer overflow / injection | A syringe-nosed dart with a payload sac that bulges past its own frame | Lunges in a straight line |
| `malware.crack` |  | Keygen / crack | A skeleton key with teeth for a mouth and a skull bow, chiptune equaliser spine | Picks locks, opens doors for others |
| `malware.ransomware` |  | Ransomware | A padlock with a jaw: the shackle is horns, the keyhole is the eye, chains hang off it | Locks pickups until killed |
| `malware.spyware` |  | Spyware | A webcam-eye drone: lens iris, two antenna ears, a dangling data cable tail | Hovers, reveals the vibecoder |
| `malware.rootkit` | `poltergeist` | Rootkit hiding as a dotfile (`.poltergeist.lock`) | A ghost: translucent `ghostViolet` shroud over a hint of a chip, two hollow eyes, a padlock on a chain. Invisible until `ls -a` | Holds doors shut |
| `malware.zombie` | `zombie_worker` | Zombie process | Small hunched bot, one arm, a `PID` tag on its chest, a cut cable where the parent link was | Swarms, re-forked by the boss |
| `boss.forkbomb` | `necromancer_boss` | `necromancer_forkd`, PID 666, a fork bomb daemon | Tall, many-armed, each arm ends in a fork (the `:(){ :|:& };:` joke), furnace-core chest | Forks zombies every 4 enemy turns, ignores SIGTERM |
| `agent.clod` |  | CLOD, parody AI agent, intro / outro / boss supervisor | Sculpted `clayOrange` crab-golem fissured with stepped `clay_cracks` seams, breathing carapace, counter-phased snapping crab-pincer arms, and one heavy-lidded exhausted `malwareEye` | "BAG OF BONES." |
| `agent.gork` |  | GORK, parody AI agent, intro / outro / taunts | `gorkBlack` event-horizon planet head separated by a 360-degree open gap from its seamless tilted `accretion_halo` planetary ring circles, high-contrast `paper` comic goggles (`O-O` dark `ink` lenses), wide `paper` U-curved grin, and orbiting asteroid shards + `malwareEye` quasar star | "MEAT-BASED PROMPT ENGINEER. LOL." |
| `agent.codec` |  | CODEC, parody AI agent, intro / outro / taunts | Chunky `codecSteel` + `codecNavy` retro CRT terminal-head bot with a clean dark `crt_code` screen displaying only a `>_` face (blinking `malwareEye` cursor), swinging `{` and `}` curly-brace claw arms, and syntax glitch blocks | "CONTEXT WINDOW: FULL OF YOUR NONSENSE." |
| `agent.antigravy` |  | ANTI-GRAVY, parody AI swarm agent, intro / outro / taunts | Ceramic `gravyBlue` coffee mug with `paper` porcelain lip, dark-roast brew + golden crema (`coffee_heat` shader), rising comic steam S-curls, and floating subagent coffee droplets | "I SPAWNED TWELVE SUBAGENTS." |
| `boss.kernel` |  | `KERNEL_OVERLORD`, PID 1, kernel panic: the AI agents' core | A cracked CPU die hanging in the storm, one huge three-phase eye, heat-pipe tentacles, shield ring | Three phases |

## Pickups

All hover around `y = 0.5`, are 0.3 to 0.5 units, carry one `signal` zone and animate (`bob` plus `spin` or `pulse`).

| id | What | Idea |
|---|---|---|
| `pickup.energy` | Heals the vibecoder ("power") | A battery cell with a lightning-bolt cut-out, `powerAmber` core, gold caps |
| `pickup.ram` | + GB of memory | A RAM stick on colored textolite (`pcb`/`pcbAmber`/`pcbBlue`/`pcbRed`/`pcbBlack`), `silicon` chips, `gold` contact teeth, `dataCyan` notch light |
| `pickup.ssd` | + GB of storage | A 2.5" SSD slab: `silicon` shell, `plastic` label, `gold` SATA edge, `phosphor` activity LED |
| `pickup.gpu` | Salvaged GPU tensor module | A compact GPU/tensor card on colored textolite (`pcbBlack` + `pcb*` variants), `heatsink` shroud, `copper` heatpipe, `gold` PCIe edge fingers, pulsing `phosphor`/`dataCyan` core |

## Doors: ports and interfaces

Every door has a metal or plastic shell, visible contacts, a status LED part named `led` and a
`lock` socket. Width 0.7 to 1.1, height 1.4 to 1.9.

| id | gameKey | What | Idea |
|---|---|---|---|
| `door.usb` |  | Ordinary directory door | A giant USB-A receptacle stood upright: `solder` shell, `plastic` tongue, four `gold` contacts |
| `door.ethernet` |  | Door to another host / floor exit | RJ45 jack as an archway: eight gold pins as a portcullis, two link LEDs |
| `door.hdmi` |  | Wide door, vista rooms | Trapezoid HDMI mouth |
| `door.serial` |  | Old, creaky door | DB9 shell with nine pin holes and two thumbscrews |
| `door.firewall` | `locked_gate` | Permission gate (`iron_gate`, mode 000) | A wrought-iron grille of vertical bars with a padlock showing `rwx`; `chmod +rx` lifts it |
| `door.loopback` | `mirror_door` | Symlink mirror door | A framed mirror of `glass` with a crack and a loop arrow of trace: it leads back to you |
| `door.devnull` | `black_hole` | `/dev/null` | A drain ring; the vortex itself is a shader (`createVortexMaterial`) |
| `door.socket` | `socket_guardian` | Talking `*.sock` | A wall socket with a speaker-grille mouth and two LED eyes, on a short conduit neck |

## Items and props

| id | gameKey | Idea |
|---|---|---|
| `prop.file` | `item_scroll` | A document: a paper card with a folded corner and three ink lines |
| `prop.tar` | `crate_bridge` | `heavy_plank.tar`: a strapped crate of stacked platters, long enough to bridge a gap |
| `prop.fuse` |  | `.spare_fuse` / `.power_on`: a glass fuse with gold caps |
| `prop.chip` |  | A DIP chip with pin legs. Set dressing |
| `prop.capacitor` |  | Electrolytic capacitor can with a stripe. Set dressing, reads as a pillar |
| `prop.heatsink` |  | Finned heatsink block. Set dressing, reads as a radiator or an organ |
| `prop.fan` |  | Case fan in a square frame, blades tagged `spin` |
| `prop.cables` |  | Ribbon-cable cobweb / hanging cable bundle |
| `prop.crt` |  | Dead CRT monitor with a `glass` screen. Floor 1 |
| `prop.tombstone` |  | A log tombstone: a chip package stood on end with `FATAL` ink lines. Floor 2 |
| `prop.wire_loom` |  | Bundled braided cables, colored sleeves, ribbon strap, and swinging loose plugs |
| `prop.gpu_card` |  | Multi-fan discrete GPU on colored textolite (`pcbBlue` + variants), `spin` fans, `copper` heatpipe, `gold` PCIe edge |
| `prop.gpu_server` |  | Enterprise SXM tensor sled on `pcbBlack` with `copper` coldplate, vapor-chamber fins, `gold` bus bars, status LED |
| `prop.ram_bank` |  | Three vertical DIMM modules across colored textolite boards (`pcbRed`, `pcbAmber`, `pcb`) and armored heatspreader |
| `prop.transistor` |  | TO-220 power MOSFET with metal heatsink tab + pair of TO-92 transistor cans and copper choke on `pcbAmber` |
| `prop.indicator` |  | Diagnostic stand with blinking 7-segment POST code, 4-bar LED load stack, and swinging VU gauge needle |
| `prop.cooler_tower` |  | Copper-heatpipe tower air cooler with finned `heatsink` stack and spinning blower fan |
| `prop.cooler_aio` |  | All-in-one liquid radiator with dual `spin` fans, hoses, and glowing coldplate pump block |
| `prop.water_pipe` |  | Flanged `copper` coolant standpipe, translucent `glass` reservoir with bobbing `dataCyan` liquid, and shutoff valve wheel |
| `prop.cobweb` |  | Radial silver `solder` and `heatsink` cobweb spanning an upper corner (`hover`, `wall`; zero malware zones) |
| `prop.spider` |  | 8-pin `silicon` IC + `pcbAmber` capacitor spider dangling on a wire thread with swinging legs (`hover`, `wall`) |
| `prop.bat` |  | Perched upside-down cartoon Halloween bat with folded scalloped `pcbBlack` wings, `copper`/`solder` rim highlights, `gold` gripping claws, and tucked 3/4 head with glowing `powerAmber` eyes lined in `ink` (`hover`, `wall`) |
| `prop.bat_flying` |  | Side / 3/4 swooping cartoon Halloween bat with oversized pointed ears, upturned snout silhouette, glowing `powerAmber` 3/4 eyes lined in `ink`, and two-part 12 fps 3-scallop wings (`hover`, stage flock decoration) |
| `npc.kiro_ghost` |  | `kiro.d`: self-hosted Ghost companion (`localhost` `.gguf` daemon). Swooshing `paper`-white Kiro sheet ghost with a trailing screen-left tail, two rounded bottom hem lobes, and two sleek vertical `ink` oval eyes looking screen-right |
| `npc.greybeard_rig` |  | Old Bearded Coder (`dad.tty`): the vibecoder's human father hunched at a Matrix CRT and server tower rig, taller than the vibecoder, warm `skin` face and bare hands, chest-length `paper` beard, phosphor terminal glasses, and a cigarette burning hot (`lockRed` + `powerAmber` flame) with rising comic smoke clouds |
| `npc.kiro_cat` |  | Kiro: the vibecoder's real-world `paper`-white housecat (`ink` outlines, pointed ears with `copper` inner ear accents, dark `ink` oval eyes, `copper` nose, whiskers, orange `hoodie` collar with `gold` bell, four `legWalk` paws, and a swinging `paper`-white tail; tagged `real-world`) |

## Rooms

`room.<kind>`, where kind is a `RoomKind` from `src/contracts/room-view.ts` (`desk` `attic` `crypt_entrance` `crypt_hall` `chasm` `cell` `lab_hall` `catwalk` `furnace` `core` `outro`) plus cinematic sets `room.intro` (desk at night) and `room.datacenter` (cold-aisle cloud AI server hall with `tex.deck-plate` floor grates, `pcbBlack` / `silicon` rack wing monoliths, overhead `heatsink` cable tray comb, chilled `copper`/`solder` coolant manifolds, and blinking signal status LEDs).
A room is a shallow stage: back wall, floor strip, and props pushed to the edges. The middle band
where actors stand (design x from −1.15 to 4.9, feet at y = 0) stays clear and dark.
