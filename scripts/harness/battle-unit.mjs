#!/usr/bin/env node
// Battle unit gate (`.kiro/specs/turn-based-battles/`): the pure orchestrator in src/game/battle.ts, then the real
// ChapterSession on a one-level synthetic pack (battle start and end, player first, actions, empty lines, the turn
// timer, holds, several enemies, leaving the room, seeded agents, no real-time damage, no tactical mode).
//   node scripts/harness/battle-unit.mjs        exit 0 = every check passed
import assert from 'node:assert/strict';
import { listChapterSlugs, readChapter } from './lib/chapter-compile.mjs';
import { withProcgen } from './lib/load.mjs';
import { testRunner } from './lib/test-kit.mjs';

const { test, count } = testRunner();
const types = (events) => events.map((e) => e.type);
const of = (events, type) => events.filter((e) => e.type === type);

/** One level: a hall with the given enemies and a quiet side room to walk out to. */
function pack(enemies) {
  const real = readChapter(listChapterSlugs()[0]);
  const level = {
    id: 'battle-1', index: 1, title: 'Battle', cwd: '/arena', roomKind: 'lab_hall', floorTheme: 2, mechanic: 'terminal', summary: 'Battle unit level.',
    files: [
      { path: '/arena/notes.txt', kind: 'file', content: 'hello\n' },
      { path: '/arena/side', kind: 'dir' },
      { path: '/arena/side/quiet.txt', kind: 'file', content: 'shh\n' },
    ],
    enemies,
    pickups: [],
    patches: [],
    winRules: [{ kind: 'read_file', path: '/arena/side/quiet.txt', description: 'Read the quiet file' }],
    solutionCommands: ['cat side/quiet.txt'],
  };
  const entry = { index: 1, id: level.id, title: level.title, cwd: level.cwd, roomKind: level.roomKind, floorTheme: 2, mechanic: 'terminal', mechanicLabel: 'Battle', difficulty: 1, teaches: [], enemies: enemies.map((e) => e.type) };
  return { manifest: { ...real.manifest, id: 'battle-unit', levels: [entry], grants: [] }, levels: [level], dialogs: { levels: {} } };
}

const VIRUS = { id: 'v1', type: 'virus', path: '/arena/virus.exe', pid: 4001 };
const TROJAN = { id: 't1', type: 'trojan', path: '/arena/trojan.bin', pid: 4002 };

