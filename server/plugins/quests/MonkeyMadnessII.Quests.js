/**
 * Monkey Madness II's Quests-off hooks: the side varbits and Zooknock's replacements.
 *
 * QuestAutoComplete marks the quest complete (stage 195) but leaves the quest module's hooks
 * behind a definition-only proxy, so its login and stage-change varbit syncs never run. The
 * shared side-varp unit sends all eight varbits (Kruk's trapdoor 5033 included) on login and on
 * `quest:stage-changed` (issue 258). NpcDialogues still plays the canonical post-quest
 * transcript, whose "already have one of those" branches were unresolved and therefore always
 * taken; the shared reclaim unit supplies the same ownership conditions and hand-outs as the
 * Quests world (issue 196).
 */
const QuestRuntime = require("./QuestRuntime");
const SideVarps = require("./monkeymadnessii/SideVarps.MonkeyMadnessII");
const KrukEntrance = require("./monkeymadnessii/Entrance.MonkeyMadnessII");
const ZooknockReclaims = require("./monkeymadnessii/ZooknockReclaims.MonkeyMadnessII");

module.exports = function attachMonkeyMadnessIIQuests(api) {
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "monkey_madness_ii");
  if (!quest) return false;
  const stageOf = (player) => quest.getStage(player);
  SideVarps.attach(api, { stageOf });
  KrukEntrance.attach(api, { stageOf });
  ZooknockReclaims.attach(api, { stageOf });
  return true;
};
