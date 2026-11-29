// Run after `yarn build`: node --test tests/quests-off-content-parity.test.cjs
// Quests-off worlds complete every quest without playing it. Side varbits and content that
// only the quest module's own login hooks used to restore must still be live: entrances,
// shortcuts, the Death Altar door, the monastery entrance and Jossik's post-quest shop.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Quests = require("../plugins/quests/Quests.plugin.js");
const QuestAutoComplete = require("../plugins/quests/QuestAutoComplete.plugin.js");
const DragonSlayerQuests = require("../plugins/quests/DragonSlayer.Quests.js");
const LostTribeQuests = require("../plugins/quests/LostTribe.Quests.js");
const PlagueCityQuests = require("../plugins/quests/PlagueCity.Quests.js");

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
});

function coreWithQuestSwitch(enabled) {
  const core = PluginManager.getCoreApi();
  const overridden = Object.create(core);
  Object.defineProperty(overridden, "PluginManager", {
    value: { getPluginSwitch: (name) => name === "Quests" ? enabled : undefined },
  });
  Object.defineProperty(overridden, "WorldDefinition", { value: { isMembersWorld: () => true } });
  return overridden;
}

function recordingApi(core) {
  const hooks = { login: [], custom: new Map(), objectInteraction: [], objectFirstClick: new Map(), npcs: [] };
  const api = {
    core,
    log: () => {},
    getPluginConfig: (_key, fallback) => fallback,
    persistAttribute: (key, value) => PlayerSave.persistAttribute(key, value),
    onPlayerLogin: (handler) => hooks.login.push(handler),
    onCustomEvent: (name, handler) => hooks.custom.set(name, [...(hooks.custom.get(name) ?? []), handler]),
    emitCustomEvent: (name, event) => {
      for (const handler of hooks.custom.get(name) ?? []) handler(event);
    },
    onObjectInteraction: (handler) => hooks.objectInteraction.push(handler),
    onObjectFirstClick: (id, handler) => hooks.objectFirstClick.set(id, handler),
    spawnNpc: (definition) => {
      const npc = { ...definition, isRegistered: () => true, getId: () => definition.id };
      hooks.npcs.push(npc);
      return npc;
    },
  };
  // QuestAutoComplete also attaches every .Quests.js shim; those register additional hook
  // kinds we do not exercise here, so unknown methods become no-ops.
  const proxied = new Proxy(api, {
    get(target, property) {
      if (property in target) return target[property];
      return typeof property === "string" ? () => undefined : undefined;
    },
  });
  return { api: proxied, hooks };
}

function fakePlayer() {
  const attributes = new Map();
  const varbits = new Map();
  const varps = new Map();
  const sent = [];
  let position = { x: 2720, y: 2765, z: 0 };
  const sender = {
    sendConfig: (id, value) => { varps.set(id, value); sent.push(["config", id, value]); return sender; },
    sendVarbit: (id, value) => { varbits.set(id, value); sent.push(["varbit", id, value]); return sender; },
    sendSound: () => sender,
    sendSoundEffect: () => sender,
    sendInterfaceFlagsRange: () => sender,
    getVarbit: (id) => varbits.get(id) ?? 0,
    getVarp: (id) => varps.get(id) ?? 0,
  };
  return {
    attributes, sent, varbits, varps,
    get position() { return position; },
    isPlayerBot: () => false,
    getPacketSender: () => sender,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => ({ getX: () => position.x, getY: () => position.y, getZ: () => position.z }),
    moveTo: (next) => { position = { x: next.getX(), y: next.getY(), z: next.getZ() }; },
    getArea: () => null,
    getBanks: () => [],
    getInventory: () => ({ contains: () => false, getAmount: () => 0, adds: () => true, deleteNumber: () => 0, getFreeSlots: () => 28 }),
    getEquipment: () => ({ getItems: () => [] }),
    sendMessage: (message) => sent.push(["message", message]),
    isRegistered: () => true,
    getCombat: () => ({ reset() {} }),
    getForceMovement: () => null,
    setForceMovement: () => {},
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }),
    performGraphic: () => {},
  };
}

test("every quest still registers on a Quests-off world", () => {
  const { api } = recordingApi(coreWithQuestSwitch(false));
  QuestAutoComplete.register(api);
  assert.equal(QuestRuntime.getRegisteredQuests().length, Quests.QUESTS.length);
});

