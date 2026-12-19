# Crumbs

A static web app (hosted on GitHub Pages) that turns a recipe link into just the recipe:

1. You paste the link to a recipe page.
2. Crumbs reads the recipe the page publishes and leaves the story, ads and pop-ups behind.
3. You get an **overview card** (ingredients, tools, times, the whole method) and then **one card per step** to flip through while cooking. The first card, *Before you start*, lists the tools to get out and what to get going, such as the oven.
4. **Every step carries its quantities.** "Chop the tomatoes" becomes "Chop 2 tomatoes", so you don't scroll back to the ingredient list.
5. Units are **metric by default**, switchable to imperial. Servings can be scaled up and down.
6. Cards are saved in your own **recipe box** and can be **shared** as a link. A card can be **renamed** at any time with the pencil beside its name.

Try it without any link: on an empty box, tap *File a sample card*.

## Install on your phone

- **Android (Chrome):** open the site and tap **Install app** in the top bar, or use the browser menu → *Add to Home screen*. After that, Crumbs also shows up in the share sheet: on a recipe page, *Share → Crumbs* makes the card directly.
- **Android, as a real app:** for recipe sites that turn the web version away, there is an app you install from a file. It opens the recipe page in its own browser view and reads it there. See [`android/README.md`](android/README.md).
- **iPhone and iPad:** open the site, tap the Share button, then *Add to Home Screen*. iOS doesn't let a site offer an install button, so Crumbs shows this as a hint on those devices until it is closed or the app runs from the home screen. Install before saving cards: the home-screen app keeps its own box, separate from the browser's. Needs iOS 16.4 or newer.

## How a link becomes a card

**Fetching the page.** A web page may not read other websites, so a go-between fetches the recipe page. Inside the [Android app](android/README.md) the app itself opens the page first, in a browser view on your phone. Otherwise, and after that, Crumbs tries, in this order:

