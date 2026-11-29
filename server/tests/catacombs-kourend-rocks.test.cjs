const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
let core, plugin, rocks;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1639, 10038);
  plugin = require('../plugins/areas/CatacombsOfKourend.plugin');
  rocks = plugin._test;
});

function register() {
  let handlers;
  plugin.register({
    core,
    onObjectInteraction: (name, mapping) => { if (name === 'Rocks') handlers = mapping; },
    persistAttribute() {},
    onCustomEvent() {},
    onPlayerLogin() {},
  });
  assert.equal(typeof handlers?.Mine, 'function');
  return handlers.Mine;
}

function fixture(x, y) {
  const player = new Player(null);
  player.setLocation(new core.Location(x, y, 0));
  const animations = [], moves = [];
  const sender = new Proxy({}, { get: (_, name) => name === 'getVarbit' ? () => 0 : () => sender });
  player.getPacketSender = () => sender;
  player.isRegistered = () => true;
  player.getMovementQueue = () => ({ reset() {} });
  player.setPositionToFace = () => {};
  player.performAnimation = animation => animations.push(animation);
  player.moveTo = location => moves.push(location);
  return { player, animations, moves };
}

const objectAt = (x = 1639, y = 10038) => ({
  getId: () => rocks.ROCKS_ID,
  getLocation: () => new core.Location(x, y, 0),
  getPrivateArea: () => null,
});

test('the Catacombs rocks bind Mine and leave every other Rocks object alone (#274)', () => {
  const mine = register();
  const f = fixture(1639, 10037);
  const other = { player: f.player, object: { getId: () => 1234 }, location: { x: 1639, y: 10038, z: 0 }, handled: false };
  assert.equal(mine(other), false);
  assert.equal(other.handled, false);
  assert.ok(rocks.onRocks(new core.Location(1639, 10038, 0)));
  assert.ok(rocks.onRocks(new core.Location(1640, 10039, 0)));
  assert.equal(rocks.onRocks(new core.Location(1641, 10039, 0)), false);
  assert.equal(rocks.onRocks(new core.Location(1639, 10038, 1)), false);
});

test('mining without a pickaxe opens the refusal message and leaves the rocks standing (#274)', t => {
  const mine = register();
  t.mock.method(core.PluginManager, 'emitCustomEvent', () => {});
  t.mock.method(core.TaskManager, 'submit', () => { throw new Error('nothing should be scheduled'); });
  const f = fixture(1639, 10037);
  const object = objectAt();
  const event = { player: f.player, object, location: { x: 1639, y: 10038, z: 0 }, handled: false };
  assert.equal(mine(event), true);
  assert.equal(event.handled, true);
  const dialogue = f.player.getDialogueManager().getCurrent();
  assert.ok(dialogue instanceof core.StatementDialogue);
  assert.equal(dialogue.getText(), 'You need a pickaxe to mine this rock. You do not have a pickaxe which you have the Mining level to use.');
  assert.deepEqual(f.animations, []);
});

test('mining clears the rocks, then they fall back and push a player underneath out (#274)', t => {
  const mine = register();
  const tasks = [];
  t.mock.method(core.PluginManager, 'emitCustomEvent', (name, request) => {
    if (name === 'mining:best-pickaxe') request.pickaxe = { animation: 624 };
  });
  t.mock.method(core.TaskManager, 'submit', task => tasks.push(task));
  t.mock.method(core.ObjectManager, 'deregister', () => {});
  t.mock.method(core.ObjectManager, 'register', () => {});
  const f = fixture(1639, 10038);
  t.mock.method(core.World, 'getPlayers', () => [f.player]);
  const object = objectAt();
  const event = { player: f.player, object, location: { x: 1639, y: 10038, z: 0 }, handled: false };
  assert.equal(mine(event), true);
  assert.equal(event.handled, true);
  assert.deepEqual(f.animations, [624]);
  assert.equal(tasks.length, 3, 'two swing ticks and the clear');
  while (tasks.length) tasks.shift().execute();
  assert.equal(core.ObjectManager.deregister.mock.callCount(), 1);
  assert.equal(core.ObjectManager.register.mock.callCount(), 1);
  assert.equal(f.moves.length, 1, 'the player under the rocks is moved out');
  assert.deepEqual([f.moves[0].getX(), f.moves[0].getY(), f.moves[0].getZ()], [1639, 10037, 0]);
  assert.equal(rocks.rocksClearing.size, 0, 'the shortcut can be mined again after it returns');
});

test('the rocks fall back without moving a player who is not underneath (#274)', t => {
  const mine = register();
  const tasks = [];
  t.mock.method(core.PluginManager, 'emitCustomEvent', (name, request) => {
    if (name === 'mining:best-pickaxe') request.pickaxe = { animation: 624 };
  });
  t.mock.method(core.TaskManager, 'submit', task => tasks.push(task));
  t.mock.method(core.ObjectManager, 'deregister', () => {});
  t.mock.method(core.ObjectManager, 'register', () => {});
  const f = fixture(1639, 10037);
  t.mock.method(core.World, 'getPlayers', () => [f.player]);
  const event = { player: f.player, object: objectAt(), location: { x: 1639, y: 10038, z: 0 }, handled: false };
  assert.equal(mine(event), true);
  while (tasks.length) tasks.shift().execute();
  assert.equal(core.ObjectManager.register.mock.callCount(), 1);
  assert.deepEqual(f.moves, []);
});
