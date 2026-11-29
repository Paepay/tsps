/**
 * Kruk's Dungeon entrance (the jungle grass) once Monkey Madness II is complete.
 *
 * The varbits reveal the entrance (see SideVarps.MonkeyMadnessII), but a Quests-off world never
 * runs the quest module's object hooks, so its "Enter the hidden trapdoor?" prompt never opens.
 * This unit supplies the completed quest's entrance for the Quests-off shim and the quest module
 * itself (issue 258). The finished quest's entrance is always open: the destroyed laboratory is
 * the maniacal-monkey hunter area.
 */
const COMPLETE_STAGE = 195;
const JUNGLE_GRASS_MULTI_ID = 28810; // map base id, mm2_secret_entrance_multi
const JUNGLE_GRASS_ID = 28673; // resolved post-quest loc, "Investigate"
const DUNGEON_ENTRY = { x: 2509, y: 9169, z: 1 };
const ENTRANCE_IDS = new Set([JUNGLE_GRASS_ID, JUNGLE_GRASS_MULTI_ID]);

/** The clicked option as the quest module reads it (cache casing, not the packet's lowercase). */
function isInvestigate(event) {
  const actions = event.definition?.getActions?.() ?? [];
  const option = actions[event.clickType - 1] ?? event.option ?? "";
  return typeof option === "string" && option.toLowerCase() === "investigate";
}

/** The completed quest's prompt, landing on the dungeon floor. */
function enter(api, player) {
  api.sendMultiChatboxPrompt(player, "Enter the hidden trapdoor?", "Yes.", () => {
    const { Location } = api.core;
    player.moveTo(new Location(DUNGEON_ENTRY.x, DUNGEON_ENTRY.y, DUNGEON_ENTRY.z));
    player.sendMessage("You enter the Ape Atoll dungeon.");
  }, "No.", () => player.getPacketSender().sendInterfaceRemoval());
}

/** Claims the entrance's Investigate click on a world whose quest module hooks never ran. */
function attach(api, { stageOf }) {
  api.onObjectInteraction((event) => {
    if (!ENTRANCE_IDS.has(event.objectId) || !isInvestigate(event)) return;
    if (stageOf(event.player) < COMPLETE_STAGE) return;
    event.handled = true;
    enter(api, event.player);
  });
  return { enter, isInvestigate };
}

module.exports = { attach, enter, isInvestigate, DUNGEON_ENTRY, JUNGLE_GRASS_ID, JUNGLE_GRASS_MULTI_ID };
