// Run after 'yarn build': node --test tests/temple-of-marimbo-trapdoor-quests-on.test.cjs
// The official world runs with Quests on, so MonkeyMadnessI.Quest owns the Temple of Marimbo
// trapdoor and rope instead of the shared Doors/climb-links path. Issues 218/226/233 must hold
// there too: opening the trapdoor drops the player into the dungeon (with no open leaf one tile
// east, outside the building) and the dungeon rope returns them beside the trapdoor.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => {
  await h.setup([[2807, 2785], [2808, 9201]]);
});
after(() => h.teardown());

const at = (f) => {
  const l = f.player.getLocation();
  return [l.getX(), l.getY(), l.getZ()];
};
const objectAt = (id, [x, y, z]) => h.core.MapObjects.get(id, new h.core.Location(x, y, z), null);

test("quests on: opening the trapdoor drops into the dungeon without an east leaf", async (t) => {
  assert.notEqual(h.PM.getPluginSwitch("Quests"), false, "this suite needs a Quests-on world");
  const f = h.actor(t, { at: [2806, 2785, 0], done: [] });
  assert.ok(objectAt(4879, [2807, 2785, 0]), "the closed trapdoor is in the cache map");
  await h.clickObject(f, 4879, [2807, 2785], 1); // Open
  for (let i = 0; i < 20 && at(f)[1] !== 9200; i++) h.tick(f);
  assert.deepEqual(at(f), [2808, 9200, 0], "Open lands beside the climbing rope");
  assert.equal(objectAt(4880, [2808, 2785, 0]), null, "no open leaf one tile east");
});

test("quests on: the dungeon rope returns to the surface beside the trapdoor", async (t) => {
  const f = h.actor(t, { at: [2808, 9200, 0], done: [] });
  await h.clickObject(f, 4881, [2808, 9201], 1); // Climb
  for (let i = 0; i < 20 && at(f)[1] !== 2784; i++) h.tick(f);
  assert.deepEqual(at(f), [2807, 2784, 0], "Climb-up lands beside the trapdoor");
});
