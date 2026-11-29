const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheMaps } = require('../dist/game/cache/CacheMaps');
const { ByteBuffer } = require('../dist/game/cache/codec/rs/io/ByteBuffer');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
let core, Data, Model, Patches;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  require('../plugins/skills/farming/Core.Farming').init({ core });
  Data = require('../plugins/skills/farming/Data.Farming');
  Model = require('../plugins/skills/farming/Model.Farming');
  Patches = require('../plugins/skills/farming/Patches.Farming');
  Data.initializeFarmingData();
});

/** Every object placement in the cache, grouped by `${id}:${plane}`. */
function cachePlacements() {
  const placements = new Map();
  for (const region of CacheMaps.getRegionIds()) {
    const raw = CacheMaps.getRegion(region)?.objectData;
    if (!raw) continue;
    try {
      const buffer = new ByteBuffer(new Int8Array(raw));
      let objectId = -1;
      for (;;) {
        const delta = buffer.readSmart3();
        if (!delta) break;
        objectId += delta;
        let packed = 0;
        for (;;) {
          const step = buffer.readUnsignedShortSmart();
          if (!step) break;
          packed += step - 1;
          buffer.readUnsignedByte();
          const x = (region >> 8) * 64 + (packed >> 6 & 63);
          const y = (region & 255) * 64 + (packed & 63);
          const z = packed >> 12;
          const key = `${objectId}:${z}`;
          if (!placements.has(key)) placements.set(key, []);
          placements.get(key).push({ x, y });
        }
      }
    } catch {}
  }
  return placements;
}

function fixture() {
  const player = new Player(null), messages = [], bits = new Map();
  const sender = new Proxy({}, { get: (_, name) => name === 'getVarbit' ? id => bits.get(id) ?? 0
    : name === 'sendVarbit' ? (id, value) => { bits.set(id, value); return sender; } : () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = text => messages.push(text);
  player.performAnimation = () => {};
  const skills = player.getSkillManager();
  skills.setMaxLevels(core.Skill.FARMING, 99, false).setCurrentLevels(core.Skill.FARMING, 99, false);
  player.setAttribute(Patches.FARM_ATTRIBUTE, { offset: 0, patches: {}, tools: {} });
  const inventory = player.getInventory();
  inventory.add(new core.Item(Data.itemId('Rake'), 1), false);
  inventory.add(new core.Item(Data.itemId('Seed dibber'), 1), false);
  inventory.add(new core.Item(Data.itemId('Potato seed'), 10), false);
  return { player, messages };
}

function handlers() {
  const captured = {};
  Patches.attach(new Proxy({}, { get: (_, name) => {
    if (name === 'onObjectInteraction') return value => { captured.object = value; };
    if (name === 'onItemOnObject') return value => { captured.item = value; };
    return () => {};
  } }));
  assert.equal(typeof captured.object, 'function');
  assert.equal(typeof captured.item, 'function');
  return captured;
}

test('every generated farming patch covers all of its cache placements (#273)', () => {
  const placements = cachePlacements();
  const wrong = [];
  for (const patch of Data.CACHE.patches) {
    const near = (placements.get(`${patch.id}:${patch.z}`) ?? [])
      .filter(tile => Math.abs(tile.x - patch.x) < 32 && Math.abs(tile.y - patch.y) < 32);
    assert.ok(near.length > 0, `${patch.type} ${patch.id} has cache placements`);
    const minX = Math.min(...near.map(tile => tile.x)), maxX = Math.max(...near.map(tile => tile.x));
    const minY = Math.min(...near.map(tile => tile.y)), maxY = Math.max(...near.map(tile => tile.y));
    if (minX !== patch.x || minY !== patch.y || maxX !== patch.maxX || maxY !== patch.maxY) {
      wrong.push(`${patch.type} ${patch.id}: ${patch.x},${patch.y}..${patch.maxX},${patch.maxY} != ${minX},${minY}..${maxX},${maxY}`);
    }
    for (const tile of near) {
      assert.ok(tile.x >= patch.x && tile.x <= patch.maxX && tile.y >= patch.y && tile.y <= patch.maxY,
        `${patch.type} ${patch.id} tile ${tile.x},${tile.y} is inside its bounds`);
    }
  }
  assert.deepEqual(wrong, []);
  const north = Data.CACHE.patches.find(patch => patch.id === 27113);
  assert.deepEqual([north.x, north.y, north.maxX, north.maxY], [1733, 3554, 1739, 3559]);
});

test('the Hosidius north allotment is reachable at every tile, including the old cut-off arm (#273)', t => {
  const patch = Data.CACHE.patches.find(p => p.id === 27113);
  const tiles = (cachePlacements().get('27113:0') ?? [])
    .filter(tile => tile.x >= patch.x && tile.x <= patch.maxX && tile.y >= patch.y && tile.y <= patch.maxY);
  assert.equal(tiles.length, 22);
  assert.ok(tiles.some(tile => tile.x === 1739 && tile.y === 3554));
  assert.ok(tiles.some(tile => tile.x === 1739 && tile.y === 3557));
  const { object: interaction, item: itemOnObject } = handlers();
  const f = fixture();
  t.mock.method(core.MapObjects, 'get', () => null);
  const object = { getId: () => patch.id };
  const definition = { getName: () => 'Allotment', getInteractions: () => ['Rake', 'Inspect', 'Guide'] };
  for (const tile of tiles) {
    f.messages.length = 0;
    f.player.getClickDelay().reset(core.World.getProcessCycle() - 100);
    const event = { player: f.player, object, location: { x: tile.x, y: tile.y, z: 0 }, definition, clickType: 2, handled: false };
    interaction(event);
    assert.equal(event.handled, true, `Inspect is handled at ${tile.x},${tile.y}`);
    assert.match(f.messages.join('\n'), /This is an allotment\./, `Inspect works at ${tile.x},${tile.y}`);
  }
  const state = Patches.stateFor(f.player, patch);
  state.weeds = 0;
  f.messages.length = 0;
  f.player.getClickDelay().reset(core.World.getProcessCycle() - 100);
  const seedId = Data.itemId('Potato seed');
  const before = f.player.getInventory().getAmount(seedId);
  const plantEvent = { player: f.player, itemId: seedId, itemSlot: f.player.getInventory().getSlotForItemId(seedId),
    object, location: { x: 1739, y: 3554, z: 0 }, definition, handled: false };
  itemOnObject(plantEvent);
  assert.equal(plantEvent.handled, true, 'using a seed on the old cut-off tile reaches the patch');
  assert.equal(f.player.getInventory().getAmount(seedId), before - 3, 'planting takes three seeds');
});

test('a crop saved under the old Hosidius origin keeps growing after the bounds correction (#273)', () => {
  const patch = Data.CACHE.patches.find(p => p.id === 27113);
  const f = fixture();
  const farm = f.player.getAttribute(Patches.FARM_ATTRIBUTE);
  const legacy = { ...Model.emptyPatch(Date.now(), farm), crop: 'POTATO', stage: 1, status: 'growing' };
  farm.patches['27113:1733:3558:0'] = legacy;
  const saved = Patches.stateFor(f.player, patch);
  assert.equal(saved, legacy);
  assert.equal(farm.patches['27113:1733:3558:0'], undefined);
  assert.equal(farm.patches[Data.patchKey(patch)], legacy);
});
