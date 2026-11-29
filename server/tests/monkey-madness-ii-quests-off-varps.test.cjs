// Run after 'yarn build': node --test tests/monkey-madness-ii-quests-off-varps.test.cjs
// Issue 258: a Quests-off world (Level-Up) completes Monkey Madness II at login, but the Quests
// plugin is off, so MonkeyMadnessII.Quest.js never runs its login hook. Varbit 5033
// (mm2_tracking_kruk) therefore stayed 0 and Kruk's dungeon entrance (28810 -> 28673
// Investigate) never appeared. The Quests-off shim now attaches the shared side-varp unit, which
// sends all eight MM2 side varbits on login and on quest:stage-changed.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const QuestAutoComplete = require("../plugins/quests/QuestAutoComplete.plugin.js");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const SideVarps = require("../plugins/quests/monkeymadnessii/SideVarps.MonkeyMadnessII");
const KrukEntrance = require("../plugins/quests/monkeymadnessii/Entrance.MonkeyMadnessII");

let player;
let quest;
let core;
const sent = new Map();
const prompts = [];

function channel() {
  return {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  // The real world switch a Quests-off world runs with, without a platform snapshot on disk.
  const overridden = Object.create(core);
  Object.defineProperty(overridden, "PluginManager", {
    value: { getPluginSwitch: (name) => (name === "Quests" ? false : undefined) },
  });
  Object.defineProperty(overridden, "WorldDefinition", { value: { isMembersWorld: () => true } });
  const real = PM.createApi("MonkeyMadnessIIQuestsOffVarps");
  const api = new Proxy(real, {
    get(target, property) {
      if (property === "core") return overridden;
      if (property === "sendMultiChatboxPrompt") {
        return (promptPlayer, question, yesLabel, onYes) => {
          prompts.push({ player: promptPlayer, question, yesLabel, onYes });
        };
      }
      const value = target[property];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  QuestAutoComplete.register(api);
  quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "monkey_madness_ii");
  assert.ok(quest, "the Quests-off definition registers Monkey Madness II");

  player = new Player(new PlayerSession(channel()));
  player.setIndex(9913);
  player.setUsername("mm2off");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(2807, 2785, 0));
  player.setNeedsPlacement(false);
  const sender = player.getPacketSender();
  const realSendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => {
    sent.set(id, value);
    return realSendVarbit(id, value);
  };
  PM.emitPlayerLogin({ player, username: player.getUsername() });
});

test("QuestAutoComplete completes Monkey Madness II at login on a Quests-off world", () => {
  assert.equal(quest.getStage(player), SideVarps.STAGE_COMPLETE);
});

test("varbit 5033 is 1 after login, so Kruk's trapdoor is revealed", () => {
  assert.equal(sent.get(SideVarps.VARBIT_TRACKING_KRUK), 1);
});

test("login sends every MM2 side varbit for the completed stage", () => {
  assert.deepEqual(SideVarps.valuesAt(SideVarps.STAGE_COMPLETE), [
    [SideVarps.VARBIT_NIEVE_AT_TREE, 0],
    [SideVarps.VARBIT_LE_SMITH_POS, 0],
    [SideVarps.VARBIT_KOB_CHALLENGE, 0],
    [SideVarps.VARBIT_KEEF_CHALLENGE, 0],
    [SideVarps.VARBIT_FOUND_HANDKERCHIEF, 2],
    [SideVarps.VARBIT_ANTIAS_CLUE, 1],
    [SideVarps.VARBIT_TRACKING_KRUK, 1],
    [SideVarps.VARBIT_READ_NOTE, 1],
  ]);
  for (const [varbit, value] of SideVarps.valuesAt(SideVarps.STAGE_COMPLETE)) {
    assert.equal(sent.get(varbit), value, `varbit ${varbit}`);
  }
});

test("varbit 5033 is still 0 below STAGE_ARCHER_ASKED", () => {
  quest.setStage(player, SideVarps.STAGE_ARCHER_ASKED - 1);
  PM.emitCustomEvent("quest:stage-changed", { player, key: "monkey_madness_ii", stage: SideVarps.STAGE_ARCHER_ASKED - 1 });
  assert.equal(sent.get(SideVarps.VARBIT_TRACKING_KRUK), 0);
});

test("varbit 5033 turns 1 at STAGE_ARCHER_ASKED on a stage change", () => {
  quest.setStage(player, SideVarps.STAGE_ARCHER_ASKED);
  PM.emitCustomEvent("quest:stage-changed", { player, key: "monkey_madness_ii", stage: SideVarps.STAGE_ARCHER_ASKED });
  assert.equal(sent.get(SideVarps.VARBIT_TRACKING_KRUK), 1);
});

test("another quest's stage change does not resend MM2 varbits", () => {
  quest.setStage(player, SideVarps.STAGE_ARCHER_ASKED - 1);
  PM.emitCustomEvent("quest:stage-changed", { player, key: "monkey_madness_ii", stage: SideVarps.STAGE_ARCHER_ASKED - 1 });
  assert.equal(sent.get(SideVarps.VARBIT_TRACKING_KRUK), 0);
  PM.emitCustomEvent("quest:stage-changed", { player, key: "cook_s_assistant", stage: 2 });
  assert.equal(sent.get(SideVarps.VARBIT_TRACKING_KRUK), 0, "the unrelated key is ignored");
});

test("the completed entrance is visible and enterable on a Quests-off world", () => {
  quest.setStage(player, SideVarps.STAGE_COMPLETE);
  prompts.length = 0;
  player.setLocation(new core.Location(2714, 2789, 0));
  const grass = new core.GameObject(KrukEntrance.JUNGLE_GRASS_MULTI_ID, new core.Location(2714, 2788, 0), 10, 0, null);
  const handled = PM.emitObjectInteraction({
    player,
    object: grass,
    objectId: KrukEntrance.JUNGLE_GRASS_MULTI_ID,
    option: "Investigate",
    clickType: 2,
    location: { x: 2714, y: 2788, z: 0 },
    handled: false,
  });
  assert.equal(handled, true, "the Quests-off shim claims the entrance click");
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].question, "Enter the hidden trapdoor?");
  prompts[0].onYes();
  const location = player.getLocation();
  assert.deepEqual([location.getX(), location.getY(), location.getZ()], [2509, 9169, 1]);
});

test("the entrance click is left alone below the completed quest", () => {
  quest.setStage(player, SideVarps.STAGE_ARCHER_ASKED);
  prompts.length = 0;
  const grass = new core.GameObject(KrukEntrance.JUNGLE_GRASS_ID, new core.Location(2714, 2788, 0), 10, 0, null);
  const handled = PM.emitObjectInteraction({
    player,
    object: grass,
    objectId: KrukEntrance.JUNGLE_GRASS_ID,
    option: "Investigate",
    clickType: 2,
    location: { x: 2714, y: 2788, z: 0 },
    handled: false,
  });
  assert.equal(handled, false);
  assert.equal(prompts.length, 0);
  quest.setStage(player, SideVarps.STAGE_COMPLETE);
});