1. **Your own fetcher**, if you set one up (a small Cloudflare Worker, see [`worker/README.md`](worker/README.md)).
2. **A public reader**, [Jina Reader](https://jina.ai/reader/) (`r.jina.ai`), free and without an account. The link you paste is sent to it.
3. **Pasted text.** Some sites turn every automated visitor away (a "checking your browser" page). Crumbs then says so and asks you to copy the recipe from the page and paste it in. *Paste the text instead* is always available too.

**Reading the recipe.** Nearly every recipe site embeds its recipe as structured data (schema.org JSON-LD) for search engines. Crumbs reads that: title, servings, times, ingredients, steps. When a page has none, or you paste text, it looks for the "Ingredients" and "Instructions" headings, or for a list of amounts followed by a list of sentences.

**Writing quantities into the steps.** No AI involved: each ingredient line is taken apart into amount, unit and name, and each step is searched for those names ("extra-firm tofu" is also found as "tofu"). The first time a step names an ingredient, its amount is written in front of it. The matcher also handles:

- divided ingredients: "half of the coconut milk (200 ml)", "the remaining olive oil (1 tbsp)"
- amounts a step states itself ("2 tablespoons of the oil"): kept, converted and scaled, not doubled up
- packages: "1 can (425 g) chickpeas"; temperatures and lengths in the text: 400°F → 200°C, 1-inch → 2.5 cm
- things that only sound like an ingredient: "the sauce" is not the soy sauce, "tofu mixture" is not the tofu

What it can't know: a step that says "add the spices" or "the remaining ingredients" names nothing. Ingredients that no step names are never dropped: they are listed on the card of the step that points at them (or on the first card), under *On the list, not named in a step*.

**Before you start.** Crumbs also reads the steps for what you need before step 1, and shows it on the overview and as the first cooking card:

- *Tools*: the pots, pans, trays and gadgets the steps name ("a large skillet … the skillet" is one large frying pan; "two baking sheets" is two), plus a few the words imply (grated cheese needs a grater, drained beans a colander).
- *Get going*: the oven temperature, anything else a step says to preheat, and water that has to boil.
- *Ready beforehand*: ingredients the list wants prepared ("cashews, soaked overnight", "butter, softened").
- *Allow time*: waits of half an hour or more (marinating, chilling, rising).

It reads only the recipe's own words, so a tool no step mentions (a knife, a wooden spoon) is not listed, and an unusual phrasing can be missed. Storage tips ("reheat in the microwave") are left out.

**Units.** Spoons stay spoons in both systems. Going metric, ounces and pounds become grams, and cups become millilitres for liquids and grams for things you would weigh (flour, sugar, rice, vegetables; from a table of typical weights per cup, so treat those as close, not exact). Oven temperatures use the usual pairs (350°F ↔ 180°C). If the author gives their own conversion ("1 cup (240 ml)"), that one is used.

## Sharing

*Share* makes a link that carries the whole recipe in the part after `#`, compressed. That part of an address is never sent to a server, so sharing needs no backend, and the link keeps working if the original page changes or can't be fetched. Whoever opens it sees the card and can file it in their own box. Links are long (around 1,500 to 2,500 characters) but messaging apps handle them fine.

The box itself lives in the browser's storage on your device. Clearing site data empties it; there are no accounts and no sync.

## Run locally

```sh
npm start   # serves the folder on http://localhost:8000 (needs Python 3)
npm test    # unit tests (Node 22+)
```

## Deploy to GitHub Pages

The workflow in `.github/workflows/pages.yml` runs the tests and deploys on every push to `main`.
Turn it on once under **Settings → Pages → Build and deployment → Source: GitHub Actions**.

Each deploy gives the stylesheet and scripts their own addresses (`styles.css?v=<commit>`, see `scripts/stamp-version.mjs`), and the service worker always checks the page itself with the server, so a phone never mixes files from two deploys.

## How it's built

| Element | Where | What it does |
|---|---|---|
| Page and views | `index.html`, `styles.css` | Mobile-first single page: the box, the recipe card, the cooking cards. Light and dark theme. See *Design* below. |
| Config | `config.js` | Public runtime config: the address of your own fetcher, and whether the public reader may be used. |
| Getting the page | `src/import.js` | The chain of go-betweens (your Worker, the public reader as HTML, then as text), and telling "turned away" from "no recipe here" from "offline". |
| Finding the recipe | `src/extract.js` | Reads schema.org recipe data in all its shapes; falls back to reading plain text by headings or by shape. Recognises bot-check pages. |
| Ingredients | `src/ingredient.js` | Takes a line apart ("1 (14-ounce) block extra-firm tofu, pressed") into amount, package size, name and note, and writes it back in either system. |
| Units | `src/units.js` | Unit names, reading numbers and fractions, converting and rounding the way a cook measures, temperatures. |
| Quantities in steps | `src/steps.js` | The matching engine described above. Produces steps as unit-independent parts, so switching units or servings never re-reads the recipe. |
| Recipe | `src/recipe.js` | Builds the recipe the app shows from the raw one that is stored; splits very long paragraphs into several cards. |
| Sharing | `src/share.js` | Packs a recipe into a link and checks everything that comes out of someone else's link. |
| Storage | `src/store.js` | The recipe box and the unit setting, in localStorage. |
| Before you start | `src/ready.js` | Finds tools, oven temperature, ingredients to prepare ahead and long waits in the recipe's text. |
| Android app | `android/`, `src/native.js`, `.github/workflows/android.yml` | A small shell around the site that can open recipe pages in its own browser view. Built, signed and published by a workflow. |
| Install hint | `src/install.js` | Decides when to show the iPhone and iPad install hint. |
| App controller | `src/app.js` | Views, routing (`#/card/<id>`, `#/cook/<id>/<n>`, `#r=<shared>`), import form, cooking deck, screen wake lock, install. Recipe text only reaches the page as text, never as HTML. |
| Sample | `src/sample.js` | A sample card written for Crumbs. |
| Typefaces | `fonts/` | Courier Prime and Archivo, hosted with the site (no requests to a font service, and they work offline). Both are under the SIL Open Font License; the licence texts are in the folder. |
| Installable app | `manifest.webmanifest`, `sw.js`, `icons/` | Home-screen install, Android share target, and opening offline. |
| Own fetcher | `worker/` | Optional Cloudflare Worker that fetches pages for the app. |
| Tests | `tests/` | `node:test` unit tests for all of the logic above. |
| CI/CD | `.github/workflows/pages.yml` | Runs the tests, then publishes to GitHub Pages. |

### Design

The app is a box of index cards.

- **Typed and printed.** Everything a recipe says is typed on a card (Courier Prime). Everything that belongs to the stationery (labels, tabs, small buttons) is printed (Archivo, narrow, in capitals).
- **A two-colour ribbon.** Text is typed in black; quantities are typed with the red half of the ribbon. That is the one thing the eye should find first on a cooking card.
- **Real card ruling.** A red rule under the heading, blue feint rules under the text, and the type sits on the rules. Cooking cards have the hole for the box's rod.
- **The box.** Filing-cabinet green, with a label holder on the front. Saved cards are filed A to Z behind manila guide cards whose tabs step across, and only each card's heading shows.

All colours and sizes are tokens at the top of `styles.css`.

### Where an AI rewrite would plug in

The app is built so a smarter engine can be added without touching the rest. A step is stored as a list of parts (text, ingredient name, ingredient amount, stated measure, temperature; see the top of `src/steps.js`). `buildRecipe` in `src/recipe.js` uses `raw.parts` if the stored recipe has them and only runs the matcher otherwise. An AI step (for example a Worker that calls Claude with the ingredients and steps and returns parts) would fill in `raw.parts` at import time; units, scaling, cards, saving and sharing all keep working unchanged. It would fix what name matching can't: "add the spices", and sites without recipe data.

### Possible next steps

- The AI rewrite above, as an option.
- Timers on cooking cards ("bake for 25 minutes" becomes a button).
- Editing a card (fix a title, a quantity, a step) and adding your own notes.
- A "send to Crumbs" bookmarklet or iOS Shortcut that reads the page in your own browser, for sites that turn fetchers away.
- Backup and restore of the box as a file; photos on cards.
