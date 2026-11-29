# Fozzy the Drunken Dwarf (Motherlode Mine)

Fozzy is an ambient regular of the Motherlode Mine, restored for #133 from the previous
server. He is flavour only: no dialogue, no rewards, no combat.

| | |
| --- | --- |
| NPC id | `50000`, a cache overlay row in `data/definitions/custom-definitions.json` |
| Base definition | `2408` (the cache's colour Drunken Dwarf: models `2974,6019,2983,2979,2992,7045,2985`, `dwarf_drunkready`/`dwarf_drunkwalk`) |
| Name | `Fozzy` |
| Actions | none (the overlay clears all five option slots) |
| Spawn | `3751, 5671, 0`, at the lower level of the mine |
| Wander | radius 3, through the normal NPC movement (clipping respected) |
| Chat | yellow overhead `forceChat`, heard within 15 tiles on the same plane |
| Interval | every 50-150 ticks (30-90 seconds) while a player is nearby, never the same line twice |

The custom row is a separate definition, so the random-event Drunken Dwarf (`322`) and the
cache definition `2408` are untouched. `Fozzy.MotherlodeMine.js` owns the 55-line pool and the
timer; `MotherlodeMine.plugin.js` starts him with the rest of the mine, and the mine's tick loop
drives him (no second timer task). Plugin NPCs are retired on shutdown and the spawn is
`unique: "fozzy"`, so a restart replaces Fozzy instead of adding another one.

While nobody is in earshot he stops talking and re-arms; a player arriving gets the first line
after a full interval. He cannot be talked to or dismissed.

Tests: `server/tests/motherlode-fozzy.test.cjs`.