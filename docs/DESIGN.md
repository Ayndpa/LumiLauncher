# Lumi Design & Engineering Rules

These are the rules every change to Lumi must follow: layering, the IPC contract, design tokens, motion, security, error handling, required checks and performance budgets. Pull requests that break them will not be merged.

This public version mirrors the maintainer's internal development contract, with the same section numbers — when a code comment says "section 5" or "section 8, rule 6", it refers to this document. If a passing idea conflicts with this document, this document wins.

See [ARCHITECTURE.md](../ARCHITECTURE.md) for the code layout and [CONTRIBUTING.md](../CONTRIBUTING.md) for how to contribute.

## 1. Product Statement & Decision Rule

**A launcher where there is always a game ready to click** — the fewest possible clicks from double-clicking the icon to being in the game.

Every new feature starts with one question: **does it get players into the game faster, or slower?** If slower, it is not built, or it waits.

## 2. Layers & Dependency Direction

```
app/src (React UI)
   │  calls the backend only through the generated functions in app/src/lib/bindings.ts
   ▼
app/src-tauri (app shell) ── commands / events / windows / logging
   │  calls crates/core only; no business logic here
   ▼
crates/core (core library, pure Rust) ── also used by crates/cli (command-line debugging tool)
```

| From | To | Allowed |
|---|---|---|
| UI | generated `commands` / `events` from `@/lib/bindings` | ✅ |
| UI | raw `invoke("string")` calls | ❌ |
| App shell | `crates/core` | ✅ |
| `crates/core` | `tauri` or any UI-related crate | ❌ **Never** |

Inside the core library, from bottom to top (lower layers must not depend on higher ones):

```
fs / config / redact / jobs  ←  net  ←  meta  ←  java / auth  ←  install / content / modpack  ←  launch
```

## 3. UI Boundaries

- Do not add plugins that touch the system directly, such as `@tauri-apps/plugin-fs` or `@tauri-apps/plugin-shell`
- The UI never builds file paths and never touches tokens. It only knows **IDs** (instance ID, account ID, job ID); the core library resolves paths
- External links open only through `@tauri-apps/plugin-opener`, handed to the system browser

## 4. Interface Contract

- Command names follow `<domain>_<action>`, e.g. `settings_get`, `jobs_cancel` (they become `commands.settingsGet` in the frontend)
- Commands that can fail return `Result<T, AppError>`. `AppError` has three fields: `code` (`<domain>.<reason>`), `message` (a plain-language Chinese message) and `detail` (redacted technical details). The English UI looks up its translation by `code` under `error.backend.*` in `en.json`
- The frontend unwraps results with `unwrap()` from `@/lib/api`; failures throw `CommandError`
- When adding or changing a command, change the core function, `commands.rs`, the registration in `lib.rs` and the regenerated `bindings.ts` **in the same commit**
- `bindings.ts` is generated — **never edit it by hand**; run `cargo test -p launcher-app` to regenerate it
- Numbers crossing the process boundary are always `f64` / `u32`, never `u64` / `i64` (JavaScript loses precision)

## 5. Copy & Tokens

### Copy

- All user-visible text goes through i18n (`app/src/locales/zh-CN.json` and `en.json`; both files must have identical keys and placeholders, enforced by a unit test). Keys follow `<page>.<section>.<name>`. Logs and code comments are exempt, as is the dev-only component gallery (`app/src/dev/`)
- **Hint text** (the grey line under a setting, the intro of a dialog, input placeholders) **follows the existing copy**: written, concise, one or two sentences saying what the option controls and when to change it or what to do if something goes wrong (e.g. "Number of files downloaded at the same time. Lower this if your connection drops."). Avoid casual phrasing. New hints follow the tone of the existing ones
- Hidden content must be visible on hover: "+N" uses `MoreTag` from `ui/HoverCard` to list the hidden items, names or descriptions that may be truncated use `Truncated`, and details that are hidden by design use `HoverHint`. Never use the browser's native `title` tooltip

### Tokens: Four Layers (3.4)

