/**
 * Pirate's Treasure's boats when Quests is off.
 *
 * QuestAutoComplete marks the quest complete, but the quest module is loaded through a
 * definition-only proxy, so its fare conditions, sail actions and Travel options never
 * register (issue 219). The shared boat unit supplies the same checks and crossings; the
 * variant hook picks the post-quest transcripts the quest module would have selected.
 */
const { attachBoats } = require("./quests/PiratesTreasure.Quest");

module.exports = function attachPiratesTreasureQuests(api) {
  const { NpcIdentifiers } = api.core;
  const boats = attachBoats(api);
  const customsOfficers = new Set([NpcIdentifiers.CUSTOMS_OFFICER, NpcIdentifiers.CUSTOMS_OFFICER_2]);
  const captains = new Set([NpcIdentifiers.CAPTAIN_TOBIAS, NpcIdentifiers.CAPTAIN_TOBIAS_2]);

  api.onNpcDialogueVariant(({ npcId }) => {
    if (captains.has(npcId)) {
      return { page: "Captain Tobias", variant: "standard-dialogue-after-completing-pandemonium" };
    }
    if (customsOfficers.has(npcId)) {
      return { page: "Customs officer", variant: "standard-dialogue-after-completing-pirate-s-treasure" };
    }
    return null;
  });
  api.onPlayerLogout(({ player }) => boats.cleanup(player));
  api.onServerShutdown(() => boats.landEveryone());
  return true;
};