test("Quests-off completion restores the side varbits that gate visible content", () => {
  const { api } = recordingApi(coreWithQuestSwitch(false));
  QuestAutoComplete.register(api);
  const player = fakePlayer();
  QuestRuntime.completeAllQuests(player);
  const v = (id) => player.varbits.get(id) ?? 0;

  assert.equal(v(3826), 1, "Observatory kitchen gate unlocked");
  assert.equal(v(3393), 5, "Great Brain Robbery monastery entrance blown open");
  assert.equal(v(1158), 1, "Mourning's End II light door open");
  assert.equal(v(8467), 1, "Mourning's End II Thorgel revealed");
  assert.equal(v(538), 1, "Lost Tribe deep hole dug");
  assert.equal(v(3741), 1, "Dragon Slayer Crandor shortcut open");
  assert.equal(v(1785), 1, "Plague City tunnel dug");
  assert.equal(v(1787), 2, "Plague City pipe opened");
  assert.equal(v(35), 1, "Horror from the Deep basement door open");
  for (const id of [36, 37, 38, 46, 47, 48, 43, 41, 42, 40, 44, 45]) {
    assert.equal(v(id), 1, `Horror from the Deep auxiliary flag varbit ${id}`);
  }
  assert.equal(v(7917), 1, "Arceuus page added to Kharedst's memoirs");
  assert.equal(v(7918), 1, "Hosidius page added to Kharedst's memoirs");
});

test("the side varbits survive the quest stage varps written afterwards", () => {
  const { api } = recordingApi(coreWithQuestSwitch(false));
  QuestAutoComplete.register(api);
  const player = fakePlayer();
  QuestRuntime.completeAllQuests(player);
  // The final write to each varbit must be the restored value, not a quest/parent varp.
  const last = (id) => [...player.sent].reverse().find((entry) => entry[0] === "varbit" && entry[1] === id);
  assert.equal(last(1787)[2], 2);
  assert.equal(last(1785)[2], 1);
  assert.equal(last(3826)[2], 1);
  assert.equal(last(7917)[2], 1, "Arceuus memoir teleport survives the quest varps");
  assert.equal(last(7918)[2], 1, "Hosidius memoir teleport survives the quest varps");
});

test("Dragon Slayer's Crandor wall is clickable on a Quests-off world", () => {
  const { api } = recordingApi(PluginManager.getCoreApi());
  DragonSlayerQuests(api);
  const player = fakePlayer();
  let doorOpened = null;
  api.onCustomEvent("door:open", (event) => { doorOpened = event; });
  const object = { getId: () => DragonSlayerQuests.CRANDOR_SHORTCUT, getLocation: () => ({ getX: () => 2836, getY: () => 9600, getZ: () => 0 }) };
  const event = { player, object, handled: false };
  DragonSlayerQuests.crossCrandorShortcut(event);
  assert.equal(event.handled, true);
  assert.equal(player.varbits.get(3741), 1);
  assert.equal(doorOpened?.object, object, "the shared door plugin carries the player across");
});

test("the Lost Tribe deep hole crosses both ways on a Quests-off world", () => {
  const { api } = recordingApi(PluginManager.getCoreApi());
  LostTribeQuests(api);
  const location = { getX: () => 3224, getY: () => 9601, getZ: () => 0 };
  const north = fakePlayer();
  north.moveTo({ getX: () => 3224, getY: () => 9600, getZ: () => 0 });
  assert.equal(LostTribeQuests.stepThrough({ player: north, objectId: LostTribeQuests.HOLE_ID, location }), true);
  assert.deepEqual([north.getLocation().getX(), north.getLocation().getY()], [3224, 9603]);

  const south = fakePlayer();
  south.moveTo({ getX: () => 3224, getY: () => 9602, getZ: () => 0 });
  assert.equal(LostTribeQuests.stepThrough({ player: south, objectId: LostTribeQuests.HOLE_ID, location }), true);
  assert.deepEqual([south.getLocation().getX(), south.getLocation().getY()], [3224, 9599]);
});

test("Plague City's mud pile and dug hole enter West Ardougne on a Quests-off world", () => {
  const { api } = recordingApi(PluginManager.getCoreApi());
  PlagueCityQuests(api);
  const pile = fakePlayer();
  assert.equal(PlagueCityQuests.climb({
    player: pile, objectId: PlagueCityQuests.MUD_PILE_ID, option: "Climb",
    location: { getX: () => 2519, getY: () => 9759, getZ: () => 0 },
  }), true);
  assert.deepEqual([pile.getLocation().getX(), pile.getLocation().getY()], [2566, 3331]);

  const hole = fakePlayer();
  assert.equal(PlagueCityQuests.climb({
    player: hole, objectId: 11418, option: "Climb-down",
    location: { getX: () => 2566, getY: () => 3332, getZ: () => 0 },
  }), true);
  assert.deepEqual([hole.getLocation().getX(), hole.getLocation().getY()], [2518, 9759]);
});