- **Colors, radii, shadows, fonts and motion** come only from the tokens in `app/src/styles/tokens.css` (through Tailwind semantic classes: `bg-surface`, `bg-surface-recessed`, `bg-overlay`, `text-fg-muted`, `border-line`, `border-line-subtle`, `border-line-strong`, `border-line-accent`, `bg-accent`…).
- The file has four layers, and each layer only references the ones below it:
  1. **Base** (`:root`, theme-independent): fonts, radii, z-index, durations and springs, icon sizes (`--icon-badge` 12 / `--icon-inline` 16 / `--icon-tool` 20 / `--icon-entry` 24), control heights (`--control-h` 36 / `--control-h-sm` 32), the press scales (`--press-scale: 0.97` for controls, `--press-scale-wide: 0.985` for whole rows and large cards), the accent's hue / lightness / chroma and the day / night base hues.
  2. **Semantic** (the two `[data-theme]` blocks): surfaces, text, lines and specular ridge, status colors, shadows, the home stage and atmosphere, illustration and export palettes.
  3. **Material** (same two blocks): `--mat-*`, read only by the four `lumi-mat-*` utilities.
  4. **Component** (one shared `[data-theme]` block): selection `--sel-*`, hover `--hover-bg`, navigation `--nav-beam`. They only reference semantic tokens and are identical in both themes.
- The light and dark blocks declare exactly the same set of variables, and only semantic and material ones. Every variable that depends on the accent lives in an "accent-derived" block whose selector also matches `.accent-scope`, so an area with its own accent (instance cards use their world color) recomputes all of them. `app/src/styles/tokens.test.ts` enforces all three rules.
- **Four-tier borders & 1px specular ridge**: `--line-subtle`, `--line`, `--line-strong`, `--line-accent`, plus `inset 0 1px 0 var(--specular-top)` and subtle `--ambient-bleed`. Never hardcode `border-accent/55` or color literals (`#fff`, `rgb()`, `oklch()`); Tailwind's built-in palette is disabled.
- Switching light / dark only changes variables, never components (the Mica backdrop is retired; the window is always solid).
- **One material: Lumi Glass (3.3)**. Every container picks one of four material utilities instead of using `bg-surface` / `bg-overlay` / `bg-hero-chip` directly as its background:
  - `lumi-mat-float`: floating layers (capsules, popovers, menus, selects, tooltips, hover cards, launch island, toasts, world switcher, command palette)
  - `lumi-mat-panel`: panels (dialogs, the settings shell, the content slab of non-home pages)
  - `lumi-mat-card`: cards (list cards, settings groups, cards inside dialogs)
  - `lumi-mat-well`: wells (inputs, search fields, segmented tracks, switch tracks)
  - Each tier uses the same recipe — base color, opacity, blur tier, hairline edge (bright top `--mat-*-edge-top`, dark bottom `--mat-*-edge-bottom`; wells are the other way round), specular ridge, a faint diagonal gloss, tinted shadow and text color. Dark obsidian is near-black and low-chroma (13–15% lightness); cards sit only 2% above the panel and separate by edge and gloss, not by a slate fill. Light porcelain is airier with cool grey hairlines. A material utility owns background, border and shadow, so never stack `bg-*` / `shadow-*` / border color classes on the same element (enforced by `scripts/check-ui-consistency.mjs`).
  - Two tones that follow the theme only: **light is all porcelain, dark is all obsidian** (near-black night blue 268 with a fine bright edge, translucent so the world light shows through). Capsules, panels and menus on top of world screenshots follow the theme too; the tones are never mixed. Inside porcelain capsules, the `on-hero` text tokens fall back to the body text colours.
