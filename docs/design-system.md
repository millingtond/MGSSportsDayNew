# MGS Sports Day — design system

The look of all three apps is defined in one place: `packages/ui/tokens.css` for CSS and
`packages/ui/src/index.ts` for colour helpers. If you are changing how something looks,
start there. Hard-coded colours in components are a bug.

## Brand source

The values come from Manchester Grammar School's own website stylesheet and crest
(mgs.org, read December 2026). They are not invented.

| Token | Value | Where it comes from | Use |
|---|---|---|---|
| `--mgs-navy` | `#002B5C` | mgs.org `--primary-colour` | Brand, primary buttons, masthead, live strip |
| `--mgs-ink` | `#101C39` | mgs.org `--link-colour` | Body text on light grounds; dark text on chips |
| `--mgs-lime` | `#A3BA26` | mgs.org `--secondary-colour` | LIVE signal, progress, kiosk highlight. **Navy/Midnight grounds only** (2.2:1 on white) |
| `--mgs-sage` / `--mgs-stone` | `#829D97` / `#A2988A` | crest fills | Eyebrow labels on navy |
| `--mgs-midnight` | `#001833` | navy, deepened | Kiosk/Reveal ground |
| `--mgs-paper` | `#F3F1EC` | warm off-white | Light ground |
| `--gold` | `#F5B301` | medals | Medals and the leader only. Never as text on light grounds (use `--gold-text`) |

Fonts: **DM Sans** for everything people read under pressure, and **Playfair Display**
(the school's heading face) for headings and the big moments. Both are self-hosted via
`@fontsource-variable` (`wght.css` only). The entry app ships DM Sans only and sets
`--font-display` back to sans. Headings use `font-variant-numeric: lining-nums`;
without it, Playfair's old-style figures make "10AC" read as "1oAC".

## Themes

- **Paper** (default): phones, laptops, the admin console, print.
- **Midnight** (`<html data-theme="dark">`): the scoreboard on the projector (`?kiosk`,
  or a ≥1920px mouse-only display) and the Suspense/Reveal screens on every device.
  See `apps/scoreboard/src/lib/theme.ts`; `app.html` applies the same kiosk test before
  first paint.
- **Scoped dark**: put `data-theme="dark"` on any element to flip the tokens inside it.
  The scoreboard masthead and the entry status bar both do this, so they can be navy bands
  on a light page.

Use the semantic tokens (`--bg`, `--surface`, `--surface-2/3`, `--text`, `--heading`,
`--text-muted`, `--text-faint`, `--border`, `--up`, `--down`, `--warn`, `--danger`,
`--highlight`/`--on-highlight`, `--gold-text`). Each one has a value for each theme, and
every text pairing passes WCAG 2.2 AA (≥4.5:1):

| Pair | Paper | Midnight |
|---|---|---|
| `--text` on `--bg` | 14.9 | 15.8 |
| `--text-muted` on `--bg` | 5.1 | 8.6 |
| `--text-faint` on `--bg` | 4.6 | 6.7 |
| `--gold-text` on surfaces | ≥5.9 | ≥9 |
| `--up-text` / `--down` on white / soft | 5.1–6.5 | 6.3–6.9 |
| `--warn` on `--warn-soft` | 5.7 | — |
| White on `--mgs-navy` | 14.0 | — |
| Lime on navy / Midnight | 6.4 / 8.2 | — |

`--accent` is **not** a theme token. Components set it locally to the year colour (for
example `style="--accent:{YEAR_META[y].colour}"`).

## Year and form colours

- `YEAR_COLOURS` and `FORM_PALETTE` live in `@mgs/ui`. They use the same hues as the 2025
  record sheets, deepened so that each one passes AA with its chip text. Keep
  `tools/seed/src/data.ts` in step.
- **Year colours are fills, never text.** Use them for the 4px top rule on a year card, the
  `.year-title` swatch, the leader-row bar and tints. Text stays `--text`/`--heading`.
  (Y7 pink on Midnight is 3.2:1; Y9 gold on white is 2.7:1.)
- **Form chips:** always `style={chipStyle(form.colour)}`. It does two things:
  - `formColour()` shows the pre-2027 default palette stored in Firestore as its brand
    shade, so live data needs no migration. Custom colours pass through unchanged.
  - `contrastText()` picks white or ink by real WCAG ratio.
- `packages/ui/test/colour.test.ts` fails if any palette colour drops below AA.

## The crest

The school's own SVG, from mgs.org, used as supplied: never redrawn, recoloured or
stretched. It has been optimised with svgo at precision 1, which brings it from 674 KB to
47 KB with no visible change.

- `crest.svg`: full colour, for Paper/white grounds (admin sidebar, sign-in, `/final`,
  print). **Never on navy**, because its navy half disappears into the ground.
- `crest-white.svg`: white shield, for navy/Midnight (scoreboard masthead, kiosk,
  Suspense, Reveal).
- In Svelte use `<Crest variant="colour|white" decorative />`. Use `decorative` when the
  words "MGS" or "Manchester Grammar School" sit next to it. Size it by giving the parent
  a height.
- The entry app doesn't ship the crest files. Its status bar reuses `favicon.svg` (white
  shield on navy), which is already precached.
- Favicons and PWA icons are the white shield on a navy tile.

## Components (in `tokens.css`)

`.card`, `.btn` (`-primary`, `-gold`, `-danger`, `-ghost`, `-lg`, `-block`), `.chip`,
`.medal.m1/.m2/.m3`, `.tag`, `.eyebrow`, `.muted`/`.faint`, `.num` (tabular figures),
`.sr-only`, `.crest-img`. The scoreboard adds `.year-title`, `.masthead`, `.tab`,
`.live-badge`. The admin adds `.status-strip`, `.nav-link`, `.page-head`, `.stat-card`,
`table.data`, and `NavIcon` (12 line icons drawn with `currentColor`).

## Rules that matter on the day

- **DRY RUN** stripes (gold/dark gold) stay on top and unchanged in every app.
- **Focus**: one 2px outline with a 2px offset, navy on Paper and lime on Midnight.
- **Motion**: everything respects `prefers-reduced-motion`; the ticker stops and the
  "+N" pops are hidden.
- **Colour is never the only signal**: movement is ▲/▼, medals carry the number, and board
  modes carry words.
- **Print**: `/final` and the admin Champions Sheet print black on white. Chips keep their
  fill (`print-color-adjust: exact`) and gain a black outline so they read on a greyscale
  printer.
- **Weight**: the entry app's fonts fell from 218 KB to 55 KB. Its JS did not change.
