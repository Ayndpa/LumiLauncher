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

## 5. Design System (Lumi 3.4)

> In one line: looks come only from tokens, the four materials and the primitives in `components/ui/`; components only arrange them. `scripts/check-ui-consistency.mjs` enforces the items marked "(checked)"; the dev build's design system page (`#/dev/system`) shows the whole set.

### 5.1 Copy

- All user-visible text goes through i18n (`app/src/locales/zh-CN.json` and `en.json`; both files must have identical keys and placeholders, enforced by a unit test). Keys follow `<page>.<section>.<name>`. Logs and code comments are exempt, as are the dev-only pages (`app/src/dev/`)
- **Hint text** (the grey line under a setting, the intro of a dialog, input placeholders) **follows the existing copy**: written, concise, one or two sentences saying what the option controls and when to change it or what to do if something goes wrong (e.g. "Number of files downloaded at the same time. Lower this if your connection drops."). Avoid casual phrasing
- Hidden content must be visible on hover: "+N" uses `MoreTag` from `ui/HoverCard`, names or descriptions that may be truncated use `Truncated`, details hidden by design use `HoverHint`. Never use the browser's native `title` tooltip

### 5.2 Tokens

- **Colors, radii, shadows, fonts and motion** come only from the tokens in `app/src/styles/tokens.css`, through Tailwind semantic classes (`text-fg-muted`, `border-line`, `bg-accent`…). No color literals in components (`#fff`, `rgb()`, `oklch()`); Tailwind's built-in palette is disabled; canvases (share cards, exports) read computed token values (checked)
- **Four layers**, each referencing only the ones below: base (`:root`: fonts, radii, z-index, durations and springs, icon sizes `--icon-*`, control heights `--control-h*`, press scales `--press-scale: 0.97` / `--press-scale-wide: 0.985`, the accent's hue / lightness / chroma, day / night hues) → semantic and material (the two `[data-theme]` blocks, which declare exactly the same variables) → component (one shared `[data-theme]` block: selection `--sel-*`, hover `--hover-bg`, navigation `--nav-beam`). Everything that depends on the accent lives in an "accent-derived" block whose selector also matches `.accent-scope`, so an area with its own accent recomputes all of it. `styles/tokens.test.ts` enforces these rules
- Switching light / dark only changes variables, never components (the window is always solid; Mica is retired). The dark base is a fixed night-sky blue (`--night-h: 268`) that does not follow the world's colors
- The accent is given only as "hue + chroma"; lightness is solved by `lib/color.ts` against the strictest surfaces it actually sits on in each theme (`STRICT_SURFACES`, checked against `tokens.css` by a unit test), so every hue reaches ≥ 4.5:1. Changing the accent goes through `lib/themeEngine.ts`
- Z-index only from `--z-*` (`15/20/30/35/40/50/55/60/70`; 35 is the home HUD, 55 portalled menus); never `z-[..]` (checked)
- **Five radii**: `rounded-badge` (6px, static badges; never on clickable things), `rounded-row` (14px, list rows, icon tiles, clickable chips), `rounded-panel` (22px, panels, cards, menus, notices, dropdowns), `rounded-dialog` (28px, dialogs, world switcher, command palette, content slab), `rounded-pill` (999px, buttons, inputs, segmented controls, tooltips, icon buttons, avatars); derived `rounded-panel-inner` (panel radius minus its 6px padding) and `rounded-pixel` (3px, pixel heads). No `rounded-full` or `rounded-[..]` (checked)
- **Font sizes** are limited to 11 (`text-2xs`, badges), 12 (`text-xs`, captions), 14 (`text-sm`, body), 16 (`text-base`), 18 (`text-lg`, dialog titles), 20 (`text-xl`, the home screen's big button), 24 (`text-2xl`, page titles), 30 (`text-3xl`, banners), 56 (`text-hero`, the home world name); never `text-[15px]` (checked). Numbers use `lumi-num`

### 5.3 Material: Lumi Glass

- Every container picks one of four materials instead of using `bg-surface` / `bg-overlay` / `bg-hero-chip` as its background (checked):
  - `lumi-mat-float`: floating layers (capsules, popovers, menus, selects, tooltips, hover cards, launch island, toasts, world switcher, command palette)
  - `lumi-mat-panel`: panels (dialogs, the settings shell, the content slab of non-home pages)
  - `lumi-mat-card`: cards (list cards, settings groups, cards inside dialogs)
  - `lumi-mat-well`: wells (inputs, search fields, segmented tracks, switch tracks)
- One recipe per tier: base color, opacity, blur tier, a hairline edge that is bright on top and dark at the bottom (wells the other way round), a specular ridge, a faint diagonal gloss, a tinted shadow and a text color. A material owns background, border and shadow, so never stack `bg-*` / `shadow-*` / border colors or `hover:bg-*` on it (checked)
- Two tones that follow the theme only: **light is all porcelain, dark is all obsidian** (near-black night blue with a fine bright edge, translucent so the world light shows through), including capsules, panels and menus on world screenshots; never mixed. Inside porcelain capsules the `on-hero` text falls back to the body colors. Depth comes from the tiers' contrast, hairlines, ridges and tinted shadows, not from big shadows
- **Blur lives only in materials**: `backdrop-filter` is enabled only by `lumi-mat-float` (`high` 22px / `balanced` 10px / `lite` none) and `lumi-mat-panel` (on `high` only: 14px for the content slab, 24px for dialogs, depth only, no saturation boost). It turns opaque while a game runs (`data-lumi-state="playing"`); while a dialog is open the root gets `data-dialog-open` and the content slab (`data-board`) turns opaque, so at most two large blurs run at once; dialogs and the lightbox are portalled to `body`; an unfocused window keeps its glass. Components never write `backdrop-blur-*` or `filter: blur` (checked); blurred page backgrounds use images pre-blurred by the backend (the image protocol's `?blur=`)
- Away from home, the veil plus the slab glass cover 70–78% of the world in both themes (`styles/tokens.test.ts`), and the whole window gets a theme veil (`--backdrop-veil`) while the home vignette fades out
- **Text directly on the home screenshot** (no container, such as the world name) uses the `on-hero` tokens plus `lumi-hero-text`; the only scrim is `lumi-hero-scrim`, in local shapes (bottom-left behind the world name, bottom-right behind Play, thin bands behind the title bar and rail). It never spans the full width or tints the whole picture. Dark theme and light-on-dark pictures get a local dark scrim with light text; light-on-bright pictures get a local porcelain glow with body-colored text (`data-hero-tone`). When the corner behind the rail or the title bar is too bright or busy (`HeroChrome` in `lib/cover.ts` → `data-hero-rail` / `data-hero-bar`), only that corner gets a deeper vignette; the icons stay directly on the picture with **no capsule behind them**. Small capsules and buttons there use the primitives' `hero` variants (`lumi-mat-float`); never write your own white-on-black
- The local spotlight edge (`.lumi-specular-card`, pure CSS `mask-composite: exclude`) is `high` only and never inside virtualized lists

### 5.4 The Six Color Roles

The same everywhere:

| Role | Look | Used for |
|---|---|---|
| Selected (where you are) | Selection tokens: soft fill `bg-sel` + high-contrast `text-sel-fg`, `border-sel-edge` where an edge is needed; never plain `text-accent`. Three shapes: a soft fill (list and dropdown items, filter chips, settings sidebar; choice cards add a solid check badge), a bottom rail (`ui/Tabs`) and a raised slider (`ui/Segmented`); vertical navigation adds a left beam (`--nav-beam`) | Rail, settings sidebar, filters, selected items, current page |
| Hovered | Grey `bg-surface-hover`, never the soft accent; the focused command palette row gets an accent bar; ghost buttons lift into the card material | |
| The single most important button | Solid accent (`CtaButton` or `Button` primary) | Continue, Play, New instance |
| Repeated actions | Accent outline + accent text, soft fill on hover only; instance cards use the `card` variant of `IconButton` for Play | Install on every card |
| Done (good news) | Soft accent fill + `text-accent-text` + a check (favorited is a solid accent ♥); never grey or red. In a conditional branch, mark the line with `ui-allow: hand-selection` and the reason | Installed, favorited, compatible |
| Information only | `ui/Tag` `neutral`: grey with a thin border | All static tags |
| Danger | Red | Delete, stop the game |

Accent text: accent-colored **text** always uses `text-accent-text` (enough contrast); `text-accent` is for icons, spinners and dots only, and never for text on a soft accent fill (checked).

### 5.5 Primitives: which one gives which look

Components never hand-write these looks:

| Need | Use | Rules |
|---|---|---|
| Choice card (theme, body type, export format…) | `ui/ChoiceCard` (+ `CheckBadge`) | Card material; selected = soft fill + accent edge + `text-sel-fg` + a solid check badge; wrap a single-choice group in `role="radiogroup"` |
| Selected list / dropdown item | `ui/ListOption` | Selected = soft fill + trailing check |
| Vertical navigation (rail, settings sidebar) | `ui/NavItem` | Soft fill + left beam |
| "Which part of this page" | `ui/Tabs` | `text-sel-fg` + a 2.5px accent `layoutId` rail; never hand-roll `role="tablist"` (checked); actions on the right are outlined secondary buttons |
| A filter (single choice) | `ui/Segmented` | One look: groove + raised slider; never mixed with tabs |
| Clickable chip / multi-select filter | `ui/ActionChip` | `selected` makes it a toggle, add `radio` for a single-choice group; the bar lights up only when selected |
| On/off icon button | `ui/ToggleIconButton` | |
| Color swatch | `ui/Swatch` | Selected = a gap and a ring, never scaled up |
| Check inside a row that is a checkbox | `CheckboxMark` | |
| Static tag | `ui/Tag` | `rounded-badge`, no hover, no pointer; `tone`: `neutral` (info) / `accent` (done, recommended) / `success` / `warning` / `danger` / `hero` (on screenshots); never hand-build `bg-accent-soft … text-accent` badges (checked) |
| Notice ("pay attention to this") | `ui/Notice` | Four tones `info` / `success` / `warning` / `danger`; a soft tone fill + a matching thin edge + 22px radius, a 16px icon on the left (a default per tone, replaceable), an optional 14px title and 12px body; text is always the body color; `action` on the right, `footer` below the text; never hand-build tinted padded boxes (checked) |
| An icon on a soft accent square | `ui/IconTile` | 32 / 40 / 48 holding 16 / 20 / 24 icons, 14px radius (checked) |
| Buttons | `ui/Button` (primary / secondary / outline / ghost / danger; `md` 36 / `sm` 32), `ui/IconButton`, `ui/CtaButton` | Never hand-build a solid accent button or write `shadow-cta` (checked); controls in one row share a height (`h-9` main toolbars, `h-8` compact) |
| Empty state | `ui/EmptyState` | Dashed frame + a 48 icon tile (or an illustration) + title + one line + optional button |
| Section title | `ui/SectionTitle` | 14px medium + a grey count; group labels inside panels are 12px grey |
| Dialog | `ui/Dialog` | "×" at the top right; Esc and the backdrop close it, Esc closes only the top one when stacked; confirmation actions live in the fixed `Dialog.footer` |

- The primitives' selected looks live in `global.css` (`lumi-choice`, `lumi-option`, `lumi-toggle`, `lumi-swatch`, `lumi-thumb`, `lumi-dropzone`) and follow `aria-checked` / `aria-pressed` / `aria-selected` / `aria-current`; composite rows with their own buttons use `data-selected`. These set the text color themselves, so `text-fg-muted` goes on the unselected state only. Components never write conditional selected classes (`? "bg-accent-soft …"`) (checked)
- **Press**: the host carries `lumi-press` (controls, 0.97) or `lumi-press-wide` (whole rows and large cards, 0.985), which are 1 in Smooth mode and with reduced motion; the element's transition must include `scale`. No `active:scale-*` or `whileTap` (checked)
- **Button finish**: button primitives only use these classes and never write shadows. Solid `lumi-btn-solid` / `lumi-btn-solid-danger` (a glaze: 1px top highlight, faint top-light / bottom-dark gradient, tinted shadow); outline `lumi-btn-line` (a deeper accent bottom edge + ridge); the play button on cards `lumi-btn-card` (turns into the glaze when the card is hovered); ghost `lumi-btn-ghost` (nothing at rest, the card material on hover or press). Tokens: `--btn-solid-*`, `--btn-line-edge-bottom`, `--btn-danger-shadow`
- Clickable things show a hand cursor (handled once in `global.css`); disabled ones keep the arrow; a clickable `div` adds `cursor-pointer` itself

### 5.6 Icons

- **Four sizes**: 12 (badges) / 16 (inline, lists, menus) / 20 (rail, title bar, toolbars, a button's main icon) / 24 (large entries, empty states), i.e. `size-3 / 4 / 5 / 6`; any other size on a component tag fails the check. Buttons of 28 / 32 / 40 / 48 hold them centred on whole pixels (compute vertical centring yourself and round it; no `top-1/2 -translate-y-1/2`); no percentage icon boxes; small badges are at least 16px
- **Strokes are whole physical pixels**, recomputed when the screen or UI scale changes (`lib/iconStroke.ts`): 20 / 24 grids `round(1.9 × dpr)` (`--lumi-stroke-20`), 16 / 12 grids `max(1, round(1.25 × dpr))` (`--lumi-stroke-16`), window caption glyphs one physical pixel (`--lumi-stroke-hair`). At 100% and 200% every straight line fills whole pixel columns; at 125% and 150% the width is whole but the position has a phase offset
- **One set of Lumi icons** (`components/art/LumiIcon.tsx`, 23 icons, `LUMI_ICON_NAMES`): Minecraft-style objects drawn on both a 20×20 and a 16×16 grid (20-grid lines on whole coordinates; 16-grid lines on .5, centred on 8, or on 8.5 for icons with a centred vertical line; at least one pixel between parallel lines); a 20px slot never stretches a 16-grid drawing. The "glow dot" signature appears only where it sits naturally (a window light, a gem, a sun), never forced onto icons like play or search
- **Lumi icons are for entry points only**: the rail, title bar, command palette, task center, play buttons, settings sidebars, instance tabs and the account menu; tool icons inside rows and fields (a search box's magnifier, a list's plus) stay lucide. lucide strokes do not scale with size (`vector-effect: non-scaling-stroke`): 16px and smaller use `--lumi-stroke-16`, 20px and larger `--lumi-stroke-20`, one step bolder with `lumi-stroke-wide`; window caption buttons use native 10×10 vectors
- No permanent `transform`, `filter` (including `drop-shadow`) or `will-change` on an icon or its container (WebView2 rasterises them and they blur); selection glows are vector circles inside the icon

### 5.7 Layout: same kind of thing, same place, same look

- **Window**: 1200×800 (3:2) by default, 940×600 at the smallest (two side-by-side windows fit on a 1080p screen at 100%). The first launch sizes the window from the current monitor's work area (`app/src-tauri/src/window_size.rs`: scaled down at 3:2 to within 90% when it does not fit, 1350×900 on large screens, centred); after that the user's own size is remembered and recomputed only when it no longer fits a smaller screen. When the default size changes, bump `RULE_VERSION` (stored as `.window-size-rule` in the config directory) so sizes remembered under the old rule are recomputed once (3.4 does this for the old 1180×760 default). List pages must still lay out at the smallest size (two columns on the library and Discover, no wrapping in the title and filter rows, the settings dialog fits), and never lose a column at the default size compared with 1180 wide
- **Page container**: every page's outermost element uses `PAGE` / `PAGE_X` from `lib/layout.ts` (max width 1152, 32px side padding); pages never set their own `max-w-*`
- **Going back**: only the group at the top left of the title bar — "Lumi" (home), back / forward (mouse side buttons and Alt + ← / → too) and the breadcrumb. Pages never contain "← Destination" links, and those title bar buttons have no tooltips
- **List pages**: the title row holds the page's most important button; the row below holds search and filters; the view switch sits at the far right of the row directly above the list
- **Window buttons**: the hit area is a full title-bar-height square; the visible hover is a circle, and close hovers as a red circle
- **Toasts** share the floating look (overridden once in `global.css`, kept clear of the title bar)
- **All settings are dialogs sharing one shell** (`components/settings/SettingsShell`: sections on the left, each with its own Lumi icon; content on the right; a sticky "×"): global settings (title bar gear / Ctrl + ,) and instance settings (the gear left of Play in the instance banner). Groups an instance can override have no toggle: the controls are always shown with the current global value until changed, labelled with a grey "Following global" and a globe; changing anything makes the group the instance's own ("✏ This instance ×" in accent; × returns it to global); each section's title row has an outlined "Open global settings" on the right

### 5.8 The checker and exceptions

- `scripts/check-ui-consistency.mjs` (run by `pnpm check:ui`) scans every component outside `components/ui/`, `components/art/` and `dev/` for raw surface backgrounds, hand-written selection, accent as state text, accent text on a soft accent fill, hand-written press scales, press without a `scale` transition, raw radii, materials stacked with hover or background / shadow classes, transitions on width / height / padding / shadow / radius, placeholder backgrounds used as containers, hand-written shadows, hand-built solid buttons, hand-built notices, hand-built icon tiles, off-scale font sizes, runtime blur, color literals, unmanaged infinite animations, ad-hoc z-index and hand-rolled tablists. Icon sizes are checked in `components/ui/` too
- A line that truly needs an exception carries `ui-allow: <rule>` and the reason (`{/* ui-allow: … */}` in JSX). Keep exceptions rare; each new one must explain why no primitive fits

## 6. Motion

- **Six named Motion springs** (`app/src/lib/motion.ts`, keeping `snappy` / `gentle` aliases): `snap` (560/36/0.85), `silky` (300/32/1.0), `magnetic` (220/20/0.6), `float` (140/22/1.1), `ritual` (380/26/1.0), `sheet` (420/38/0.95, zero jitter). Matching CSS `linear()` curves live in `tokens.css` (`--motion-spring-snap/silky/ritual`, avoiding Tailwind's `--ease-*` namespace)
- Three easing curves (`ease-out` to appear, `ease-in` to leave, `ease-in-out` to move) and durations of 100 (hover / press), 180 (toggle), 220 (overlays), 260 (enter / leave), 340 (pages) and 360 (`ritual`) ms. **One-shot interaction animations are capped at 600 ms** (icon entries may run up to 1 s because they speed up to finish within 0.5 s once the pointer leaves); loops are allowed while hovered or focused and must return to rest afterwards
- **Animate only `transform` and `opacity`**: no `transition: all`; never animate width, height, position, padding, shadows or radii (use Motion `layout` / `layoutId`, which only animates transforms) (checked). Entering or leaving the home screen, the shell's padding changes in one step and the content slab's glass is its own layer (`data-board`) that fades in while growing from 0.98 and shrinks back as it fades out (fade only under reduced motion); maximizing snaps the window corners in one step. Exiting layers set `pointer-events: none` on their first frame; `Stagger` caps its delay at `Math.min(i * 0.028, 0.18)` and is forbidden in virtualized lists
- **Exception one: the accent** ("accent follows the instance"). The five `--accent-*` variables transition together over 340 ms in `tokens.css`, only in Rich mode without reduced motion. Components never write their own color transitions; changing the color only calls `applyAccent` in `lib/themeEngine.ts`. Day / night uses a `document.startViewTransition()` circular iris that grows from the button over 450 ms with an ease-out-sine curve (`ease.iris`) and a 96px soft edge (a mask on `::view-transition-new(root)` driven by the registered `--iris-r`); during the switch the root carries `data-theme-switching`, which turns off color transitions. It falls back cleanly in `lite` and under reduced motion
- **Exception two: ambient light** (background motes, breathing glow, the very slow push-in of the home cover, the progress bar shimmer). Periods may exceed 600 ms, but only `transform` and `opacity` animate; at most one breathing glow per screen and no more than 24 motes (at most 8 at the bottom of the home screen when it has a world cover); colors only from tokens such as `--mote` and `--accent`. **They stop in Smooth mode (`data-fx="lite"`), under reduced motion, while a game runs and while the window is not visible (minimized or fully covered; `data-lumi-paused="true"`)**. An unfocused window keeps playing, like a game launcher; leaving home fades the motes out and holds the cover on its current frame
- **Interface sounds**: 9 soft pentatonic cues synthesized with Web Audio (45 ms debounce, 2.4 kHz low-pass), no dependencies, no network, off by default, active only after user interaction
- **Icon motion director** (`app/src/lib/iconMotion/`): one global delegated listener plays all icon motion (WAAPI); components never write their own icon hover animations. Each icon has per-part clips for enter (once on hover), idle (looped while hovered) and activate (a different, stronger move on click); every clip starts and ends at rest and layers with `composite: add`; when the pointer leaves, running clips speed up to finish within 0.5 s, so sweeping across a row animates every icon. All icons share a hover pop and a click ripple (halved for icons whose parts have their own entry; press belongs to the host's `lumi-press`). At most three parts move at once, every part of a Lumi icon exists in both grids, and the motion list matches the icon list (unit tests); invisible icons are skipped; parts only hop, bob, squash, grow or spin, never swing; finished animations are removed. Motions live in `presets.ts` and are matched by class (`lumi-kinetic-<name>`, lucide's `lucide-<name>`); `lucide-react` is pinned to an exact version; buttons that should stay still carry `data-icon-still`. The rail's selection beam slides its two edges 120 ms apart and starts on press; the app shares one sliding tooltip (200 ms first show, zero delay within a group, 80 ms grace on leave)
- **Character brain** (`app/src/lib/character/`): the home character's idle, gaze, blinking, reactions, states and world atmosphere come from one pure state machine; the 2D puppet and the 3D preview only draw it
- Always respect reduced motion (system and app settings) and the effects mode (`data-fx="rich" | "lite"`, with the derived read-only `data-gpu-tier="high" | "balanced" | "lite"`): `balanced` drops continuous pointer magnetism and spotlights; `lite` shortens transitions to 120 ms, keeps only fades and falls back from the 3D character to the 2D sprite

## 7. Long Lists

Lists that may exceed 30 items must be virtualized (`@tanstack/react-virtual`, see `components/VirtualList.tsx`), with no `Stagger` and no per-row `pointermove`. No glass or big shadows inside rows: no `backdrop-filter` in a row, small capsules use the opaque `lumi-mat-card`, and the spotlight edge `.lumi-specular-card` stays out of virtualized lists.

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

Cold start to first screen < 0.8 s; click feedback < 100 ms; a steady 60 fps (entering or leaving home and switching pages never trigger layout: the shell and pages do not animate layout properties, see §6); first-screen JS ≤ 320 KiB gzipped (enforced in CI by `pnpm check:bundle`); at most one long task (> 50 ms) on the first screen; at most two large blurs at once (§5.3). Routes are lazy-loaded, `skinview3d` and heavy dialogs use `React.lazy`, and icons are imported individually. UI changes are checked with the screenshot matrix (`pnpm visual`) against a baseline rather than by eye.
