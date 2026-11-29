// Run after `yarn build`: node --test tests/motherlode-fozzy.test.cjs
//
// #133: Fozzy the Drunken Dwarf is an ambient Motherlode Mine regular. He is a separate custom
// NPC (50000, the cache's colour Drunken Dwarf 2408 with no actions), wanders three tiles from
// 3751,5671 and calls out to nearby miners every 30-90 seconds, never repeating a line.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { World } = require("../dist/game/World");
const Fozzy = require("../plugins/areas/motherlode/Fozzy.MotherlodeMine");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

function fakeNpc() {
  const spoken = [];
  return { spoken, forceChat: (line) => spoken.push(line) };
}

test("Fozzy's approved pool is all 55 lines and has no duplicates (#133)", () => {
  assert.equal(Fozzy.LINES.length, 55);
  assert.equal(new Set(Fozzy.LINES).size, 55, "no line appears twice in the pool");
  assert.equal(Fozzy.LINES[0], "Ello, matey!");
  assert.ok(Fozzy.LINES.includes("I ain't drunk, matey. I'm a dwarf!"));
  assert.ok(Fozzy.LINES.includes("Don't tell Percy about the keg."));
  assert.ok(Fozzy.LINES.includes("*Hic*... Beg yer pardon, matey."));
  assert.equal(Fozzy.LINES.at(-1), "Right then, back to work... tomorrow.");
});

test("the call interval is 30-90 seconds and never repeats the previous line (#133)", () => {
  assert.equal(Fozzy.nextDelay(() => 0), Fozzy.MIN_TICKS);
  assert.equal(Fozzy.nextDelay(() => 0.999999), Fozzy.MAX_TICKS);
  assert.equal(Fozzy.MIN_TICKS * 0.6, 30, "50 ticks is 30 seconds");
  assert.equal(Fozzy.MAX_TICKS * 0.6, 90, "150 ticks is 90 seconds");
  for (let i = 0; i < 1000; i++) {
    const delay = Fozzy.nextDelay();
    assert.ok(delay >= Fozzy.MIN_TICKS && delay <= Fozzy.MAX_TICKS, `delay ${delay} is in range`);
  }

  let last = -1;
  for (let i = 0; i < 5000; i++) {
    const line = Fozzy.chooseLine(Math.random, last);
    assert.notEqual(line, Fozzy.LINES[last], `draw ${i} did not repeat the previous line`);
    last = Fozzy.LINES.indexOf(line);
  }
});

test("Fozzy speaks overhead, only when a player is nearby (#133)", () => {
  const npc = fakeNpc();
  const random = () => 0;
  Fozzy.reset();
  for (let now = 0; now <= 2000; now += 5) {
    assert.equal(Fozzy.announce(now, { npc, nearby: false, random }), null);
  }
  assert.deepEqual(npc.spoken, [], "he stays quiet while the mine is empty");

  // A player arrives: he waits a full interval before the first line, then speaks overhead.
  assert.equal(Fozzy.announce(2000, { npc, nearby: true, random }), null);
  assert.equal(Fozzy.announce(2000 + Fozzy.MIN_TICKS - 1, { npc, nearby: true, random }), null);
  const said = Fozzy.announce(2000 + Fozzy.MIN_TICKS, { npc, nearby: true, random });
  assert.equal(said, Fozzy.LINES[0]);
  assert.deepEqual(npc.spoken, [said], "forceChat is the yellow overhead line, not a chatbox message");

  // The next line is another full interval away, so he cannot flood the chatbox.
  for (let now = 2000 + Fozzy.MIN_TICKS + 1; now < 2000 + 2 * Fozzy.MIN_TICKS; now += 5) {
    assert.equal(Fozzy.announce(now, { npc, nearby: true, random }), null);
  }
  assert.equal(Fozzy.announce(2000 + 2 * Fozzy.MIN_TICKS, { npc, nearby: true, random }), Fozzy.LINES[1]);
  assert.equal(npc.spoken.length, 2);
});

test("Fozzy spawns once at the mine spot with a three-tile wander (#133)", () => {
  const calls = [];
  const spawned = { getId: () => Fozzy.FOZZY_ID };
  const api = { spawnNpc: (definition) => { calls.push(definition); return spawned; } };
  const original = World.getNpcs;
  let existing = null;
  World.getNpcs = () => ({ search: (predicate) => (existing && predicate(existing) ? existing : null) });
  try {
    Fozzy.init(api);
    assert.equal(Fozzy.spawn(), spawned);
    assert.deepEqual(calls, [{
      id: 50000,
      x: 3751,
      y: 5671,
      z: 0,
      wanderRadius: 3,
      unique: "fozzy",
    }], "the plugin API is asked for one unique Fozzy with a three-tile walk radius");

    existing = spawned;
    assert.equal(Fozzy.spawn(), spawned);
    assert.equal(calls.length, 1, "a live Fozzy is never spawned a second time");
  } finally {
    World.getNpcs = original;
    Fozzy.init(null);
  }
});

test("Fozzy is a separate overlay cloned from the Drunken Dwarf, leaving 322 alone (#133)", () => {
  const file = path.resolve(__dirname, "..", "data", "definitions", "custom-definitions.json");
  const doc = JSON.parse(fs.readFileSync(file, "utf8"));
  const rows = doc.rows.filter((row) => row.kind === "npc");
  assert.equal(rows.length, 1, "the overlay adds exactly one NPC");
  const row = rows[0];
  assert.equal(row.id, 50000);
  assert.equal(row.baseId, 2408);
  assert.equal(row.fields.name, "Fozzy");
  assert.deepEqual(row.fields.actions, [null, null, null, null, null], "he has no Talk-to or attack options");
  assert.ok(!rows.some((other) => other.id === 2408 || other.id === 322), "the cache's Drunken Dwarf is not renamed");

  const base = CacheDefinitions.getNpc(2408);
  assert.equal(base.name, "Drunken Dwarf", "the base is the classic Drunken Dwarf");
  assert.equal(base.idleSeqId, 900, "the drunk dwarf idle animation");
  const randomEvent = CacheDefinitions.getNpc(322);
  assert.ok(randomEvent.actions.includes("Talk-to"), "the random-event Drunken Dwarf keeps its dialogue");
});