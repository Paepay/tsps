// Run after `yarn build`: node --test tests/godwars-ropes.test.cjs
//
// #270: a rope tied at Saradomin's crossings vanished on the next login. The login sync replayed
// the rope varbits from their attributes, but only the entrance rope was a persisted attribute, so
// a save never kept the crossing ropes. This binds the real dungeon/crossing plugins to a fake API
// and checks both halves: the attributes are registered, and login replays a tied rope.
const assert = require('node:assert/strict');
const { test } = require('node:test');

const Common = require('../plugins/bosses/godwars/Common.GodWars');
const Crossings = require('../plugins/bosses/godwars/Crossings.GodWars');
const Dungeon = require('../plugins/bosses/godwars/Dungeon.GodWars');

function fakeApi() {
  const persisted = new Map();
  const login = [];
  const api = {
    persistAttribute: (key, value) => persisted.set(key, value),
    registerArea: () => {},
    onServerStartup: () => {},
    onObjectFirstClick: () => {},
    onObjectSecondClick: () => {},
    onNpcDeath: () => {},
    onPlayerLogin: (handler) => login.push(handler),
    onCustomEvent: () => {},
    registerCommand: () => {},
    core: {
      Area: class {},
      Boundary: class { constructor(minX, maxX, minY, maxY, z) { Object.assign(this, { minX, maxX, minY, maxY, z }); } },
      PlayerRights: { ADMINISTRATOR: 2 },
    },
  };
  return { api, persisted, login };
}

function fakePlayer(attributes) {
  const varbits = new Map();
  const configs = new Map();
  return {
    varbits,
    configs,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => ({ getX: () => 3200, getY: () => 3200, getZ: () => 0 }),
    getArea: () => null,
    getPacketSender: () => ({
      sendVarbit: (id, value) => varbits.set(id, value),
      sendConfig: (id, value) => configs.set(id, value),
      sendSubInterface: () => {},
    }),
  };
}

test('a tied Saradomin rope is persisted and replayed on login', () => {
  const { api, persisted, login } = fakeApi();
  Common.init(api);
  Dungeon.attachDungeon(api);
  Crossings.attachCrossings(api);

  const ropes = Common.data.crossings.saradominRopes;
  assert.ok(ropes.length >= 2, 'both Saradomin crossings are in the data');
  for (const rope of ropes) {
    const key = Common.ropeAttribute(rope.varbit);
    assert.equal(persisted.has(key), true, `${key} is a persisted attribute`);
    assert.equal(persisted.get(key), false, `${key} starts untied`);
  }

  const attributes = new Map();
  const player = fakePlayer(attributes);
  for (const rope of ropes) attributes.set(Common.ropeAttribute(rope.varbit), true);
  login[0]({ player });
  for (const rope of ropes) {
    assert.equal(player.varbits.get(rope.varbit), 1, `rope ${rope.varbit} is still tied after login`);
  }
});