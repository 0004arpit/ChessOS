# Chessus Design System

Status: v1.0 · 2026-12-05 · Owner: Arpit
Tokens: [`apps/web/lib/design-tokens.ts`](../../apps/web/lib/design-tokens.ts), mirrored in the `@theme` block of [`apps/web/app/globals.css`](../../apps/web/app/globals.css). `apps/web/tests/design-tokens.test.ts` fails if the two drift or a contrast floor breaks.

Chessus is a tool for looking at evidence: your games, your engine evaluations, your repeated mistakes. Every page answers one question with data. The design should look like a precise instrument and step aside for the board, the move list and the numbers. It is not a marketing site.

The system follows the restraint of Vercel's Geist design language: monochrome, Geist type, hairlines over boxes, stillness. It borrows the approach only. Chessus never uses Vercel's name, logo or triangle mark.

---

## 1. Principles

1. **Monochrome first.** Grey on near-black is the default. A hue appears only when it **encodes meaning**: move quality, game result, status, or the current selection or focus. Every hue is **paired with a non-color cue**, such as a glyph, a word or a position. If you can't say what a color means, it must be grey.
2. **One continuous canvas.** The page is a single surface divided by whitespace and hairlines. No decorative gradients, glows, blobs, glassmorphism, drop shadows, or cards nested in cards.
3. **Evidence hierarchy.** Order each page by the question it answers: the answer (number, board, table) first, then the supporting evidence, then the actions. Say each fact once. Remove any section that repeats another.
4. **Type does the work.** Size, weight and color in a strict role scale create hierarchy, not boxes or icons. Geist Sans is for language and Geist Mono is for chess data.
5. **Stillness.** Nothing moves unless the state changed. Motion uses `transform` and `opacity` only and turns off under `prefers-reduced-motion`.
6. **Text over icons.** A word is the default label. Add an icon only when it measurably speeds recognition (§10).

---

## 2. Tokens and how to use them

- **Use semantic utilities only:** `bg-canvas`, `text-fg-secondary`, `border-border`, `text-h2`, `font-mono`, `rounded-control`, `duration-(--duration-base)`.
- **Never** use raw hex or rgba, Tailwind's default palette (`neutral-*`, `sky-*`, …) or arbitrary type, color or spacing values like `text-[13px]` in components. The default palette is removed from `@theme` (`--color-*: initial;`), and `tests/design-tokens.test.ts` scans every `.tsx` in `app/` and `components/` for palette classes and raw colors. The one exception is a layout track template such as `grid-cols-[2.5rem_1fr_1fr]`, which has no token equivalent.
- **Board overlays** (square highlights, arrows, puzzle-explanation rings) need literal color strings for the chessboard library. They come from `boardOverlay` in `design-tokens.ts`, which holds the token hues as rgba.
- **To change a token,** edit `design-tokens.ts` and `globals.css` in the same commit. The test enforces this.
- **Dark only.** There is no light theme.

---

## 3. Color

### 3.1 Neutrals (the 95%)
| Token | Hex | Use |
|---|---|---|
| `canvas` | `#0a0a0a` | The page. Everything sits directly on it. |
| `surface` | `#111111` | Inset regions only: inputs, table header row, code/FEN wells, the board frame. Never a card behind content. |
| `surface-hover` | `#1a1a1a` | Hover state of rows, move cells and ghost buttons. |
| `border` | `#262626` | Default hairline: row dividers and section rules. |
| `border-strong` | `#3d3d3d` | Separates major regions, such as the board column from the analysis column. |
| `border-control` | `#6e6e6e` | Outlines inputs, selects and secondary buttons (≥ 3:1, WCAG 1.4.11). |
| `fg` | `#ededed` | Headings, body text, data. |
| `fg-secondary` | `#a1a1a1` | Supporting text, column headers, labels. |
| `fg-tertiary` | `#8f8f8f` | Captions, timestamps, placeholders. Still AA (≥ 5.3:1 on all surfaces). |
| `fg-disabled` | `#525252` | Disabled controls only. Fails AA on purpose, so it never carries content. |

