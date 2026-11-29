// Run after `yarn build`: node --test tests/construction-bagged-plant-use.test.cjs
//
// Issue 261: using a bagged plant on its own garden space did nothing ("Nothing interesting
// happens.") even though Build on that space could plant it. The use now opens the space's build
// menu, and that menu's row plants the tree (the bag is used, the can loses a charge, Construction
// and Farming experience arrive). A bagged plant on a space that doesn't take it, and a non-plant
// that isn't a hammer or saw, still fall through. Real engine: every plugin loaded, a real Player
// and a real seeded house with a garden.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, C, House, Instance, GardenPlants, Data, FarmingData, I, Skill;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  I = core.ItemIdentifiers;
  Skill = core.Skill;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  GardenPlants = require("../plugins/skills/construction/GardenPlants.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  FarmingData = require("../plugins/skills/farming/Data.Farming");
  FarmingData.initializeFarmingData();
});
after(() => PM.emitServerShutdown({}));

const BAGGED_MAGIC_TREE = () => Data.BUILDABLE_BY_KEY.get("BIG_MAGIC_TREE").materials
  .find((material) => GardenPlants.isBaggedPlant(material.itemId)).itemId;

let nextIndex = 2610;
function ownerInHouse(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`planter${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const sent = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendInterface", (id) => { sent.push({ modal: id }); return sender; });
  t.after(() => {
    try { House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  const save = Instance.createDefaultHouseSave();
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  for (const skill of [Skill.CONSTRUCTION, Skill.FARMING]) {
    player.getSkillManager().setCurrentLevel(skill, 99, false);
    player.getSkillManager().setMaxLevel?.(skill, 99, false);
  }
  const inventory = player.getInventory();
  inventory.add(new core.Item(I.HAMMER), false).add(new core.Item(I.SAW), false);
  inventory.add(new core.Item(BAGGED_MAGIC_TREE(), 1), false);
  inventory.add(new core.Item(FarmingData.itemId("Watering can(8)")), false);
  assert.equal(House.enterHouse(player, true), true);
  const house = House.houseFor(player);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  return { player, sent, house, inventory };
}

/** The world tile and template object id of a garden space, found through the real house. */
function gardenHotspot(house, hotspotKey) {
  const ids = [...new Set(house.hotspotPlacements("GARDEN", hotspotKey).map((placement) => placement.id))];
  assert.ok(ids.length > 0, `the garden has a ${hotspotKey} space`);
  for (const objectId of ids) {
    for (let x = house.allocation.baseX; x < house.allocation.baseX + 128; x++) {
      for (let y = house.allocation.baseY; y < house.allocation.baseY + 128; y++) {
        const target = house.getFurnitureTarget({ x, y, z: 1 }, objectId);
        if (target?.hotspotKey === hotspotKey) return { objectId, location: { x, y, z: 1 }, target };
      }
    }
  }
  assert.fail(`no world tile for the garden's ${hotspotKey} space`);
}

const itemOn = (player, itemId, spot) =>
  House.onItemOnObject({ player, itemId, objectId: spot.objectId, location: spot.location });

test("a bagged magic tree is a bagged plant, and a hammer is not", () => {
  assert.equal(GardenPlants.isBaggedPlant(BAGGED_MAGIC_TREE()), true);
  assert.equal(GardenPlants.isBaggedPlant(I.HAMMER), false);
});

test("using a bagged magic tree on its garden space opens that space's build menu (issue 261)", (t) => {
  const { player, sent, house } = ownerInHouse(t);
  const spot = gardenHotspot(house, "BIG_TREE");
  sent.length = 0;
  assert.equal(itemOn(player, BAGGED_MAGIC_TREE(), spot), true);
  assert.ok(sent.some((entry) => entry.modal === C.getInterfaceId("poh_furniture_creation")),
    "the garden space's build menu opened instead of falling through");
});

test("the magic tree row plants it: the bag and a can charge go, both skills get experience", (t) => {
  const { player, sent, house, inventory } = ownerInHouse(t);
  const spot = gardenHotspot(house, "BIG_TREE");
  const bagged = BAGGED_MAGIC_TREE();
  const xp = (skill) => player.getSkillManager().getExperience(skill);
  const before = { construction: xp(Skill.CONSTRUCTION), farming: xp(Skill.FARMING) };
  assert.equal(itemOn(player, bagged, spot), true);
  const iface = C.getInterfaceId("poh_furniture_creation");
  const existing = house.getFurnitureAtTarget(spot.target)?.buildableKey;
  const choices = House.hotspotChoices(spot.target.hotspotKey)
    .filter((buildable) => !buildable.hidden || buildable.materials.some((material) => material.source === existing));
  const row = choices.findIndex((buildable) => buildable.key === "BIG_MAGIC_TREE") + 1;
  assert.ok(row > 0, "the magic tree is a row in the menu");
  assert.equal(PM.emitInterfaceActionClick({
    player, buttonId: (iface << 16) | 2, groupId: iface, childId: 2, action: row, opId: row, handled: false,
  }), true);
  assert.equal(house.getFurnitureAtTarget(spot.target)?.buildableKey, "BIG_MAGIC_TREE");
  assert.equal(inventory.getAmount(bagged), 0, "the bagged tree is used");
  assert.equal(inventory.getAmount(FarmingData.itemId("Watering can(8)")), 0);
  assert.equal(inventory.getAmount(FarmingData.itemId("Watering can(7)")), 1, "one can charge is used");
  const magicTree = Data.BUILDABLE_BY_KEY.get("BIG_MAGIC_TREE");
  assert.equal(xp(Skill.CONSTRUCTION) - before.construction, magicTree.experience);
  assert.equal(xp(Skill.FARMING) - before.farming, magicTree.experience);
  assert.ok(sent.some((entry) => entry.modal === iface));
});

test("a bagged plant on a space that does not take it does nothing", (t) => {
  const { player, sent, house } = ownerInHouse(t);
  const spot = gardenHotspot(house, "CENTERPIECE");
  sent.length = 0;
  assert.equal(itemOn(player, BAGGED_MAGIC_TREE(), spot), false);
  assert.equal(sent.some((entry) => entry.modal === C.getInterfaceId("poh_furniture_creation")), false);
});

test("the hammer path still opens the build menu", (t) => {
  const { player, sent, house } = ownerInHouse(t);
  const spot = gardenHotspot(house, "BIG_TREE");
  sent.length = 0;
  assert.equal(itemOn(player, I.HAMMER, spot), true);
  assert.ok(sent.some((entry) => entry.modal === C.getInterfaceId("poh_furniture_creation")));
});