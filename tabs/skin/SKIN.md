# The skin

Look only: screens, functions, positions and words stay as approved. Working example: `src/main.tsx` in this folder (`node build.cjs`, then `python shot.py <page>`). The Questions tab is the measure and is not touched.

## Colors: each strong fill means one thing

| Fill | Means | Where |
| --- | --- | --- |
| Blue `#0b3c78`, white text | Who or where in this round | Band of a `Sign`. Same blue as `.jl-point-seeker` in `map.css`. Make it a token: `--sign` |
| Question color (`pinStyle`) | One question | Its card, also when it waits in Hideout |
| `bg-curse` | A curse, nothing else | Running curse, "Play a curse" |
| `bg-primary` | The thing to do, or what is chosen | One main button per group, chosen option, filled top row |
| `border-2 border-ring` | In the zone | Seekers' cell, like the zone on the map |

Both themes use the same blue. Never color alone: every fill has a sign or a word.

## Type

| Use | Classes |
| --- | --- |
| Name, button, row title that opens something | `text-[15px] font-semibold` |
| Row in Settings and Players | `text-[15px]` |
| Second line in a row or cell | `text-[13px] text-muted-foreground` |
| Second line in a band, tile label | `text-xs` |
| Small group heading | `text-[13px] font-semibold` |
| Heading in Settings, count in Stations | `text-[17px] font-semibold` |
| Distance of the seekers | `text-[19px] font-semibold tabular-nums`, nothing larger |

- Two weights only: normal and `font-semibold`. Numbers `tabular-nums`.
- Curse names: `text-[15px] font-semibold`, no capitals, no italics. Only the face of a card (`GameCard`) keeps its printed lettering.

## Space, corners, lines

- Sides: `mx-2` for what has a frame, `px-4` for text and ruled rows. Between blocks `gap-2`, between buttons and tiles `gap-1`, inside a `Sign` `p-1.5`.
- Corners: `rounded-md` for buttons, tiles, cards. `rounded-sm` for line badges. Ruled rows and the tray have none.
- `border-input` = can be tapped. `border-border` = only divides. No frame inside a frame except buttons.
- Lists and tables run edge to edge on `bg-card` with `border-y divide-y`. No box around them, no shadows.
- Heights: rows and cells `min-h-[52px]`, buttons `min-h-11`, tiles `min-h-14`, band 52 px.

## Icons

Only `lucide-react` and `TypeIcon`, `PlaceIcon`. Sizes: `size-4` in buttons and beside small text, `size-5` in rows, tiles and headers, `size-6` for the type in a band, `size-7` in the question picker.

The app's sign for a thing stays its sign: Check answers `ClipboardCheck`, time asked for `Scale`, compare `GitCompare`, pause `CirclePause`, found and endgame `Flag`, powerup `WandSparkles`, stations `TrainFront`, notifications `BellRing`. New: Hideout `House`, try questions `FlaskConical`, map views `CircleDot` / `Blend` / `Grip` / `CircleSlash`.

Logo: `public/icon.svg`, `size-6 rounded`, before the title "Game". Nowhere else except the card backs.

## States

- Chosen: `BUTTON_SELECTED`, plus `Check` where there are no words for it.
- Tapped: `hover:bg-accent`. Focus: `focus-visible:ring-2 ring-ring`. Off: `disabled:opacity-50`.
- Needs you: a question shows its colored card; anything else `border-2 border-primary` on `bg-card`. The top row is filled as well.
- Used up, old or missing: `border-dashed`.

## Shared components

Already there: `actionClass`, `primaryClass`, `BUTTON`, `BUTTON_SELECTED`, `Segmented`, `Switch`, `LineBadge`, `Disc`, `GameCard`, `Tray`.

- **`Sign`**: `rounded-md border bg-card overflow-hidden`; band with a 36 px ring and 28 px white disc (as `Disc`), title, second line, one thing at the right; body for buttons or cells. At most one blue one per screen.
- **`CellTable`**: `grid grid-cols-2` with lines between; cell = icon, title, value, optional count.
- **`Rows`** and **`Row`**: `Row` of `settingsParts.tsx` with an optional icon or marker in front, and value plus `ChevronRight` or `Switch` at the end.
- **`Tiles`**: the tile of `CategoryGrid` (`text-xs`, icon above), 3 or 4 columns.
- **`PlayerMarker`**: the marker of the map (`.jl-point-seeker`, `.jl-point-person`, `.jl-stale`) at 7/8 of its size, overlapping by 8 px in a group, side by side when old.
- **`SeekerCells`**: see below. Replaces `SeekerDistances`.
- **`GameCard` with `mini`**, for six in a row: name up to 20cqw instead of 12.5, without "Curse of the". Otherwise it is 7 px and unreadable.

## SeekerCells

One cell per group, nearest first, in `grid-cols-2 gap-1`; a single group takes the full width.

- Together: both locations fresh and at most 150 m apart (proposal). One distance: the nearest of them.
- Normal: `bg-muted`, no border. Marker, distance, names. Alone also "live" and at the right "Outside your zone"; split, the first says "nearest".
- In the zone: `border-2 border-ring bg-accent`, `Flag`, "In your zone". Always first.
- Old (`stale`): dashed, muted, "Ann, 12 min ago". After fresh ones. Never says in or outside the zone.
- No location: dashed, "Ben, no location". Last.
- More than two groups go on in the next row.
