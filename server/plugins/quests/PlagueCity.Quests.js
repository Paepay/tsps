/**
 * West Ardougne's sewer entrance when Quests is off.
 *
 * Plague City keeps the mud pile (2533), its two mud-patch/hole transforms (2531, 11418,
 * 11417 and multiloc 2532) and the corresponding varbits in its quest module. QuestAutoComplete
 * completes the quest but leaves those handlers behind a definition-only proxy, so the pile and
 * the dug hole are plain scenery. Every quest counts complete here, so the post-quest route is
 * restored: the mud pile climbs into Edmond's garden and the dug hole drops back into the sewer.
 */
const MUD_PILE_ID = 2533; // ObjectIdentifiers.MUD_PILE_2
const MUD_PATCH_IDS = new Set([2531, 2532, 11417, 11418]);
const MUD_PILE_TILE = { x: 2519, y: 9759, z: 0 };
const MUD_PILE_TOP = { x: 2566, y: 3331, z: 0 };
const SEWER_LANDING = { x: 2518, y: 9759, z: 0 };

let core;

function position(value) {
  if (!value) return null;
  return {
    x: value.getX?.() ?? value.x,
    y: value.getY?.() ?? value.y,
    z: value.getZ?.() ?? value.z ?? 0,
  };
}

function onMudPatch(at) {
  return at && at.x === 2566 && at.z === 0 && at.y >= 3331 && at.y <= 3333;
}

function climb(event) {
  if (event.handled || !event.player) return false;
  const id = event.objectId ?? event.object?.getId?.();
  const at = position(event.location ?? event.object?.getLocation?.());
  if (typeof id !== "number" || !at) return false;
  const option = String(event.option ?? "").toLowerCase().replace(/[\s_]/g, "-");
  if (id === MUD_PILE_ID && at.x === MUD_PILE_TILE.x && at.y === MUD_PILE_TILE.y && at.z === 0
    && option.startsWith("climb")) {
    event.player.moveTo(new core.Location(MUD_PILE_TOP.x, MUD_PILE_TOP.y, MUD_PILE_TOP.z));
    return true;
  }
  if (MUD_PATCH_IDS.has(id) && onMudPatch(at) && option.startsWith("climb")) {
    event.player.moveTo(new core.Location(SEWER_LANDING.x, SEWER_LANDING.y, SEWER_LANDING.z));
    return true;
  }
  return false;
}

module.exports = function attachPlagueCityQuests(pluginApi) {
  core = pluginApi.core;
  pluginApi.onObjectInteraction((event) => {
    if (!event.handled && climb(event)) event.handled = true;
  });
};

module.exports.climb = climb;
module.exports.MUD_PILE_ID = MUD_PILE_ID;
module.exports.MUD_PATCH_IDS = MUD_PATCH_IDS;
module.exports.MUD_PILE_TILE = MUD_PILE_TILE;
module.exports.MUD_PILE_TOP = MUD_PILE_TOP;
module.exports.SEWER_LANDING = SEWER_LANDING;
