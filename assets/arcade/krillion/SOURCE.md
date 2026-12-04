# OpenKrillion on AG Arcade

This static build is based on [Stripe444/krillionclone](https://github.com/Stripe444/krillionclone/tree/2649c4a514954eae879cde6a8d98df11c119984f), a fork of [OpenKrillion](https://github.com/VulcanEon/openkrillion.com-service). See [LICENSE](LICENSE) for the MIT application license and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the CC BY-SA 4.0 question bank and other assets.

The 200 JSON shards in `bank/` repackage the fork's question bank and are distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Rarity tiers use source-data frequencies and population figures.

To rebuild, use Node.js 24 in the pinned upstream checkout, run `npm ci`, and set `SITE.origin` to `https://agamer21.github.io/assets/arcade/krillion` and `SITE.repository` to the fork URL in `src/config.mjs`. Add the AG Arcade return link before the menu button in `src/html.mjs` and its styles to `public/style.css` and run `PAGES_BASE=/assets/arcade/krillion/ npm run build:pages`. Publish the contents of `output/pages` here with the license files, this note, and the browser-only privacy copy. The root site supplies its own 404 and robots files.

## AG Arcade additions

The Dive Archive uses the same date-seeded OpenKrillion bank as daily play. Archived runs are stored by date and mode and are tracked separately from today’s score and the daily streak. A rebuild also needs to preserve the archive edits to `index.html`, `app.mjs`, `static-api.mjs`, and `style.css`.