await withProcgen(async (_p, vite) => {
  const load = (path) => vite.ssrLoadModule(path);
  const battle = await load('/src/game/battle.ts');
  const { createChapterSession } = await load('/src/chapters/chapter-session.ts');
  const { BESTIARY } = await load('/src/game/bestiary.ts');

  const session = (enemies = [VIRUS]) => {
    const s = createChapterSession({ chapterId: 'battle-unit', pack: pack(enemies), preview: true, startLevelId: 'battle-1' });
    s.skipIntro();
    return s;
  };
  /** A session in the player's first turn of a battle against `enemies`. */
  const fighting = (enemies) => {
    const s = session(enemies);
    s.exec('ls');
    assert.ok(s.skipBattleIntro());
    return s;
  };
  const threats = [{ id: 'v1', type: 'virus', boss: false }];

  // ---- the pure orchestrator ----------------------------------------------------------------------------------------
  await test('orchestrator: idle -> intro -> player (first) -> enemy -> player -> idle, one event per transition', () => {
    const b = battle.createBattle();
    const ev = [];
    assert.equal(battle.battleView(b), null);
    battle.beginBattle(b, [], 7, ev);
    assert.deepEqual([b.phase, ev.length], ['idle', 0], 'no threat, no battle');
    battle.beginBattle(b, threats, 7, ev);
    assert.equal(b.phase, 'intro');
    const started = ev[0];
    assert.equal(started.type, 'BATTLE_STARTED');
    assert.ok(battle.BIG_FOUR.includes(started.agent) && started.model === `agent.${started.agent}`);
    assert.ok(started.taunt.length > 0 && started.advice.startsWith('VIRUS: ') && started.advice.includes('kill -9'));
    battle.beginBattle(b, threats, 7, ev);
    assert.equal(ev.length, 1, 'a running battle does not begin twice');
    assert.equal(battle.skipIntro(b, ev), true);
    assert.deepEqual(ev[1], { type: 'BATTLE_TURN', battle: 1, actor: 'player', first: true, reason: 'start' });
    assert.equal(battle.skipIntro(b, ev), false);
    battle.startEnemyTurn(b, 'action', ev);
    assert.equal(b.phase, 'enemy');
    battle.afterEnemyTurn(b, threats, null, ev);
    assert.deepEqual([b.phase, b.secondsLeft, ev[3].first], ['player', battle.TURN_SEC, false]);
    battle.startEnemyTurn(b, 'action', ev);
    battle.afterEnemyTurn(b, [], null, ev);
    assert.deepEqual(ev[ev.length - 1], { type: 'BATTLE_ENDED', battle: 1, reason: 'cleared' });
    assert.equal(b.phase, 'idle');
    battle.endBattle(b, 'left', ev);
    assert.equal(of(ev, 'BATTLE_ENDED').length, 1, 'ending an idle battle does nothing');
  });

  await test('orchestrator: the intro runs down on clock seconds; the turn timer times out at exactly TURN_SEC; holds stop it', () => {
    const b = battle.createBattle();
    const ev = [];
    battle.beginBattle(b, threats, 1, ev);
    for (let i = 1; i < battle.INTRO_SEC; i++) assert.equal(battle.clockSecond(b, ev), null);
    assert.equal(b.phase, 'intro');
    battle.clockSecond(b, ev);
    assert.equal(b.phase, 'player');
    for (let i = 1; i < battle.TURN_SEC; i++) assert.equal(battle.clockSecond(b, ev), null);
    battle.setHold(b, 'editor', true);
    for (let i = 0; i < 100; i++) assert.equal(battle.clockSecond(b, ev), null);
    assert.equal(battle.battleView(b).held, true);
    battle.setHold(b, 'editor', false);
    assert.equal(battle.clockSecond(b, ev), 'timeout');
  });

  await test('orchestrator: the agent is seeded, and every one of the big four can be picked', () => {
    assert.deepEqual([0, 1, 2, 3].map((n) => battle.pickAgent(n)), battle.BIG_FOUR);
    assert.equal(battle.pickAgent(12345), battle.pickAgent(12345));
  });

  // ---- the chapter session ------------------------------------------------------------------------------------------
  await test('session: entering with a live enemy begins a battle with the intro; the step that begins it hurts nobody', () => {
    for (const type of Object.keys(BESTIARY)) {
      if (BESTIARY[type].damage <= 0 || type === 'kernel' || type === 'bug' || type === 'worm' || type === 'zombie') continue;
      const s = session([{ id: 'e1', type, path: `/arena/${type}.bin`, pid: 4100 }]);
      const res = s.exec('ls');
      assert.ok(types(res.events).includes('BATTLE_STARTED'), `${type}: battle begins`);
      assert.ok(!types(res.events).includes('PLAYER_DAMAGED') && !of(res.events, 'ENEMY_ATTACK').some((e) => e.entityId === 'e1'), `${type}: player first`);
      assert.equal(s.snapshot().battle.phase, 'intro');
      assert.match(res.output, /BATTLE #1/);
    }
  });

  await test('session: no enemy acts on tick() outside an enemy turn (no real-time damage)', () => {
    const s = session([VIRUS, TROJAN]);
    s.exec('ls');
    const all = [];
    for (let i = 0; i < battle.INTRO_SEC + battle.TURN_SEC - 1; i++) all.push(...s.tick().events);
    assert.ok(!types(all).includes('PLAYER_DAMAGED') && !types(all).includes('ENEMY_ATTACK'));
    assert.equal(s.snapshot().battle.phase, 'player');
    assert.equal(s.snapshot().battle.secondsLeft, 1);
  });

  await test('session: the turn timer running out is an enemy turn, then the player has a fresh 30 s', () => {
    const s = fighting([VIRUS]);
    const turns = [];
    for (let i = 0; i < battle.TURN_SEC; i++) turns.push(...of(s.tick().events, 'BATTLE_TURN'));
    assert.deepEqual(turns.map((t) => [t.actor, t.reason]), [['enemy', 'timeout'], ['player', 'action']]);
    assert.equal(s.snapshot().battle.secondsLeft, battle.TURN_SEC);
  });

  await test('session: every non-empty line is one action, correct or not; an empty line is none', () => {
    const s = fighting([VIRUS]);
    for (const line of ['cat notes.txt', 'no_such_command --x', 'cat missing.txt']) {
      const turns = of(s.exec(line).events, 'BATTLE_TURN');
      assert.deepEqual(turns.map((t) => [t.actor, t.reason]), [['enemy', 'action'], ['player', 'action']], line);
    }
    const before = JSON.stringify(s.snapshot().battle);
    assert.deepEqual(s.exec('').events, []);
    assert.deepEqual(s.exec('   ').events, []);
    assert.equal(JSON.stringify(s.snapshot().battle), before);
  });

  await test('session: a line sent during the intro skips it and is the first action', () => {
    const s = session([VIRUS]);
    s.exec('ls');
    const turns = of(s.exec('cat notes.txt').events, 'BATTLE_TURN');
    assert.deepEqual(turns.map((t) => [t.actor, t.first, t.reason]), [['player', true, 'start'], ['enemy', false, 'action'], ['player', false, 'action']]);
  });

  await test('session: the editor hold stops the turn timer; forceEnemyTurn only works in the player turn', () => {
    const s = session([VIRUS]);
    assert.equal(s.forceEnemyTurn(), null, 'no battle yet');
    s.exec('ls');
    assert.equal(s.forceEnemyTurn(), null, 'not during the intro');
    s.skipBattleIntro();
    s.holdTurnTimer('editor', true);
    for (let i = 0; i < 100; i++) assert.ok(!types(s.tick().events).includes('BATTLE_TURN'));
    assert.equal(s.snapshot().battle.held, true);
    s.holdTurnTimer('editor', false);
    const forced = s.forceEnemyTurn();
    assert.deepEqual(of(forced.events, 'BATTLE_TURN')[0], { type: 'BATTLE_TURN', battle: 1, actor: 'enemy', first: false, reason: 'forced' });
  });

  await test('session: several enemies fight in one battle; each acting enemy is marked with ENEMY_ACTING', () => {
    const s = fighting([VIRUS, TROJAN]);
    assert.deepEqual([...s.snapshot().battle.enemyIds].sort(), ['t1', 'v1']);
    const acting = new Set();
    for (let i = 0; i < 8; i++) {
      const res = s.forceEnemyTurn();
      if (!res) break;
      for (const e of of(res.events, 'ENEMY_ACTING')) acting.add(e.entityId);
      const marks = res.events.map((e, idx) => (e.type === 'ENEMY_ACTING' ? idx : -1)).filter((i2) => i2 >= 0);
      for (const ev of of(res.events, 'ENEMY_ATTACK')) {
        const at = res.events.indexOf(ev);
        const owner = marks.filter((m) => m < at).pop();
        assert.ok(owner !== undefined && res.events[owner].entityId === ev.entityId, 'an attack follows its own marker');
      }
    }
    assert.deepEqual([...acting].sort(), ['t1', 'v1']);
  });

  await test('session: walking out ends the battle as left, killing every enemy ends it as cleared', () => {
    const s = fighting([VIRUS]);
    assert.deepEqual(of(s.exec('cd side').events, 'BATTLE_ENDED').map((e) => e.reason), ['left']);
    assert.equal(s.snapshot().battle, null);
    const back = s.exec('cd ..');
    assert.ok(types(back.events).includes('BATTLE_STARTED'), 'coming back begins a new battle');
    assert.equal(of(back.events, 'BATTLE_STARTED')[0].battle, 2);
    s.skipBattleIntro();
    assert.deepEqual(of(s.exec('kill -9 {pid:v1}').events, 'BATTLE_ENDED').map((e) => e.reason), ['cleared']);
  });

  await test('session: restart-level in a battle: arming is one action with one enemy turn, the confirm ends the battle as level with no enemy turn', () => {
    const s = fighting([VIRUS]);
    const arm = s.exec('restart-level');
    assert.equal(arm.code, 0);
    assert.doesNotMatch(arm.output, /\[RETRY\]/, 'the first run only arms');
    assert.deepEqual(of(arm.events, 'BATTLE_TURN').map((t) => [t.actor, t.reason]), [['enemy', 'action'], ['player', 'action']], 'arming costs exactly one enemy turn');
    const sure = s.exec('restart-level');
    assert.match(sure.output, /\[RETRY\] Reloaded/);
    assert.deepEqual(of(sure.events, 'BATTLE_ENDED').map((e) => e.reason), ['level']);
    assert.ok(!of(sure.events, 'BATTLE_TURN').some((t) => t.actor === 'enemy'), 'the confirming run gets no enemy turn');
    assert.ok(!types(sure.events).includes('PLAYER_DAMAGED') && of(sure.events, 'ENEMY_ATTACK').length === 0, 'and nobody hits the hero');
    // `retry --yes` skips the arming step and behaves the same way.
    const direct = fighting([VIRUS]).exec('retry --yes');
    assert.deepEqual(of(direct.events, 'BATTLE_ENDED').map((e) => e.reason), ['level']);
    assert.ok(!of(direct.events, 'BATTLE_TURN').some((t) => t.actor === 'enemy'));
  });

  await test('session: restart-level works normally right after a reboot (D8): it arms again, then restarts', () => {
    const s = fighting([VIRUS]);
    s.exec('restart-level'); // armed ...
    s.restartFloor(); // ... then a reboot builds a new level runtime: the pending confirm is gone
    s.skipBattleIntro();
    const first = s.exec('restart-level');
    assert.doesNotMatch(first.output, /\[RETRY\]/, 'a confirm armed before a reboot does not survive it');
    assert.equal(first.code, 0);
    assert.match(s.exec('restart-level').output, /\[RETRY\] Reloaded/);
  });

  await test('session: the same run picks the same agents; tactical mode is gone', () => {
    const agents = () => {
      const s = session([VIRUS]);
      const picked = [];
      for (let i = 0; i < 4; i++) {
        picked.push(of(s.exec(i === 0 ? 'ls' : 'cd ..').events, 'BATTLE_STARTED')[0]?.agent);
        s.skipBattleIntro();
        s.exec('cd side');
      }
      return picked;
    };
    const first = agents();
    assert.ok(first.every((a) => battle.BIG_FOUR.includes(a)));
    assert.deepEqual(agents(), first);
    const s = session([VIRUS]);
    assert.equal(typeof s.isTacticalMode, 'undefined');
    assert.notEqual(s.exec('tactical on').code, 0);
    assert.doesNotMatch(s.exec('help').output, /tactical/i);
  });

  await test('countdown: strikeIn is the number of actions until the hit lands (0 = told = the next action), and it is absent for a frozen enemy and the intro', () => {
    const BUG = { id: 'b1', type: 'bug', path: '/arena/bug.py', pid: 4003 };
    for (const enemy of [TROJAN, VIRUS, BUG]) {
      const s = session([enemy]);
      s.exec('ls');
      const intro = s.snapshot().room.actors.find((a) => a.id === enemy.id);
      assert.equal(intro?.strikeIn, undefined, `${enemy.type}: no badge during the intro`);
      assert.ok(s.skipBattleIntro());
      const shown = [];
      const hits = [];
      for (let i = 1; i <= 12; i++) {
        const r = s.exec('pwd');
        if (of(r.events, 'PLAYER_DAMAGED').length) hits.push(i);
        shown.push(r.snapshot.room.actors.find((a) => a.id === enemy.id)?.strikeIn);
      }
      assert.ok(hits.length >= 2, `${enemy.type} struck at least twice (${hits})`);
      shown.forEach((n, i) => {
        const next = hits.find((h) => h > i + 1);
        if (next === undefined) return;
        const left = next - (i + 1);
        assert.equal(n, left === 1 ? 0 : left, `${enemy.type}: after action ${i + 1} the badge says ${n}, the hit lands ${left} actions later (hits ${hits}); 0 means 1`);
      });
    }
    const s = fighting([VIRUS]);
    const pid = s.snapshot().room.actors.find((a) => a.id === 'v1').pid;
    const r = s.exec(`kill -STOP ${pid}`);
    assert.equal(r.snapshot.room.actors.find((a) => a.id === 'v1')?.strikeIn, undefined, 'frozen: no badge');
  });

  // ---- Kiro skills (`.kiro/specs/tensor-gpu-hub-ritual/`) ----------------------------------------------------------
  const hurt = (s) => {
    for (let i = 0; i < 12 && s.snapshot().hp >= s.snapshot().maxHp; i++) s.exec('pwd');
    assert.ok(s.snapshot().hp < s.snapshot().maxHp, 'the virus hurt the vibecoder');
  };

  await test('skills: `kiro heal` in a battle is one action then one enemy turn, restores half the max HP capped at max, and the level charge is single use', () => {
    const s = fighting([VIRUS]);
    hurt(s);
    const before = s.snapshot();
    const r = s.exec('kiro heal');
    assert.equal(r.code, 0, r.output);
    assert.deepEqual(of(r.events, 'BATTLE_TURN').map((t) => [t.actor, t.reason]), [['enemy', 'action'], ['player', 'action']]);
    const want = Math.min(Math.floor(before.maxHp / 2), before.maxHp - before.hp);
    const hit = of(r.events, 'PLAYER_DAMAGED').reduce((n, e) => n + e.amount, 0);
    assert.equal(r.snapshot.hp, before.hp + want - hit, `healed ${want}, struck for ${hit}`);
    hurt(s);
    const again = s.exec('kiro heal');
    assert.equal(again.code, 1, 'no charge left');
    assert.match(again.output, /no charge left/);
    assert.deepEqual(of(again.events, 'BATTLE_TURN'), [], 'a refusal is not an action: no enemy turn');
  });

  await test('skills: a refusal (wrong core, full HP) takes no turn and costs nothing; `kiro hint` needs deepseek', () => {
    const s = fighting([VIRUS]);
    const full = s.exec('kiro heal');
    assert.equal(full.code, 1);
    assert.match(full.output, /full HP/);
    assert.deepEqual(of(full.events, 'BATTLE_TURN'), []);
    const hint = s.exec('kiro hint');
    assert.equal(hint.code, 1);
    assert.match(hint.output, /deepseek/);
    assert.deepEqual(of(hint.events, 'BATTLE_TURN'), []);
    hurt(s);
    assert.equal(s.exec('kiro heal').code, 0, 'the refused heal spent nothing: the level charge is still there');
  });

  await test('skills: outside a battle `kiro hint` and `kiro heal` take no turn; `hack` is no longer an alias of crack', () => {
    const s = session([]);
    s.exec('kiro load deepseek');
    const r = s.exec('kiro hint');
    assert.equal(r.code, 0, r.output);
    assert.match(r.output, /whispers/);
    assert.deepEqual(of(r.events, 'BATTLE_TURN'), []);
    const hack = s.exec('kiro hack notes.txt');
    assert.equal(hack.code, 1);
    assert.match(hack.output, /unknown subcommand/);
  });

  const opted = (enemies = [VIRUS]) => {
    const s = createChapterSession({
      chapterId: 'battle-unit', pack: pack(enemies), preview: true, startLevelId: 'battle-1', deathCard: true,
    });
    s.skipIntro();
    return s;
  };
  /** In a player turn, at 1 HP: enemy turns until a death card or a respawn. */
  const pound = (s) => {
    s.exec('ls');
    assert.ok(s.skipBattleIntro());
    s.hp = 1;
    let last = s.exec('');
    for (let i = 0; i < 16 && s.deaths === 0; i++) {
      last = s.snapshot().battle?.phase === 'player' ? (s.forceEnemyTurn() ?? s.exec('pwd')) : s.exec('pwd');
    }
    return last;
  };

  await test('death card: a no-backup hit on an opted-in session holds the level and a later tick does nothing', () => {
    const s = opted();
    const entryRam = s.ram;
    const entrySsd = s.ssd;
    s.ram = entryRam + 32;
    s.ssd = 0;
    const res = pound(s);
    const card = res.snapshot.deathCard;
    assert.ok(card, 'the death card is up');
    assert.equal(card.source, 'virus.exe');
    assert.equal(card.deaths, 1);
    assert.equal(card.commands, s.rt.levelCommands);
    assert.equal(card.backups, 0);
    assert.ok(card.timeSec >= 0);
    assert.equal(s.deaths, 1);
    assert.equal(s.hp, 0);
    assert.equal(res.snapshot.battle, null, 'the death hold does not start another battle');
    assert.equal(res.events.some((e) => e.type === 'PLAYER_RESPAWNED'), false);
    assert.equal(res.output.includes('KERNEL PANIC'), false);
    const ticked = s.tick();
    assert.equal(ticked.events.length, 0);
    assert.equal(s.exec('pwd').output, '');
    assert.equal(s.deaths, 1);
    assert.equal(s.hp, 0);
    const restarted = s.restartFloor();
    assert.equal(s.deaths, 1, 'restart does not count a second death');
    assert.equal(s.ram, entryRam);
    assert.equal(s.ssd, entrySsd);
    assert.equal(s.snapshot().deathCard, undefined);
    assert.ok(s.hp > 0);
    assert.match(restarted.output, /\[RETRY\]/);
    assert.equal(restarted.events.some((e) => e.type === 'PLAYER_RESPAWNED'), false);
    assert.ok(restarted.events.some((e) => e.type === 'FLOOR_ENTERED'));
  });

  await test('death card: two enemies still count one death, and a session with no play screen reboots at once', () => {
    const pair = opted([VIRUS, { id: 'v2', type: 'virus', path: '/arena/virus2.exe', pid: 4003 }]);
    pair.ssd = 0;
    pound(pair);
    assert.ok(pair.snapshot().deathCard);
    assert.equal(pair.deaths, 1);

    const plain = session();
    plain.ssd = 0;
    const res = pound(plain);
    assert.ok(res.events.some((e) => e.type === 'PLAYER_RESPAWNED' && e.from === 'floor_restart'));
    assert.equal(res.snapshot.deathCard, undefined);
    assert.match(res.output, /KERNEL PANIC/);
    assert.ok(plain.hp > 0);
  });

  await test('death card: an SSD backup still restores him in place and does not open the card', () => {
    const s = opted();
    s.ssd = 256;
    const res = pound(s);
    assert.ok(res.events.some((e) => e.type === 'PLAYER_RESPAWNED' && e.from === 'ssd_backup'));
    assert.equal(res.snapshot.deathCard, undefined);
    assert.equal(s.ssd, 0);
    assert.ok(s.hp > 0);
    assert.match(res.output, /SSD SNAPSHOT RESTORED/);
  });

  console.log(`battle-unit: ${count()} checks passed`);
});
