# Ruinous Powers

The Ruinous Powers prayer book comes from the Trailblazer Reloaded tier 6 relic of the same
name. Choosing the relic grants the untradeable **Ruinous powers** book (item 28775; the Deadman
variant is 33010). Its **Change Prayerbook** option alternates the Prayer tab between the
standard book and the Ruinous book, and only works while the character still holds the relic.
See the [Ruinous Powers wiki page](https://oldschool.runescape.wiki/w/Ruinous_Powers).

The open book is the `prayer:book` attribute: 0 is standard, 1 is Ruinous. Switching sends
varbit 14826, which the client draws the tab from, and ends every active prayer because the two
books share the tab's children 9-32 with different meanings. The book persists across login and
is redrawn from the attribute.

## Prayers

Levels, drain effects and varbits are the Wiki table and the client's `VarbitID` (obj params
1752-1754). The ids are the `PrayerHandler.RUINOUS_*` constants, 30 through 53.

| Prayer | Level | Drain | Varbit |
| --- | --- | --- | --- |
| Rejuvenation | 60 | 4 | 14840 |
| Ancient Strength | 61 | 18 | 14829 |
| Ancient Sight | 62 | 18 | 14830 |
| Ancient Will | 63 | 18 | 14831 |
| Protect Item | 65 | 18 | 14966 |
| Grace | 66 | 1 | 14841 |
| Dampen Magic | 67 | 14 | 14964 |
| Dampen Ranged | 69 | 14 | 14963 |
| Dampen Melee | 71 | 14 | 14962 |
| Trinitas | 72 | 22 | 14832 |
| Berserker | 74 | 2 | 14844 |
| Purge | 75 | 18 | 14839 |
| Metabolise | 77 | 12 | 14843 |
| Rebuke | 78 | 12 | 14850 |
| Vindication | 80 | 9 | 14851 |
| Decimate | 82 | 28 | 14833 |
| Annihilate | 84 | 28 | 14834 |
| Vaporise | 86 | 28 | 14835 |
| Fumus' Vow | 87 | 14 | 14845 |
| Umbra's Vow | 88 | 14 | 14847 |
| Cruor's Vow | 89 | 14 | 14846 |
| Glacies' Vow | 90 | 14 | 14848 |
| Wrath | 91 | 3 | 14842 |
| Intensify | 92 | 28 | 14965 |

The offensive prayers share one slot: only one may be active. Dampen Magic, Ranged and Melee
replace Protect from Magic, Missiles and Melee against that combat style.

## Effects

Rejuvenation regenerates hitpoints three times as fast as natural regen. The offensive prayers
change the melee, ranged and magic accuracy and max-hit numbers; Trinitas, Decimate, Annihilate
and Vaporise use the Wiki percentages. Ancient Strength/Sight/Will are the early-tier boosts.
Berserker stretches stat boosts like Preserve, Metabolise takes a tick off the post-food attack
delay, Rebuke adds 10% to ring-of-suffering recoil, and Ruinous Protect Item is the fourth
kept item alongside the standard prayer.

The four Vows apply on a landed hit: Umbra's Vow drains 5% of the damage from the target's
Defence, Glacies' Vow does the same to a monster's Magic, and both cap the total drain against
one target at 15% of its base level. Purge drains a third of the damage from both players'
Prayer. Cruor's Vow heals 3 and costs 3 Prayer on the killing blow. Wrath is the Retribution
death blast over a 5x5 instead of the eight adjacent tiles.

Ours: the projectiles and timings of the Vow effects follow the existing combat hit path rather
than a separately animated projectile, and the drain cap is tracked per target across hits for
the life of the target. The remaining numbers are the Wiki's.
