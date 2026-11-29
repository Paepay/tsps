// Run after 'yarn build': node --test tests/ape-atoll-quests-off-platform.test.cjs
// Issue 208: the website's "quests" world setting is compiled by PlatformWorldConfig into
// world.platform.json as plugins.Quests=false. This suite exercises that real snapshot path
// instead of overriding PluginManager, then reads the same Greegrees area the live server uses:
// the switch is false, QuestAutoComplete completes Monkey Madness II at login, and the Ape Atoll
// natives no longer hunt a human.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const platformFile = path.join(os.tmpdir(), `paescape-quests-off-platform-${process.pid}.json`);
fs.writeFileSync(platformFile, JSON.stringify({ plugins: { Quests: false } }));
process.env.PAESCAPE_WORLD_PLATFORM_CONFIG = platformFile;

const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcAggression } = require("../dist/game/entity/impl/npc/NpcAggression");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { toWorldOverlay } = require("../plugins/paescape/PlatformWorldConfig");
const greegrees = require("../plugins/items/Greegrees.plugin");
const QuestAutoComplete = require("../plugins/quests/QuestAutoComplete.plugin.js");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const SPIDER = 5238;
const GUARD = 5275;

let core, player;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  // The real switch, read from the platform snapshot this file wrote.
  assert.equal(PM.getPluginSwitch("Quests"), false, "the platform snapshot turns Quests off");
  greegrees.register(PM.createApi("ApeAtollPlatformGreegrees"));
  QuestAutoComplete.register(PM.createApi("ApeAtollPlatformAutoComplete"));
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  player = new Player(new PlayerSession(channel));
  player.setIndex(9912);
  player.setUsername("apecub");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(2734, 2793, 0));
  player.setNeedsPlacement(false);
  AreaManager.process(player);
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  setLevel(90);
});

after(() => {
  try { fs.unlinkSync(platformFile); } catch { /* already gone */ }
});

function setLevel(level) {
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setCurrentLevel(skill, level);
    player.getSkillManager().setMaxLevel(skill, level);
  }
}

/** Runs the real aggression decision for one real NPC at npcTile against a human at playerTile. */
function hunts(t, npcId, npcTile, playerTile) {
  player.setLocation(new core.Location(...playerTile));
  AreaManager.process(player);
  const creature = core.NPC.create(npcId, new core.Location(...npcTile));
  creature.setSpawnPosition(new core.Location(...npcTile));
  creature.isRegistered = () => true;
  creature.setNeedsPlacement(false);
  creature.setHitpoints(500);
  t.after(() => core.World.unregisterNpcPosition(creature));
  NpcAggression.runAggression(player, [creature]);
  return creature.getCombat().getTarget() === player;
}

test("the website quests setting compiles to plugins.Quests", () => {
  const { overlay } = toWorldOverlay({ quests: false });
  assert.equal(overlay.plugins.Quests, false);
});

test("the platform snapshot is the real Quests switch", () => {
  assert.equal(PM.getPluginSwitch("Quests"), false);
});

test("the real switch path completes Monkey Madness II at login", () => {
  const mm2 = QuestRuntime.getRegisteredQuests().find((quest) => quest.key === "monkey_madness_ii");
  assert.ok(mm2, "the definition is registered by QuestAutoComplete");
  assert.equal(mm2.getStage(player), 195);
  const request = { player, key: "monkey_madness_ii", complete: null };
  PM.emitCustomEvent("quest:is-complete", request);
  assert.equal(request.complete, true);
});

test("Ape Atoll natives are passive through the real switch path", (t) => {
  assert.equal(hunts(t, SPIDER, [2734, 2792, 0], [2734, 2793, 0]), false, "spider 5238");
  assert.equal(hunts(t, GUARD, [2788, 2778, 0], [2788, 2779, 0]), false, "monkey guard 5275");
});
