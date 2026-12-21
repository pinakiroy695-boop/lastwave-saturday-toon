# Saturday Toon

A hand-inked 90s Saturday-morning cartoon theme for LastWave.
Black ink on paper, thick wobbly frames, hard offset shadows, film sprockets,
a unique hand-drawn doodle wallpaper and a Toon-O-Vision set that plays your music.

- **Version:** 2.6.5
- **ID:** `saturday-toon`
- **Type:** theme (apiVersion 1, minAppVersion 3.0.0)
- **Paper stocks (variants):**
  - `ink-paper` — Ink on Paper (cream stock, black ink, default)
  - `night-reel` — Night Reel (black stock, cream ink)
  - `newsprint` — Newsprint (grey recycled stock, black ink)
- **Fonts:** Bowlby One SC (display), Bangers (comic shouts), Kalam (hand-lettered UI) and Space Mono (TV on-screen text) from Google Fonts, with local fallbacks.
- **Assets:** all icons and doodles are inline hand-drawn SVG in `theme.js` and `theme.css`. The wallpaper is drawn at runtime. No image files are used by the theme; the `previews/` folder holds Store screenshots.

## Colour rule

Covers, album cards, playlist cards, queue thumbnails and the player-bar cover puck keep
their original colours so every card is easy to identify. Only the theme's own TV
broadcast (the Toon-O-Vision screen and the pocket-TV mini screen) is black and white.
An optional **Ink-only artwork** switch turns covers monochrome if you want that.

## What the theme adds

### Doodle wallpaper
At startup the theme draws a seamless 512 px hand-inked cartoon wallpaper on a 2D canvas
for the active paper stock and sets it as the `--toon-wall` CSS variable. Each stock has
its own ink colour, density and doodle set: stars, sparks, lightning bolts, CRT TVs,
film reels, music notes, speech bubbles, comic bursts, eyes, swirls, zigzags and clouds,
plus paper flecks. The tile sits behind the app shell, Now Playing and the mini player.
No common paper-noise image is used. The wallpaper redraws on a paper-stock change and
can be switched off with **Doodle wallpaper**; Performance Mode shows plain paper.

### Horizontal navigation bar
The app sidebar rail becomes a comic section strip across the top of the window, in the
same style as Liner Notes. Every tab shows its icon and label. The current tab is an
inverted ink tab. Store, Jam and Settings sit at the right end. The strip hides while
fullscreen Now Playing is open. On narrow windows the strip scrolls sideways.

### Home stage
The theme mounts a stage at the top of the Home page, above the native shelves. It holds
the comic masthead, the broadcast ticker and the Toon-O-Vision TV card. The queue and
equalizer panels sit on the Toon Stage page only.

- **Broadcast ticker:** an ink ribbon with a looping marquee (pauses on hover, static
  under reduced motion).
- **Toon-O-Vision TV set:** a hand-drawn TV with antenna, speaker grille, knobs and a
  comic starburst badge.
  - The screen shows the current cover in black and white with scanlines and a vignette.
  - On an empty player the screen shows a hand-drawn test card ("PLEASE STAND BY").
  - On a track change the screen flickers and plays a short film-leader countdown (3-2-1).
  - Click the screen to play or pause. The antenna bobs, the knobs turn and ON AIR blinks.
- **Now Showing panel:** title, artist, album, codec chips, episode number, film-strip
  scrubber, transport buttons (play/pause, previous, next, like, shuffle) and a link to
  the Toon Stage.
- **Card stage switch:** TV SET, FLIP CEL (360 degree sleeve) and 45 RPM (turntable).

### Film-strip player bar (`registerPlayerBar`)
Replaces the app player bar with a paper console that reimplements what the bar must do:

- Cover puck with the cover in colour and a rotating film-reel ring while playing.
- Shuffle, previous, play/pause, next, repeat (off / all / one) and like, centred in the
  window.
- A small "WOW!" comic burst pops from the like button when you like a track.
- Film-strip scrubber with pointer drag, click-to-seek and keyboard control (Left/Right
  ±5 s, Home, End).
- Mute button, volume slider, mini ink equalizer (16 bars, 60 fps) and buttons for
  the Queue panel, Equalizer panel and Mini player.
- Cartoon loading animation while a track loads: a film strip with paper sprocket holes
  runs along the top edge of the bar, the play button turns into a spinning ink reel, a
  striped ink bar sweeps back and forth across the scrubber and the title blinks
  "TUNING IN". It starts at once when you press play, next or previous, pick a queue row or
  sleeve track, click a track in the app's own lists, or press Space. The bar stays in the
  loading state until the app reports playback or buffering, so there is no gap between
  the command and the loader.

### Toon Stage page (`/app/saturday-toon`)
A custom app page, also added to the sidebar as **Toon Stage**:

- Broadcast ticker, big-screen TV with test card, flicker and film-leader countdown.
- Now Showing panel, film-strip scrubber, transport, like, shuffle and repeat.
- Stage EQ with 48 bands, BARS/WAVE styles and meters.
- Picture Settings: switches for Line boil, Film grain, Doodle wallpaper and Ink-only artwork.
- The full queue in a wide grid with coloured thumbnails.
- All cards share one 18 px gap and line up at the bottom.

