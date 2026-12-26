# SvS Points Planner

The button on the Points Calculator opens a planner: choose what to do, enter resources and bonuses, set building levels, and it lists the upgrades that can be finished and their SvS Prep points. Research and Train Troops are placeholders marked "Coming soon".

## Points

Read from `svsprep` in `data/events.json`, so they are kept in one place: Fire Crystal 2,000, Refined Fire Crystal 30,000, one minute of speedup 30. They are the same on Days 1, 2 and 5. Power gained by building earns no SvS points. Daily targets come from the same event's `targets`.

Crystals and speedups score when they are used, so an upgrade that is started but not finished still scores. The planner mentions this as a tip and keeps it out of the total.

## How it decides

- **Smart suggestion**: Furnace first, with the buildings it needs, because it limits every other building. Then troop camps, Embassy and Command Center, War Academy, Infirmary, Research Center, and the rest. Within a group the lowest building goes first, one full level at a time. This order is our reading of "strategic growth", not a rule from the game. It is written on the page too, so change both.
- **One building**: each building alone with everything the player has, sorted by points.
- **Several buildings**: only the chosen ones, lowest first.
- The shortage for the next upgrade is counted against what is left after the whole plan, so it agrees with the "Left over" column.
- A plan only counts upgrades that finish. Construction speedups are used before general ones.
- The construction bonuses are all optional. See the next section.

## Construction bonuses

| Bonus | Value | How it works |
| --- | --- | --- |
| City Growth Bonus | typed by the player | Construction Speed under Growth in the game's Bonus Overview |
| President Skill: Mercantilism | +10% speed | Whole state, 24 hours |
| Chief Order: Double Time | −20% time | Upgrades started in its 5 minutes |
| Pet Skill: Builder's Aide | +5 / 7 / 9 / 12 / 15% speed | Upgrades started in its 5 minutes |
| Vice President | +10% speed, +15% under a Supreme President | While holding the seat, in 30-minute slots. +10% confirmed in the game by the alliance; +15% comes from guides only |
| Agnes: Project Management | −2 / 3 / 4 / 6 / 8 hours | Every upgrade, steps like FC 9-1 included |
| Zinman: Bastionist | −3% resources and +3% speed per level | Not on crystals |
| Valeria: Well Prepared | +2% SvS points per level | |

Minutes = base ÷ (1 + all speed) × 0.8 with Double Time − Agnes, never below zero. Speed bonuses add up with each other.

The Bonus Overview number includes buffs that are running, as plain percentage points. The alliance confirmed it in the game with the Vice President seat on 26 December 2026: Construction Speed and Research Speed both read 105.80%, and Construction Speed had read 95.80% before. For Builder's Aide and Mercantilism it rests on WoS Guru and TGA's calculator. So the page asks which of the three were running when the player read the number, takes them off, and adds the ones chosen for the plan. WoS Guru says the number also includes Zinman's speed, so his counts by itself only when the permanent bonus is lower than his.

Sources, 26 December 2026: values from `whiteout-survival-data` and WoS Guru's calculator, which agree on all of them. Second opinions: Heaven Guardian (Builder's Aide, Double Time, Zinman, Vice President 10% and 15%), TGA's calculator (Mercantilism, Agnes, Builder's Aide, Double Time), Whiteout Survival Wiki (Vice President 10% and 15%). The formula is WoS Guru's. Heaven Guardian confirms the division and that Double Time is separate. Taking Agnes's hours off last rests on WoS Guru alone.

`images/find-power.png` and `images/find-speed.png` are cropped from the alliance's screenshots. The player's picture and power number are replaced.

## Where the numbers come from

`data/buildings.json` holds 15 buildings. Furnace levels start at 10. `tools/build_buildings.py` writes it from the npm package `whiteout-survival-data` 0.13.0 (MIT, `docs/licenses/whiteout-survival-data.txt`):

    npm pack whiteout-survival-data@0.13.0
    python3 tools/build_buildings.py <unpacked package>/data/chief/buildings.json

Checked on 26 December 2026:

- WoS Guru's calculator (game version 1.34.19): 627 levels compared. Four differ, each by one minute.
- WoSTools' building calculator, the alliance's chosen source, read by Claude in the user's desktop browser, building by building. The alliance's own example, Furnace FC 9 to FC 10, matches exactly.
- Both sites agree against the package on two points, which the script corrects: camps and War Academy FC8 cost 18 Refined Fire Crystals per step, and War Academy FC4-1 to FC5 cost 8.4M coal.
- What the Furnace needs first comes from WoS Guru and WoS Atlas.

Not confirmed:

- Sawmill and Coal Mine were not opened on WoSTools. Their values equal Hunter's Hut and Iron Mine, which were.
- FC1 of Hunter's Hut, Sawmill, Coal Mine and Iron Mine is left out: only one source lists it.
- Turkish, Indonesian and Italian building names, and Storehouse, Hunter's Hut, Sawmill, Barricade and most mine names in the other languages, are our own translations.

WoSTools' terms bar bots and WoS Guru's bar bulk copying. Use them to check values, a page at a time, never as an automatic source.

## Checks

    python3 tools/validate_data.py
    node tools/check_planner.js 45

The second one replays each plan for random players and checks costs, prerequisites, points and leftovers, the FC 9 to FC 10 example, number formats, and the layout in 12 languages.