- **Five-tier Z-axis optical depth** (`L0` window canvas `--bg` → `L1` workspace `--surface-2` & recessed groove `--surface-recessed` → `L2` card/control `--surface` & `--surface-elevated` → `L2+` cards inside dialogs `--overlay-card` via `[role="dialog"] { --surface: var(--overlay-card); }` → `L3` always-opaque overlays `--overlay` → `L4` floating optical islands). Layers floating above other content always use `bg-overlay` (never `bg-surface`).
- **Global Z-index contract**: use only `--z-sticky` (15), `--z-chrome` (20), `--z-dock` (30), `--z-hud` (35), `--z-popover` (40), `--z-dialog` (50), `--z-portal-menu` (55), `--z-lightbox` (60), `--z-toast` (70). Never introduce ad-hoc `z-[999]`.
- The accent color is given only as "hue + chroma"; lightness is computed by `lib/color.ts` against the strictest surfaces it actually sits on in each theme (`STRICT_SURFACES`: hover, well and `--surface-2` in light; hover, card-hover and `--overlay-card` in dark, plus `--accent-soft` on top) so text on the accent and accent-colored text both reach ≥ 4.5:1 for every hue. A unit test checks those surfaces against the values in `tokens.css`. Changing the accent goes through `lib/themeEngine.ts`.
- **Blur lives only inside materials**: `backdrop-filter` is enabled only by `lumi-mat-float` (`high` 22px / `balanced` 10px / `lite` none) and by `lumi-mat-panel` (on `high` only: 14px for the content panel, 24px for dialogs, for depth only with no saturation boost), and falls back to an opaque surface only while a game is running (`data-lumi-state="playing"`). While a dialog is open the root gets `data-dialog-open` and the content panel (`data-board`) turns opaque, so at most two large blurs run at once; dialogs and the lightbox are portalled to `body`. An unfocused window keeps both its animations and its glass. Components never write `backdrop-blur-*` or `filter: blur`. Blurred page backgrounds use images pre-blurred (and saturation-boosted once) by the backend (the image protocol's `?blur=` parameter) instead of runtime blur or filters. Away from home, the veil plus the panel glass cover 70–78% of the world in both themes (checked by `styles/tokens.test.ts`). Away from the home screen the whole window also gets a theme veil (`--backdrop-veil`: bright porcelain in light, darkened in dark) and the home scrims fade out, so the title bar and rail match the content panel. The legacy classes `.lumi-glass-hud`, `.lumi-glass-subtle` and `.lumi-spatial-slab` are aliases kept for one release.

### Corner Radii & Six-Tier Form Hierarchy

Five radius levels only: `rounded-badge` (`6px`, static badges and tags), `rounded-row` (`14px`, list rows, icon tiles, inline/action chips), `rounded-panel` (`22px`, panels, cards, menus, hover cards, dropdowns), `rounded-dialog` (`28px`, dialogs, the world switcher, the command palette, content slabs) and `rounded-pill` (`999px`, buttons, inputs, selects, segmented controls, tooltips, icon buttons, avatars, the primary button). Two derived values: `rounded-panel-inner` (concentric: panel radius minus its 6px padding, for rows and menu items inside a panel) and `rounded-pixel` (`3px`, pixel-art player heads). `rounded-full` and arbitrary values such as `rounded-[3px]` are not used. Two rules:

1. **Clickable controls never use `rounded-badge`** — every clickable control is a pill (`rounded-pill`) or a rounded row/chip (`rounded-row`), and controls in the same row share the same height (`h-9` for primary toolbars, `h-8` for compact toolbars).
2. **Six-tier form hierarchy**: Tier 0 solid `CtaButton` → Tier 1 pill `Button` / `Field` / `Select` → Tier 2 horizontal `ui/Tabs` (borderless, selected tab in `text-sel-fg` + bottom `2.5px` accent `layoutId` light rail, never a soft-accent fill or pills; optional `size="sm"` and `tone="hero"`; never hand-roll `role="tablist"`) → Tier 3 `ui/Segmented` (`lumi-mat-well` groove + a raised slider in the card material; the selected option is marked by the slider and `text-sel-fg`, never by a soft-accent fill) → Tier 4 clickable `ActionChip` (`rounded-row` + 3px accent bar; a selected filter uses the selection tokens) → Tier 5 static `ui/Tag` (`rounded-badge`, no hover, no pointer cursor).

### The Six Color Roles

The same everywhere — never one style here and another there:

| Role | Look | Used for |
|---|---|---|
| Selected (where you are) | The selection tokens: soft accent background `bg-sel` (`--sel-bg`) + high-contrast accent text `text-sel-fg` (`--sel-fg`), with `border-sel-edge` (`--sel-edge`) where an edge is needed. Selection text is never plain `text-accent`. Three shapes are allowed, all with `--sel-fg` text: a soft fill (list and dropdown items, filter chips, settings sidebar), a bottom rail (horizontal `ui/Tabs`) and a raised slider (`ui/Segmented`); vertical navigation adds a left beam (`--nav-beam`) | Primary navigation sidebar, rail, group filter chips, segmented controls, selected list/dropdown items, settings sidebar, current page |
| Hovered (mouse or keyboard focus) | Grey background `bg-surface-hover`; ghost buttons lift into the card material | Never the soft accent background; in the command palette, the focused row gets an accent bar on its left |
| The single most important button on a page | Solid accent `bg-accent` (`CtaButton` or `Button` primary) | Continue, Play, New instance |
| Repeated actions | Accent outline + accent text, soft fill only on hover | The install button on every card; the play button on instance cards uses the `card` variant of `IconButton` |
| Done (good news) | Soft accent background + accent text + check mark (favorited is a solid accent ♥) | Installed, favorited, compatible with this instance; never grey, never red |
| Information only | Grey with a thin border (`rounded-badge`) | All static tags |
| Danger | Red | Delete, stop the game |

**Interaction primitives** (3.4): selection and press come from one place. Components never hand-write conditional selected classes (`? "bg-accent-soft …"`), `active:scale-*` or `whileTap` (`scripts/check-ui-consistency.mjs` checks).
- `ui/ChoiceCard` is the only choice card: card material; selected = soft accent fill + accent edge + `text-sel-fg` + a solid check badge (`CheckBadge`) in the top-right corner. Wrap a single-choice group in `role="radiogroup"`.
- `ui/ListOption` for list and dropdown items (no fill at rest, grey on hover, selected = soft fill + trailing check); `ui/NavItem` for vertical navigation (soft fill + left beam).
- `ui/Segmented` has one look only (groove + raised slider; the `chips` variant is gone). `ui/ActionChip` with `selected` is a toggle chip, add `radio` for a single-choice group; its bar lights up only when selected.
- `ui/ToggleIconButton` for on/off icon buttons; `ui/Swatch` for color swatches (selected = a gap and a ring, never scaled up); `CheckboxMark` draws the box inside rows that are checkboxes as a whole.
- The looks live in `global.css` utilities (`lumi-choice`, `lumi-option`, `lumi-toggle`, `lumi-swatch`, `lumi-thumb`, `lumi-dropzone`) and follow `aria-checked` / `aria-pressed` / `aria-selected` / `aria-current`; composite rows with their own buttons inside use `data-selected`. These utilities set the text color themselves, so put `text-fg-muted` on the unselected state only.
- Press: the host element carries `lumi-press` (controls such as buttons, chips and toggles, 0.97) or `lumi-press-wide` (whole rows and large cards, 0.985), reading `--press-scale` / `--press-scale-wide`, which are 1 in Smooth mode and with reduced motion. The element's own transition must include `scale` (the four materials and the utilities above already do).
- A soft accent fill that is a status or "done" rather than a selection carries `ui-allow: hand-selection` with the reason on the same line; status text uses `text-accent-text`, never plain `text-accent`.

**Icons** (3.4 stage 4):
- Four sizes only: 12 (badges), 16 (inline, lists, menus), 20 (side rail, title bar, toolbars, a button's main icon), 24 (large entries, empty states) — `size-3 / 4 / 5 / 6`. The old 10 / 14 / 18 px sizes are gone and `scripts/check-ui-consistency.mjs` rejects them in any component tag. Buttons of 28 / 32 / 40 / 48 px hold them centred on whole pixels.
- Stroke widths are whole physical pixels, recomputed whenever the screen or UI scale changes (`lib/iconStroke.ts`): 20 / 24 grids use `round(1.9 × dpr)` physical pixels (`--lumi-stroke-20`: 2px at 100%, 1.6px at 125%, 2px at 150% and 200%), 16 / 12 grids use `max(1, round(1.25 × dpr))` (`--lumi-stroke-16`: 1px at 100%, 1.6px at 125%, 1.33px at 150%, 1.5px at 200%), and the window caption glyphs use a single physical pixel (`--lumi-stroke-hair`). At 100% and 200% every straight line fills whole pixel columns; at 125% and 150% the width is whole but the position has a phase offset, so not every line can land on the grid.
- Lumi's own icons are drawn on 20×20 and 16×16 grids: straight lines on whole coordinates in the 20 grid (a 2px line covers two pixel columns exactly) and on .5 coordinates in the 16 grid, centred on 8 (icons with a centred vertical line, such as download, sun or the sign, centre on 8.5 so that line lands on a .5 column); parallel lines keep at least one pixel of air between them. Every icon has its own drawing for each grid; a 20px slot never stretches a 16-grid drawing.
- `components/art/LumiIcon.tsx` is the set (23 icons, `LUMI_ICON_NAMES`): Minecraft-style objects, with a small "glow dot" as the signature only where it sits naturally (a window light, a gem, a sun); icons where a dot would be forced, such as play, search or the sun, have none. Lumi's own icons are used at entry points only: the side rail, the title bar, the command palette, the task center, play buttons, the settings section lists and the instance tabs. Tool icons inside rows and fields (a search box's magnifier, a list's plus) stay lucide.
- lucide icons do not scale their stroke with their size (`vector-effect: non-scaling-stroke`): 16px and smaller use `--lumi-stroke-16`, 20px and larger use `--lumi-stroke-20`; a small icon that should be one step bolder carries `lumi-stroke-wide`.
- No permanent `transform`, `filter` (including `drop-shadow`) or `will-change` on an icon or its container; selection glows are vector circles inside the icon.

**Button finish** (3.4): button primitives only use these classes and never write shadows themselves. Solid (`Button` primary / danger, `IconButton` primary) uses `lumi-btn-solid` / `lumi-btn-solid-danger`, a glaze with a 1px top highlight, a faint top-light/bottom-dark gradient and a tinted shadow. Outline (`Button` outline) uses `lumi-btn-line`, the card's edge language with a deeper accent bottom edge and a ridge. The play button on cards uses `lumi-btn-card`, which turns into the glaze when the card is hovered. Ghost buttons use `lumi-btn-ghost`: nothing at rest, the card material on hover or while pressed. Tokens: `--btn-solid-*`, `--btn-line-edge-bottom`, `--btn-danger-shadow`.

### Depth

- Depth comes from the four material tiers (well → card → panel → float), hairline edges, 1px specular ridges and tinted shadows, not from big shadows. The dark theme uses a fixed night-sky blue (`--night-h: 268`) that does not follow the world's colors.
- Text placed directly on world screenshots (with no container, such as the home world name) uses the `on-hero` tokens plus `lumi-hero-text`, and the only scrim is `lumi-hero-scrim`: local shapes behind the text and buttons (bottom-left for the world name, bottom-right for Play, plus thin bands behind the title bar and rail). It never spans the full width or tints the whole picture, so the middle of the screenshot keeps its original brightness and colour; the dark theme and light-on-dark pictures use a local dark scrim with light text, while light-on-bright pictures use a local porcelain glow with body-coloured text (`data-hero-tone`), so the two themes stay easy to tell apart on the home screen. When the picture behind the rail or the top-right icons is too bright or busy (`HeroChrome` in `lib/cover.ts` → `data-hero-rail` / `data-hero-bar`), only that small corner gets a deeper vignette; the icons stay directly on the picture with no capsule behind them. Never write your own white-on-black. Small capsules and buttons there use `lumi-mat-float` (the `hero` variants of `IconButton` / `Tag` / `ActionChip` / `CtaButton`) and follow the theme.

### Same Kind of Thing, Same Place, Same Look

- **Window**: 1200×800 (3:2) by default, 940×600 at the smallest (two side-by-side windows still fit on a 1080p screen at 100%). The first launch sizes the window from the current monitor's work area (`app/src-tauri/src/window_size.rs`: scaled down at 3:2 to within 90% when it does not fit, 1350×900 on large screens, centred); after that the user's own size is remembered and recomputed only when it no longer fits a smaller screen. List pages must still lay out cleanly at the smallest size.
- **Page container**: every page's outermost element uses `PAGE` / `PAGE_X` from `lib/layout.ts` (max width 1152, 32 px side padding); pages never set their own `max-w-*`
- **Going back**: only the group at the top left of the title bar — "Lumi" (home), back / forward (mouse side buttons and Alt + ← / → also work), and the breadcrumb (click an earlier level to jump back). Pages never contain "← Destination" back links
- **Clickable things** show a hand cursor on hover (handled once in `global.css`); disabled ones keep the arrow. A clickable `div` must add `cursor-pointer` itself
- **List pages**: the title row holds the page's most important button; the row below holds search and filters; the view switch is called "Cards / List" (or gallery / featured / list) and sits at the far right of the row directly above the list
- **Tabs** (`ui/Tabs`) switch "which part of this page you are looking at"; **segmented controls** (`ui/Segmented`) switch "filters". Never mix them. Actions on the right of a tab toolbar are always outlined secondary buttons
- **Font sizes** are limited to: 11 (`text-2xs`, badges), 12 (captions), 14 (body), 16, 18 (dialog titles), 20 (home screen primary button), 24 (page titles), 30 (banner titles), 56 (`text-hero`, world name on the home screen). Never write `text-[13px]`. Numeric indicators use `lumi-num` (`tabular-nums`).
- **Section titles** use `ui/SectionTitle`: 14 px medium weight + a grey count; group labels inside panels are 12 px grey
- **Dialogs** all have a "×" at the top right (built into `ui/Dialog` and sticky header of `SettingsShell`); Esc and clicking the backdrop still close them; with stacked dialogs, Esc closes only the top one; confirmation actions live in fixed `Dialog.footer`
- **Window buttons** (minimize, maximize/restore, close): the hit area is a full title-bar-height square; the visible hover is a circle, and close hovers as a red circle
- **All settings are dialogs sharing one shell** (`components/settings/SettingsShell`): global settings (title bar gear / Ctrl + ,) and instance settings (the gear left of "Play" in the instance banner). Groups an instance can override have no toggle: the controls are always shown, displaying the current global value until changed, with a grey "Following global" label with a globe next to the title. Changing anything makes the group the instance's own, and the label turns into an accent "✏ This instance ×"; clicking × returns it to following global

## 6. Motion

- **Six named Motion springs** (`app/src/lib/motion.ts`, keeping `snappy` / `gentle` aliases for compatibility): `snap` (560/36/0.85, ~180ms), `silky` (300/32/1.0, ~280ms), `magnetic` (220/20/0.6, ~240ms), `float` (140/22/1.1, ~380ms), `ritual` (380/26/1.0, ~360ms), `sheet` (420/38/0.95, ~240ms near-critical zero-jitter). Matching analytical CSS `linear()` curves for the three used in CSS live in `tokens.css` (`--motion-spring-snap/silky/ritual`, avoiding Tailwind's `--ease-*` namespace).
- Three standard easing curves (`ease-out`, `ease-in`, `ease-in-out`) and durations: 100 (hover / press), 180 (toggle / switch), 220 (overlays), 260 (enter / leave), 340 (pages), 360 (`ritual`); **one-shot interaction animations are capped at 600 ms** (icon entries may run up to 1 s, because they are sped up to finish within 0.5 s once the pointer leaves), and looping animations are allowed while an element is hovered or focused (they must return to rest when the pointer leaves).
- Animate only `transform` and `opacity`; `transition: all` is forbidden; never animate width, height, position, padding or shadows (use Motion `layout` / `layoutId`, which only animates transforms). Entering or leaving the home screen, the shell's padding changes in one step and the content slab's glass is its own layer (`data-board`) that fades in while growing from 0.98 and shrinks back as it fades out (fade only under reduced motion). Exiting layers set `pointer-events: none` on frame 1; `Stagger` uses a logarithmic delay cap `Math.min(i * 0.028, 0.18)` and is forbidden inside virtualized lists.
- Exception one: the accent color ("accent follows the instance"). The five `--accent-*` variables transition together over 340 ms in `tokens.css`, only in "Rich" mode without reduced motion. Components never write their own color transitions; changing the color only calls `applyAccent` in `lib/themeEngine.ts`. Day/night toggles use native `document.startViewTransition()` circular iris when supported (`useThemeIris`): it grows from the button over 450 ms with an ease-out-sine curve (`ease.iris`, so the revealed area grows almost evenly instead of bursting) and a 96px soft edge (a mask on `::view-transition-new(root)` driven by the registered `--iris-r`); during the switch the root gets `data-theme-switching`, which turns off colour transitions so the new snapshot already has its final colours. It falls back cleanly in `lite` / reduced motion.
- Exception two: ambient light effects (background motes, breathing glow, the very slow push-in of the home screen cover, the progress bar shimmer). Their period may exceed 400 ms, but they animate only `transform` and `opacity`; at most one breathing glow per screen and no more than 24 motes (at most 8 at the bottom of the home screen when it has a world cover); colors only from tokens such as `--mote` and `--accent`; **they must stop in Lightweight mode (`data-fx="lite"`), under reduced motion, and while a game is actively playing or the window is not visible (minimized or fully covered; `data-lumi-paused="true"` for ~0% GPU interference)**. Merely unfocusing the window keeps them playing, like a game launcher; leaving the home screen fades the motes out and holds the cover push-in on its current frame.
- Interface sounds: synthesized with Web Audio only (9 crystal pentatonic cues with 45ms debounce and 2.4kHz low-pass), no third-party dependencies, no network, off by default, and activated only after user interaction.
- **Icon motion director** (`app/src/lib/iconMotion/`): all icon motion is played by one global delegated listener (WAAPI); components never write their own icon hover animations. Each icon has **per-part** clips for enter (played once on hover), idle (looped while hovered) and activate (a different, stronger move on click). Every clip starts and ends at rest and is layered with `composite: add`; when the pointer leaves, nothing is cut off — running clips are sped up to finish within 0.5 s, so sweeping across a row animates every icon. All icons also share a hover pop and a click ripple (the pop is halved for icons whose parts have their own entry, and press feedback belongs to the host's `lumi-press`, so the director no longer squashes the icon); at most three parts of an icon move at once (checked by a unit test); icons that are invisible (opacity 0, such as the hidden half of a two-icon toggle) are skipped; parts only hop, bob, squash, grow or spin, never swing side to side; finished animations are removed so no transform lingers. Motions live in `presets.ts`; the director recognizes icons by class (`lumi-kinetic-<name>` for Lumi's own icons, lucide's built-in `lucide-<name>`; unlisted icons only get the shared pop, squash and ripple), and every part named for a Lumi icon must exist in both of its grids (checked by a unit test). `lucide-react` is pinned to an exact version because upgrades may rename icons. Buttons that should stay still carry `data-icon-still`. The side rail's selection beam slides with its two edges staggered by 120 ms and starts moving on press; the whole app shares one sliding tooltip (200 ms first show, zero delay within a group, 80 ms grace on leave).
- **Character brain** (`app/src/lib/character/`): the home screen character's idle, gaze, blinking, reactions, launcher states and world atmosphere come from one pure state machine; the 2D puppet and the 3D preview only draw it.
- Always respect reduced motion (both the system setting and the app setting) and derived hardware tier `data-gpu-tier="high" | "balanced" | "lite"` (compatible with Rust `EffectsMode` and `data-fx="rich" | "lite"`): `balanced` disables continuous pointer tracking/magnetic pull while keeping springs; `lite` collapses to plain 120ms opacity fades and 2D figure fallbacks.

## 7. Long Lists

Lists that may exceed 30 items must be virtualized (`@tanstack/react-virtual`, see `components/VirtualList.tsx`). No heavy shadows inside list items, and no `backdrop-filter` inside a row: small capsules in rows use the opaque `lumi-mat-card`.

## 8. Security (Violations Will Not Be Merged)

1. The UI never touches paths or secrets (see section 3)
2. Every untrusted path (file names inside modpacks, archive entries, file names returned by the network) **must go through `launcher_core::fs::safe_join`**
3. Every configuration write uses `launcher_core::fs::write_json_atomic` (atomic write)
4. Every download is verified by hash and size; on mismatch it is deleted and downloaded again
5. All logs are redacted (file logs are redacted automatically; wrap token-like values in `launcher_core::redact::Secret`)
6. When launching Java or running installer processors, pass arguments as an array — **never join them into a single command string**
7. Metadata and files come directly from official sources (Mojang, each mod loader, Modrinth, CurseForge). Never use third-party game-file mirrors or other launchers' own metadata servers. CurseForge downloads use only the URLs the platform provides; files whose authors disallow third-party downloads go through the manual download flow — **never derive or guess CDN URLs**. The official API uses Lumi's own key, and **the key is sent only to CurseForge's own domains**
8. Never copy code from any GPL project or from PCL. When porting MIT / Apache code, state its source and license at the top of the file and keep the original license file next to it (as `app/src-tauri/windows/installer.nsi` does). When adding a direct dependency, add an entry to the in-app list in `app/src/components/settings/aboutData.ts`
9. Launching the game accepts only an online Java Edition entitlement obtained through Lumi's own Microsoft application, and the official profile of the same account. The desktop app, shortcuts and the command line share the core launch authorization boundary. Offline usernames, third-party authentication servers and authentication injectors are not accepted
10. No `unsafe` (`unsafe_code = "forbid"` across the workspace); system APIs are used only through existing safe wrapper crates. The single exception is `crates/winmem`: each `unsafe` block contains exactly one call and must carry a `// SAFETY:` comment explaining why it is sound (enforced by clippy). It is used only by the app shell and the command-line tool; the core library does not depend on it

## 9. Error Handling

- No `unwrap()` / `expect()` in non-test Rust code (clippy reports them); when truly necessary, use `#[allow]` with a written reason
- No empty `catch` and no swallowed errors — log at least one line
- The frontend catches three things: global errors, unhandled promise rejections and render errors (`ErrorBoundary`). **Never a blank screen**
- Errors shown to users must be in plain language, with a "next step" button whenever one makes sense

## 10. Required Checks Before Committing

```powershell
pnpm check
```

It runs, in order: `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `pnpm typecheck`, `pnpm lint` and `pnpm test`. If you changed the UI, also run `pnpm --dir app build` followed by `pnpm check:bundle`.

After changing the core library or commands, start the app once with `pnpm dev`; changes that affect launching the game must actually be tested by entering a game.

## 11. Dependencies

- Every new dependency must pass three questions: is there something lighter? Is it actively maintained? Is its license compatible with `GPL-3.0-only`?
- No second component library or animation library (animation uses Motion only)
- Pre-release dependencies (`specta`, `tauri-specta`, `specta-typescript`) must be pinned to exact versions with `=`

## 12. Performance Budget

Cold start to first screen < 0.8 s; click feedback < 100 ms; animations at a steady 60 fps; first-screen JS ≤ 320 KiB gzipped (enforced in CI by `pnpm check:bundle`); at most one long task (> 50 ms) on the first screen. Heavy routes, `skinview3d`, and transient studios/wheels are lazy-loaded and icons are imported individually.