### Pocket-TV mini player
When the app's mini player window opens, the theme draws its own card there:
TV-framed cover, title, artist, film-strip scrubber, like, previous, play/pause, next,
a lyric line (read from the native mini lyrics area when the app provides one) and
minimize / expand / close buttons. The doodle wallpaper sits behind the card.

If the custom card cannot mount, the native mini player is restyled with CSS instead.
Window buttons click the app's native mini player glyphs first. When no native glyph
exists, the theme falls back to guarded `plugin:window:minimize` / `plugin:window:close`
Tauri calls. Those calls are not part of the documented theme API.

### Settings card
A Saturday Toon card at the top of Settings holds the picture switches and links to the
Toon Stage and Home.

### Hand-inked cursors
On desktop pointers the theme replaces the system cursor everywhere in the app with
three drawn ink cursors: a paper arrow with ink outline and hard shadow, a white pointing
glove for links and buttons, and an ink I-beam with a paper halo for text fields. Night
Reel uses cream ink with a dark paper fill. Touch screens keep their native behaviour.
The **Ink cursors** switch in the Settings card and on Toon Stage turns the custom
cursors on or off.

### Hand-drawn icon pack (`registerIconPack`)
34 replaced app icons (transport, volume, navigation, panels, library and more) drawn as
wobbly ink strokes with `currentColor` on a 24×24 viewBox.

### Animations
- Broadcast ticker marquee (pauses on hover).
- Film grain sheet that drifts smoothly.
- Scrubber fill and head move every screen frame (60 fps) between app progress updates.
- Hand-drawn entrance stagger on the Home stage.
- Channel-change flicker and 3-2-1 film-leader countdown on the TV when the track changes.
- Rotating reel ring on the bar puck while playing; floating antenna and idle TV icon.
- ON AIR lamp blink, knob turn, wavy hover states, cartoon press feedback, like pop and
  the "WOW!" like burst.
- Ink equalizer bars with wobble and falling peak caps; ink oscilloscope wave. The
  visualizer draws on every screen frame (60 fps on a 60 Hz screen) and eases toward the
  audio frames, so it stays smooth when audio frames arrive slower.

All motion uses transform and opacity where possible, stays under 300 ms for UI
transitions, and is disabled by Performance Mode and `prefers-reduced-motion: reduce`.
CSS animations use smooth easing, not stepped timing, so they run at the screen refresh
rate (60 fps on a 60 Hz screen).

### Restyled app surfaces (CSS)
Title bar, search field, sidebar, shelves, artwork frames with hand-cut paper mounts
(colour preserved), track rows, Now Playing (kept native so synced lyrics still work;
it gets a comic splash page header, a like button and an ON AIR lamp that blinks while
music plays, and keeps the blurred cover backdrop), synced lyric lines (the active line
shows brighter ink with no highlight box), Stats, Settings, Plugin Store, menus, dialogs,
command palette, tooltips, toasts, scrollbars and the queue / equalizer / output right
panels.

## Controls and options

| Option | Where | What it does |
| --- | --- | --- |
| Line boil | Settings card, Toon Stage | Wobbles the antenna, idle icon and film-leader countdown |
| Film grain | Settings card, Toon Stage | Turns the moving paper grain on or off |
| Doodle wallpaper | Settings card, Toon Stage | Turns the hand-drawn ink wallpaper behind the app on or off |
| Ink cursors | Settings card, Toon Stage | Turns the hand-inked arrow, pointing glove and text cursor on or off |
| Ink-only artwork | Settings card, Toon Stage | Shows covers in black and white instead of their original colour (off by default) |
| EQ style | Stage EQ | Ink bars or ink wave |
| Paper stock | Store theme variant chips | Ink on Paper, Night Reel or Newsprint (each with its own wallpaper) |

Options are saved with `LastWave.storage` under the `prefs` key (prefs version 2).
Prefs saved by 1.0.0 are migrated: covers return to colour and the wallpaper turns on.

## Install

Copy this folder to the LastWave plugins folder:

```
%APPDATA%/Clash-Projects/LastWave/plugins/saturday-toon/
```

Then open LastWave, go to the Store, find **Saturday Toon** and activate it.
An official entry is also present in the registry at `themes/saturday-toon`.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Plugin manifest (id, version, variants, entry, script) |
| `theme.css` | Tokens, three paper stocks, app restyling, components, keyframes, motion guards |
| `theme.js` | Doodle wallpaper, icon pack, player bar, Home card, Toon Stage, mini player, settings card, EQ engine |
| `README.md` | This file |

## What was not tested

- `node --check`, JSON validation, CSS brace balance and the wallpaper drawing were
  checked outside the app (the wallpaper was rendered in headless Chrome).
- The updated theme was not re-run inside a live LastWave window by the author of this
  folder, so all visuals and interactions in the app still need a check after a reload or
  restart of LastWave.
- The `equalizer-panel` and `canvas-panel` hooks are used by other shipped themes but are
  not in the documented hook list. If they are missing in your build, the app's EQ and
  output panels keep the base token colours.
- The custom mini player relies on the `[data-lw="mini-player"]` presence check and the
  hidden native lyric area, the same approach used by shipped themes. A native CSS
  fallback is included.
