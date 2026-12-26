# Daily event update

The page works out "today", the matrix, the calculator, the checklist and the chat messages from two files:

| File | Holds | Changed by |
| --- | --- | --- |
| `data/calendar.json` | Event dates for State 2931 | `tools/update_calendar.py` only |
| `data/events.json` | Names, summaries, point values, 12 languages | Whoever adds event details |

A daily update changes only `data/`. It never changes `index.html` or `tools/`.

## Steps

1. Start from the latest `main`.
2. Run `python3 tools/update_calendar.py`.
   - `STOP`: the site could not be read safely. Publish nothing and report it. The live page keeps working, because its dates reach four weeks ahead.
3. Handle what the report lists:
   - **NEW EVENTS**: add an entry under `events`. Use the exact id from the report.
   - **NEW GUIDE PAGES**: read the page and add its details (see below).
   - **CHANGED GUIDE PAGES**: compare the page's facts with ours and correct what differs. Set `checked` to today.
   - **UNREADABLE GUIDE PAGES**: keep the current details and mention it in the report.
   - **LEFT OUT**: WoS Guru marks these "Some states" and doesn't say which, so they stay out of the guide. Mia's Fortune Hut was not in State 2931's calendar on 26 December 2026.
   - **REMOVED** dates that are still in the future: normal when an event moves. Mention it in the report.
   - If members will notice the change, such as a new event or new point values, rewrite `update` (see "The update message"). Moved dates alone don't count.
4. Run `python3 tools/validate_data.py`. Fix every error.
5. Run `node tools/check_page.js` (or both `--part=1/2` and `--part=2/2`; each takes a minute or two). It must report 0 problems.
6. Commit to `main` and push.
7. About two minutes later, confirm that `https://codexomega404.github.io/2931-wos-event-resource-guide/data/calendar.json` shows today's `checked` date.

Open pages notice the new version within five minutes and offer a refresh. They compare their own contents with the live files, so nothing needs a version number.

Stop without publishing if a step fails and cannot be fixed with certainty.

## Adding event details

Read only the pages the report names. WoS Guru's terms bar bulk scraping and republishing substantial portions, so:

- Take facts: dates, point values, stages, targets.
- Write two or three short summary lines in our own words. Never paste its sentences.
- Keep the `url`, which becomes the source link on the page.

Rules for the data:

- Every text needs all 12 languages: `en ko zh ja es pt tr ar id de fr it`. The page lists them under the names in `UI_I18N`.
- Take event and item names from WoS Guru's own translated pages where they exist (`/ko`, `/ja`, `/zh-TW`, `/es`, `/pt-BR`, `/de`, `/fr`, `/ar`), because those follow the game. Convert `zh-TW` to Simplified Chinese.
- Never guess a number. If the page gives no point values, leave out `scoring`. The popup then says that only dates are available.
- State 2931 opened on 25 May 2025. Skip values for older states until our state reaches that day. Level 12 troops score from state day 695 (20 April 2027).
- `scoring[].action` must exist in `actions`. Add a new action when none fits, and set its `row` to the matching matrix row or `null`.
- Events with daily stages list `stages` in order, and each score names its stage numbers. The number of stages must equal the number of days.
- A rating needs a real mission: the event itself must pay for spending or gathering that resource on that day (alliance, 26 December 2026). Before adding `scoring`, `counts` or `daily`, name the mission. An event without missions, such as a page with a video, stays out.
- Alliance Mobilization never sets a rating. Its missions depend on what each player picks.
- A one-time goal, such as "gather 10 million resources", counts on its best day only: list that day in `counts.days`.
- `during` gives an event the dates of its parent event. A parent with `hidden: true` lends its dates and shows only as one "ends" line in the daily message. Winter Festivities is one: in the game that page is only a video, so its English name is the game's title for the whole set, Wintertide Celebration.
- `daily` links a resource row to a daily mission. Never link training speedups to the Troop Power mission: normal training covers it (alliance, 26 December 2026). The page itself names the safest speedup for the 1,000-minute mission: the one State-versus-State wants most that day, or healing when it isn't running. Healing is therefore never recommended on State-versus-State days. A row's `chat` name shows the mission's amount in the daily message.
- The `beast` row stands for Chief Stamina items (alliance's rule, 26 December 2026). It is best on days when an event has its own mission to hunt beasts or rally Polar Terrors, as on State-versus-State Day 3. Give such an event `scoring` with a beast or `polar` action on that day, or `counts.rows: ["beast"]` alone when no points are published. Daily missions and mixed task lists never recommend it, because regular stamina and the two free refills a day cover normal hunting.
- `by: "alliance"` marks events that WoS Guru does not list. They have fixed `runs` and disappear when those end. If WoS Guru starts listing one, remove the alliance copy.
- `targets` holds an event's point targets, one list per stage (or a single list). The calculator recommends amounts only against these, so add them only when the source publishes them.
- `targetsFrom` credits targets that come from other sites. The State-versus-State Preparation targets do, because WoS Guru does not print them. A changed WoS Guru page is no reason to remove them.
- Gathering has its own matrix row. When an event pays points for it, use the `gather` action (points per 1,000 Meat, 1,000 Wood, 200 Coal or 50 Iron). When it only has a gathering mission, add `gather` to the event's `counts.rows`, with `counts.days` if it counts on some days only.
- `from` credits details that come from sites other than WoS Guru.
- If WoS Guru answers "busy" (429), the script waits a minute and tries again. Read its pages one at a time.
- Armament Competition has two versions that score different items. WoS Guru's Alliance Showdown page says version 1 (hero shards, Expert Sigils, Books of Knowledge, Fire Crystals, speedups, Chief Gear) starts on Showdown Day 1, and version 2 on Day 5. Our values are for version 2. When a new Armament Competition date appears, check which version it is before publishing its points.
- A matrix row's `image` is its picture from the game, a square PNG in `images/`. A row without one shows its `icon` emoji. The alliance picks these pictures, so keep both fields when you edit a row.
- The guide sits in a frame inside a Google Site. `scrollIntoView()`, and `focus()` without `preventScroll`, also scroll the site around it, and visitors can't scroll that back. Use `scrollToCard()` in `index.html` instead. Run `node tools/check_embed.js` after any page change that scrolls or moves the focus.
- On phones the site can stay scrolled down by the height of the browser's toolbar, with the guide's top behind the site's bar, and a refresh keeps it there. iPhone browsers don't let the embed scroll the site back, so `keepTopVisible()` moves the page down by `--site-top` instead. Anything pinned to the top must add `var(--site-top, 0px)`. `SITE_BAR` (56) is the height of the site's bar.
- Alliance Chat messages are pasted into the game. They may use only the emojis in `tools/in_game_emojis.txt`, with at most 500 characters and 10 line breaks (the game drops the 11th). `tools/check_page.js` checks all three. Never add an emoji to that list unless the alliance has confirmed it in the game.
- The daily chat message has one item per line and uses full names (alliance, 26 December 2026: short names are unclear). `name` is what it shows. Resources with a confirmed game picture look as they do in the State-versus-State message, such as the Fire Crystal picture and "Shard" (alliance, 26 December 2026). This applies to every alliance chat message.
- The State-versus-State chat message is a grid with one resource per row. A name beside the marks must stay within 13 characters (Chinese, Japanese and Korean characters count double), or the game wraps it.
- The chat messages use seven of the game's own pictures: E010 Fire Crystal, E013 building speedup, E014 training speedup, E015 research speedup, E016 Essence Stone, E017 plain speedup, E019 Hero Shard. An icon takes 3 of the 13 characters. Never add another code unless the alliance has confirmed its picture in the game.

## Refined Fire Crystal rates

The Refined Fire Crystal calculator's costs and odds are `RFC_STEPS` in `index.html`. They come from the game's Player Guides page (alliance's recording, 26 December 2026), and WoSTools shows the same numbers. The daily update never changes them. Change them only when the game's own odds window shows other numbers.

## The update message

The "AVG Event Guide Update" box in the Alliance Chat tab tells the alliance what is new. It is pasted into the game's Alliance Inbox, not its chat, so it has its own limits (alliance, 26 December 2026): 512 characters, 11 line breaks and no emojis or game pictures, with one update per line after a "•". `tools/check_page.js` checks them in every language.

It comes from `update` in `data/events.json`: a `date` and up to 8 `items`, each in 12 languages. The page adds the title, the date and the link.

- Rewrite it whenever something members will notice goes live, whether in the data or on the page. Fixes and internal changes don't count.
- On a new day, replace all items and set `date`. On the same day (Philippine time), add to them, and merge or drop the least important ones to stay within the limits.
- Say only what is new, in a few plain words. Members already know the tool.
- When nothing is new, leave it alone. The message shows its date, so it never reads as today's news.
