/**
 * Monkey Madness II's eight side varbits.
 *
 * mm2_progress (varbit 5027) selects the quest's dialogue branch, but the cache drives the NPC
 * and loc transforms this quest shows from sibling varbits: Nieve's tree, Le Smith's position,
 * the Kob/Keef challenges, the handkerchief, Anita's clue, Kruk's trapdoor and the scrawled
 * note. The quest module sends them after every stage change, but a world with Quests off never
 * runs that module, so the Quests-off shim attaches this unit to send them on login and on
 * `quest:stage-changed` too (issues 196/258).
 */
const QUEST_KEY = "monkey_madness_ii";

const VARBIT_READ_NOTE = 5028; // mm2_read_note: 1 once the scrawled note is read
const VARBIT_ANTIAS_CLUE = 5030; // mm2_antias_clue: 1 shows the upper tree branch
const VARBIT_TRACKING_KRUK = 5033; // mm2_tracking_kruk: 1 reveals the trapdoor
const VARBIT_NIEVE_AT_TREE = 5038; // mm2_nieve_at_tree: 1 shows Nieve 7108
const VARBIT_LE_SMITH_POS = 5040; // mm2_le_smith_pos: 1-4 show Le Smith 6806
const VARBIT_FOUND_HANDKERCHIEF = 5039; // 1 tree branch, 2 found
const VARBIT_KOB_CHALLENGE = 5067; // 1 hides the non-combat Kob (1452)
const VARBIT_KEEF_CHALLENGE = 5066; // 1 hides the non-combat Keef (1451)

// The boundaries these varbits switch on, from the quest module's stage table.
const STAGE_STARTED = 5;
const STAGE_HANDKERCHIEF = 10;
const STAGE_ANITA = 15;
const STAGE_DECRYPTED = 25;
const STAGE_ARCHER_ASKED = 65;
const STAGE_KOB_CHALLENGE = 73;
const STAGE_KEEF_CHALLENGE = 75;
const STAGE_SMITH_HUNT = 77;
const STAGE_KING_TOLD_2 = 120;
const STAGE_COMPLETE = 195;

/** Every side varbit's value at `stage`, in the order the quest module sends them. */
function valuesAt(stage) {
  return [
    [VARBIT_NIEVE_AT_TREE, stage >= STAGE_KING_TOLD_2 && stage < STAGE_COMPLETE ? 1 : 0],
    [VARBIT_LE_SMITH_POS, stage >= STAGE_SMITH_HUNT && stage < STAGE_COMPLETE ? 1 : 0],
    [VARBIT_KOB_CHALLENGE, stage === STAGE_KOB_CHALLENGE ? 1 : 0],
    [VARBIT_KEEF_CHALLENGE, stage === STAGE_KEEF_CHALLENGE ? 1 : 0],
    [VARBIT_FOUND_HANDKERCHIEF, stage >= STAGE_HANDKERCHIEF ? 2 : stage >= STAGE_STARTED ? 1 : 0],
    [VARBIT_ANTIAS_CLUE, stage >= STAGE_ANITA ? 1 : 0],
    [VARBIT_TRACKING_KRUK, stage >= STAGE_ARCHER_ASKED ? 1 : 0],
    [VARBIT_READ_NOTE, stage >= STAGE_DECRYPTED ? 1 : 0],
  ];
}

/** Sends the side varbits a player at `stage` should see. */
function send(player, stage) {
  const sender = player.getPacketSender();
  for (const [varbit, value] of valuesAt(stage)) sender.sendVarbit(varbit, value);
}

/**
 * Sends the side varbits on login and whenever the quest's stage changes.
 *
 * A Quests-off world completes the quest by writing the saved stage directly, so the login hook
 * runs after QuestAutoComplete's own login hook and reads the completed stage. Returns `sync` so
 * a caller that also sends them explicitly (the quest module) shares the same values.
 */
function attach(api, { stageOf }) {
  function sync(player) {
    if (!player) return;
    send(player, stageOf(player));
  }

  api.onPlayerLogin(({ player }) => sync(player));
  api.onCustomEvent("quest:stage-changed", ({ player, key }) => {
    if (key === QUEST_KEY) sync(player);
  });
  return { sync };
}

module.exports = {
  attach,
  send,
  valuesAt,
  QUEST_KEY,
  VARBIT_TRACKING_KRUK,
  VARBIT_NIEVE_AT_TREE,
  VARBIT_LE_SMITH_POS,
  VARBIT_FOUND_HANDKERCHIEF,
  VARBIT_ANTIAS_CLUE,
  VARBIT_READ_NOTE,
  VARBIT_KOB_CHALLENGE,
  VARBIT_KEEF_CHALLENGE,
  STAGE_ARCHER_ASKED,
  STAGE_COMPLETE,
};