### 3.2 Meaningful color (the 5%)
| Meaning | Token(s) | Mandatory non-color cue |
|---|---|---|
| **Focus / selection** | `accent` `#52a8ff`, `accent-subtle` `#0d2847` | Focus: a 2px ring with 2px offset. Selected move: the cell is filled *and* `aria-current`. Active nav: a 2px leading bar *and* `aria-current="page"`. |
| **Blunder** | `move-blunder` `#ff6166` | `??` glyph and the word in tooltips/tables |
| **Mistake** | `move-mistake` `#ff990a` | `?` glyph |
| **Inaccuracy** | `move-inaccuracy` `#f5d90a` | `?!` glyph |
| **Best** | `move-best` `#62c073` | `★` glyph |
| **Good / excellent / book** | `fg` / `fg-secondary` | Word label; no hue (they aren't events worth attention) |
| **Win / loss / draw** | `result-win` / `result-loss` / `result-draw` | The word `win` / `loss` / `draw` (or `1-0` notation) |
| **Status** | `status-success` / `status-warning` / `status-danger` | A text label (`analyzed`, `running`, `failed`) |
| **Evaluation** | `eval-white` / `eval-black` / `eval-midline` | Position (White's share fills from White's side) plus a signed number (`+1.4`, `−3.2`, `M5`) |

**Rules**
- **One hue per element.** Never put two meaningful hues next to each other when one already says it.
- **Color text, not fills.** Classification and result colors go on the **glyph or word**, not as tinted backgrounds or pills. The exception is the eval graph's marks (§9).
- **The accent is not a brand color.** Primary buttons are **inverted monochrome** (`bg-fg text-canvas`), not blue. Blue means "you are here" or "keyboard focus" and nothing else.
- **Contrast floors** (tested): every text color is ≥ 4.5:1 on `canvas`, `surface` and `surface-hover`; control outlines and the focus ring are ≥ 3:1.

---

## 4. Typography

**Families**, self-hosted through `next/font/google`, so the CSP's `font-src 'self'` holds:
- **Geist Sans** (`font-sans`): headings, navigation, buttons, labels, prose, KPI values.
- **Geist Mono** (`font-mono`), always with **`tabular-nums`**: SAN moves and move numbers, FEN, PGN, eval scores, accuracy/ACPL in tables, ratings, dates and timestamps, ECO codes, IDs and counts in tables.

**Role scale.** The roles are utilities like `text-h1`; each sets size, line height, tracking and weight.

| Role | Size / line | Tracking | Weight | Use |
|---|---|---|---|---|
| `display` | 48/52 | −0.04em | 600 | The landing hero only. One per site. |
| `h1` | 32/40 | −0.03em | 600 | Page title. Exactly one per page. |
| `h2` | 24/32 | −0.02em | 600 | Section titles. |
| `h3` | 18/28 | −0.01em | 600 | Sub-sections, panel titles. |
| `body` | 16/24 | 0 | 400 | Prose paragraphs. |
| `body-sm` | 14/20 | 0 | 400 | Default UI copy, table cells, move list. |
| `label` | 13/16 | 0 | 500 | Buttons, inputs, column headers, nav items. |
| `caption` | 12/16 | 0 | 400 | Metadata, footnotes, chart axis labels. |
| `kpi` | 32/40 | −0.03em | 600 | Stat values. Add `tabular-nums`. |

**Rules**
- **No all-caps eyebrows or tracking-wide kickers** above headings. A heading stands on its own. Sentence case everywhere, including buttons and column headers.
- **No more than three type roles in one region.** Hierarchy comes from role, then color (`fg` → `fg-secondary` → `fg-tertiary`), and never from adding a box.
- **Prose measure:** 60–68ch. Use `max-w-prose` (65ch) on every paragraph block. Tables and boards may be wider; paragraphs may not.
- **Vertical rhythm is relational.** The space above a heading is about twice the space below it, so the heading binds to its content:
  - `h1`: page top → 0, below 8 (32px)
  - `h2`: above 12 (48px), below 4 (16px)
  - `h3`: above 8 (32px), below 2 (8px)
  - paragraph → paragraph: 4 (16px)
- **Numbers:** a minus sign is `−` (U+2212) in evals. Use one decimal for evals (`+0.8`), one decimal for accuracy (`87.4%`), integers for ACPL and counts. Right-align numeric columns.

---

## 5. Layout and grid

| Viewport | Columns | Gutter | Margin | Status |
|---|---|---|---|---|
| Desktop ≥ 1024px (`desktop:`) | 12 | 24px | 32px | **Built.** The app's supported minimum. |
| Tablet 768–1023px (`tablet:`) | 6 | 16px | 24px | Specified, not built (the `DesktopOnly` gate stays) |
| Mobile < 768px | 4 | 16px | 16px | Specified, not built |

- **Content max width:** 1200px (`max-w-content`), centered. Prose blocks are capped at 65ch inside it.
- **Spacing:** a 4px base. Use the steps 1 2 3 4 6 8 12 16 24 only (4–96px). Inside a component: 2–4. Between components: 6–8. Between sections: 12–16.
- **Spans:** pages compose from column spans, not ad-hoc widths:

| Page | Layout |
|---|---|
| Landing `/` | Hero 7 + evidence sample 5; feature list 12 (as rows); steps 8 |
| Dashboard | KPI row 12 (4 × 3); recent games 8 + weaknesses 4 |
| Games list | Import/filters 12; table 12 |
| Game viewer | Board + eval bar 7; summary, move list and actions 5; eval graph 12 |
| Insights | KPI row 12; weakness table 12; openings table 12 |
| Puzzles | Board 7; prompt, controls and explanation 5 |

- **Sections are separated by space and, when needed, one `border` hairline,** never by wrapping them in cards. A bordered container (`rounded-container border border-border`) is allowed for exactly three things: a **table**, the **board frame**, and an **interactive panel** whose controls must read as a group (import, batch analyze). Never nest them.
- **Sticky elements:** only the app shell header and table header rows. Use `z-(--z-sticky)`.

---

## 6. Components

Each primitive lives in `apps/web/components/ui/`. A page composes primitives; it doesn't restyle them.

| Component | Spec |
|---|---|
| **Button** | Height 32px (`h-8`), `px-3`, `text-label`, `rounded-control`. **Primary:** `bg-fg text-canvas`, hover opacity 0.9. **Secondary:** transparent, `border-border-control`, `text-fg`, hover `bg-surface-hover`. **Ghost:** no border, `text-fg-secondary`, hover `text-fg bg-surface-hover`. **Danger:** secondary with `text-status-danger`; it is never a red fill. At most **one primary per view**. Disabled: `text-fg-disabled`, no hover, `aria-disabled`. |
| **Link** | Inline in prose: `text-fg underline decoration-border-control underline-offset-4`; hover: decoration `fg`. Navigation links have no underline. Arrows (`→`) are text, not icons, and only when the link leaves the current context. |
| **Input / Select** | Height 32px, `bg-surface`, `border-border-control`, `rounded-control`, `text-body-sm`. Label above it in `text-label text-fg-secondary`; help or error text below in `text-caption`. An error shows `status-danger` text that starts with what to do. |
| **Tabs / segmented filter** | Text labels in a row. Active: `text-fg` with a 2px bottom `border-fg` and `aria-selected`. Inactive: `text-fg-secondary`. Counts go in `font-mono tabular-nums text-fg-tertiary` after the label (`Due 12`), not in pills. |
| **Badge** | Text only, `text-caption`, colored by meaning (§3.2), optionally with a 1px `border-border` and `px-1.5 rounded-control`. No filled color pills. |
| **Stat (KPI)** | Label `text-label text-fg-secondary` **above** the value `text-kpi tabular-nums`. An optional delta or context sits in `text-caption text-fg-tertiary`. No box, no icon. A row of stats is separated by whitespace or vertical `border` hairlines. |
| **Section** | `h2`, an optional one-line description (`text-body-sm text-fg-secondary max-w-prose`), then content. No container. |
| **Empty state** | One sentence for what is missing and one primary action for the next step (import → analyze → insights → puzzles). Left-aligned in the content flow. No illustration and no large icon. |
| **Skeleton** | Neutral `bg-surface-hover` blocks with the shape and size of the final content (no layout shift). An opacity pulse at `duration-slow`; static under reduced motion. No spinners, except a 14px inline indicator inside a button that is working. |
| **Breadcrumbs** | `text-label text-fg-secondary`, separated by `/` in `fg-tertiary`. The current page is `text-fg` with `aria-current="page"`. |
| **Nav item** | `text-label`. Active: `text-fg` with a 2px accent leading bar and `aria-current="page"`. Inactive: `text-fg-secondary`, hover `text-fg`. A due-puzzle count follows as mono text (`Puzzles 12`). |
| **Tooltip** | Native `title` for supplementary detail only. Never put information that is needed to act only in a tooltip. |

---

## 7. Tables

Tables are the primary evidence format for games, weaknesses and openings.

- **Full width** of their column span. Semantic `<table>`, `<thead>` and `<th scope="col">`. Each table has a `<caption>` (visually hidden if a heading already names it).
- **Header:** `text-label text-fg-secondary`, sentence case, `bg-surface`, sticky when the table scrolls.
- **Rows:** `text-body-sm`, row height 40px, a `border-b border-border` divider. No zebra stripes and no vertical rules. Hover is `bg-surface-hover` only when the whole row is a link.
- **Alignment:** text left; numbers, evals, dates and counts **right**, in `font-mono tabular-nums`. Units go in the header (`Accuracy %`), not in every cell.
- **Columns earn their place.** If a column repeats a value from the page header or another column, drop it.
- **Clickable rows** have one real `<a>` in the primary cell, with the row hover as an affordance. Don't put click handlers on `<tr>`.
- **Empty and partial values:** an em dash `—` in `fg-tertiary`, never `0` or `N/A` when the value is unknown.

---

## 8. Chess UI

| Element | Rules |
|---|---|
| **Board** | Squares `board-light` / `board-dark`, desaturated so marks read on top. Framed by `rounded-container border border-border-strong`. **Nothing overlays the board** except engine arrows and square highlights: last move as a 25% `accent` fill, best move as an `accent` arrow. No hover effects, grain or decoration. Coordinates in `text-caption`. |
| **Eval bar** | 28px wide, the board's height. White's share (`eval-white`) fills from White's side. The number sits inside the bar at the leading edge in `font-mono text-caption tabular-nums`. It animates with `transform: scaleY` (not `height`) at `duration-base`, and doesn't animate under reduced motion. |
| **Move list** | Two columns: move number (`fg-tertiary`, right-aligned) and the white and black SAN, all `font-mono text-body-sm`. Each move is a button. The **selected** move is `bg-accent-subtle text-fg` with `aria-current="true"`. The classification glyph follows the SAN in its class color (`Nxe5??`). It auto-scrolls the selection into view with `block: nearest` and no smooth scroll. |
| **Classification** | Always glyph + color: `??` blunder, `?` mistake, `?!` inaccuracy, `★` best. Good, excellent and book have no glyph and no hue. Where a word is shown (summary table, puzzle header), the word comes first and the glyph follows it. |
| **Notation** | SAN, FEN, PGN and UCI are always `font-mono`. FEN and PGN wells are `bg-surface rounded-control p-3`, selectable, with a text "Copy" button. |
| **Accuracy / ACPL** | `font-mono tabular-nums`, right-aligned. White's column is listed first. Player names head the columns, not color dots alone. |

---

## 9. Charts

The only charts are the **eval graph** and small distribution bars on insights. Rules:

- **Direct labels, no legends.** Label marks and lines where they are (`23. Nxe5?? −3.4`), not in a separate key.
- **The eval graph** plots White's win percentage over plies.
  - Area in `eval-white` over the `eval-black` ground, with the 50% line as an `eval-midline` dashed hairline.
  - Marks: circles 4px in radius for inaccuracy, mistake and blunder **only**, in their class color, with the glyph in their accessible title.
  - The current ply is a 1px `accent` vertical line.
  - Click or keyboard (←/→) moves the ply.
  - The top 3 swings are labeled with move number, SAN, glyph and eval, in `text-caption font-mono`.
- **No gridlines** except the midline. **No 3D, gradients, shadows or animation on load.**
- **Axes:** label only what can't be inferred. The graph's x-axis is implicit (moves); show the start and end move numbers in `text-caption fg-tertiary`.
- **Every chart has a text equivalent:** `role="img"` plus an `aria-label` summary, and the same facts available in the move list or table.
- **Distribution bars** (for example, mistakes by phase) are horizontal, in neutral `fg-secondary` fills. A hue appears only when the bar *is* a classification. The value is printed at the bar's end in mono.

---

## 10. Icons

Default: **no icon; use the word.**

- **An icon is allowed only when it speeds recognition** beyond what the word does:
  - the board controls (first, previous, next, last, flip), which are universally recognized and repeated often
  - external-link markers
  - a close (×) on dismissible UI
  - the inline status indicator in a working button
- **Never:**
  - icon tiles (an icon in a tinted square or circle)
  - icons as decoration next to headings or feature titles
  - emoji or Unicode pictographs as icons (`⇣ ♞ ◎ ✓`)
  - decorative numbered badges
  - icons larger than 20px
- **Implementation:** inline SVG from one module (`components/ui/icons.tsx`), on a 24px viewBox, with `stroke="currentColor"`, a stroke width of 1.5, `fill="none"`, and `aria-hidden="true"`.
- **Sizes:** 16px (`size-4`) next to `label` and `body-sm` text; 14px inside 32px buttons with text; 20px maximum for icon-only controls. The icon inherits the text color, never its own hue.
- **Placement:** inline icons sit at the **start** of the label (end only for external-link arrows), gap 6px (`gap-1.5`), vertically centered with `items-center`; never baseline-aligned by margin hacks.
- **Icon-only buttons** have an `aria-label`, a `title` matching it, and a hit target of at least 32×32px even when the glyph is 16px.
- **Glyphs that are notation are text, not icons:** `??`, `?`, `?!`, `★`, `→` in links, `/` in breadcrumbs, `·` separators. They use the font, not SVG.

---

## 11. Motion

- **Default is stillness.** Animate only a **state change** (the selection moved, a panel opened, a value updated) or **continuity** (a page replaced a skeleton).
- **Only `transform` and `opacity`.** Never animate width, height, top/left, color, box-shadow or filter. The eval bar uses `scaleY`, not `height`.
- **Durations:** `fast` 120ms (hover, press), `base` 200ms (value change, open or close), `slow` 300ms (content replacing a skeleton). **Easing:** `ease-standard`, or `ease-exit` for leaving.
- **No** entrance staggers, scroll-triggered reveals, parallax, hover lifts or scaling, typewriter effects, looping ambient motion or page-transition animations.
- **`prefers-reduced-motion: reduce`:** every transition and animation duration becomes 0, and skeletons stop pulsing. This is set globally in `globals.css` and not left to each component.

---

## 12. Accessibility

- AA contrast, enforced by the token test.
- Meaning is never color alone (§3.2).
- **Focus ring:** `outline: 2px solid var(--color-accent); outline-offset: 2px` on `:focus-visible`, globally. Never `outline: none` without this replacement.
- One `h1` per page and no skipped heading levels. A skip-to-content link is the first focusable element in the shell.
- Every interactive element is a real `<button>` or `<a>`. Hit targets are ≥ 32×32px.
- Board and graph controls are keyboard-operable (←/→ moves, Home/End first and last).
- `aria-live="polite"` for analysis progress and import results.

---

## 13. Copy

- **Plain, specific and short.** Name the thing and the number: "12 puzzles due", not "Your training awaits".
- **Sentence case.** No exclamation marks, no AI clichés ("unlock", "supercharge", "seamless", "journey", "elevate"), and no noir or themed headings. Page titles are literal: Dashboard, Games, Insights, Puzzles.
- **Errors** say what happened and what to do: "Couldn't reach Chess.com. Try again in a minute."
- **Numbers carry their units and comparison:** "Accuracy 81.2% · last 20 games".

---

## 14. Rejected patterns (AI-slop defaults)

Any of these blocks a review:

| Don't | Do instead |
|---|---|
| All-caps or tracking-wide eyebrow above a heading | The heading alone |
| Icon in a tinted tile next to every feature | Text rows: title + one sentence |
| Decorative numbered circles or badges for steps | An `<ol>` with plain numerals in the text flow |
| Grid of identical cards (3 or 4 across) | A table, a definition list or rows divided by hairlines |
| Cards inside cards; every section boxed | Whitespace + one hairline; containers only for table, board and interactive panel |
| Gradient text, glows, blobs, glass, background patterns | The flat `canvas` |
| Big centered hero with a vague promise | A left-aligned, specific claim plus real evidence (a sample) |
| Colored fills or pills for status and classification | Colored **text** + glyph or word |
| A blue primary button | Inverted monochrome primary; blue is focus and selection only |
| Legends on charts | Direct labels |
| Spinners | Shaped skeletons |
| Hover-lift and scale, staggered fade-ins | No motion |
| The same fact in two sections | Say it once, where it's used |

---

## 15. Page blueprint: `/` (landing)

The landing page is static and prerendered (M2). Ground-up layout on the 12-column grid. All four existing `data-testid`s stay.

1. **Hero** (`data-testid="hero"`), cols 1–7, left-aligned:
   - `h1` in `text-display`, stating the specific claim (what goes in, what comes out).
   - One paragraph, `text-body text-fg-secondary max-w-prose`.
   - Actions: a primary button "Open Chessus" (`data-testid="landing-cta"`, → `/dashboard`), plus a secondary text line "Free · sign in with email, Google or GitHub" in `text-caption text-fg-tertiary`.
2. **Evidence sample**, cols 8–12. A static, labeled "Example analysis":
   - a mini eval graph (inline SVG, the same rules as §9) with two direct-labeled swings
   - the three move-list rows around the blunder, in mono with glyphs
   - one line of result text: "Missed fork, 23 … Nxe5?? (−3.4)"

   No screenshots, device frames or shadows.
3. **What it does** (`data-testid="features"`), cols 1–12. Four rows, divided by `border-border` hairlines:
   - each row: the feature name in `h3` (cols 1–4) and one or two sentences in `body-sm fg-secondary` (cols 5–11)
   - no icons and no cards
4. **How it works**, cols 1–8. An `<ol>` of three steps in body text, with the numerals as list markers in `fg-tertiary`. No badges.
5. **Facts line**, mono and tabular: `Stockfish 19 · runs in your browser · up to 1,500 games · free`.
6. **Footer** (`data-testid="landing-footer"`): `text-caption fg-tertiary`, a privacy note and the non-affiliation note, separated by a top hairline.

---

## 16. Review checklist (every UI PR)

- [ ] Only semantic tokens: no raw hex, default palette or arbitrary values.
- [ ] Every hue encodes meaning and has a non-color cue.
- [ ] Mono + `tabular-nums` on all chess data and numbers. Numeric columns are right-aligned.
- [ ] One `h1`, the role scale only, prose ≤ 68ch, no eyebrows.
- [ ] No cards in cards, no decorative containers, no repeated facts.
- [ ] Icons: allowed cases only, ≤ 20px, `currentColor`, labeled.
- [ ] Motion: state changes only, transform/opacity, reduced-motion respected.
- [ ] Keyboard: visible focus, real buttons and links, ≥ 32px targets.
- [ ] All existing `data-testid`s preserved. `pnpm test` (including `design-tokens.test.ts`) passes.
