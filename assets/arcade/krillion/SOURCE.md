# OpenKrillion on AG Arcade

This static build is based on [Stripe444/krillionclone](https://github.com/Stripe444/krillionclone/tree/2649c4a514954eae879cde6a8d98df11c119984f), a fork of [OpenKrillion](https://github.com/VulcanEon/openkrillion.com-service). See [LICENSE](LICENSE) for the MIT application license and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the CC BY-SA 4.0 question bank and other assets.

The 200 JSON shards in `bank/` repackage the fork's question bank and are distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Rarity tiers use source-data frequencies and population figures.

To rebuild, use Node.js 24 in the pinned upstream checkout, run `npm ci`, and set `SITE.origin` to `https://agamer21.github.io/assets/arcade/krillion` and `SITE.repository` to the fork URL in `src/config.mjs`. Add the AG Arcade return link before the menu button in `src/html.mjs` and its styles to `public/style.css` and run `PAGES_BASE=/assets/arcade/krillion/ npm run build:pages`. Publish the contents of `output/pages` here with the license files, this note, and the browser-only privacy copy. The root site supplies its own 404 and robots files.

## AG Arcade additions

The Dive Archive uses the same date-seeded OpenKrillion bank as daily play. Archived runs are stored by date and mode and are tracked separately from today’s score and the daily streak. A rebuild also needs to preserve the archive edits to `index.html`, `app.mjs`, `static-api.mjs`, and `style.css`.

## AG Arcade gameplay polish (2026-12-14)

- `tools/fill_word_answers.py` (build-time only, needs `pip install wordfreq`) adds common English words that fit the pattern word prompts ("starts with PIN", "ends in -TENS", "7-letter word starting with BE" and so on), so everyday answers like PINK no longer come back as "no echo". Added answers carry `"added":1`, are tiered by word frequency next to the listed answers, and never get the One in a Krillion tier. The script also removes profane answers and writes a `thin` list (prompts with under 8 answers) into `bank/index.json`. Rerunning it gives the same result.
- `static-api.mjs`: the daily mix is now two word puzzles, three category prompts, one geography prompt and one from a random group (it used to be three or more word puzzles), and the daily skips thin prompts. "Name a type of X" prompts accept the answer with or without the noun ("club" for Club sandwich). The answer sheet hides added words except the player's own and says how many more fit.
- `rules.mjs`: a leading "the/a/an" is ignored; the other singular/plural form is offered as a correction.
- `app.mjs`: varied landing lines per tier; with no cross-player data, the results chart compares the score with this browser's own earlier dives once there are 3 or more.
- `style.css`: the intro title is hidden behind the results sheet.
