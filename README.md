# Saturday Toon

A hand-inked cartoon theme for LastWave, built around 90s Saturday-morning TV. Ink on paper, wobbly frames, film sprockets, a doodle wallpaper, and a Toon-O-Vision set that shows your current track.

![Home page](previews/home.png)

## Screenshots

| | |
| --- | --- |
| ![Now Playing](previews/now-playing.png) | ![Statistics](previews/stats.png) |
| Now Playing keeps the blurred cover backdrop and shows an ON AIR lamp. | The Statistics page on the same paper stock. |
| ![Toon Stage](previews/toon-stage.png) | |
| The Toon Stage page holds the turntable, EQ and picture settings. | |

## What you get

The theme restyles the whole app and adds a few new pieces of UI. Covers keep their original colours everywhere, so albums and playlists stay easy to recognise. Only the TV screen and the pocket-TV mini screen are black and white. If you want monochrome covers too, turn on Ink-only artwork.

- **Doodle wallpaper.** Drawn on a canvas at startup for the active paper stock: stars, bolts, CRT TVs, film reels, notes, speech bubbles, eyes and clouds. You can switch it off.
- **Top navigation strip.** The sidebar becomes a comic section strip across the top of the window. The current tab is an ink-filled tab, and the strip hides while fullscreen Now Playing is open.
- **Home stage.** A masthead, a looping broadcast ticker and the Toon-O-Vision TV card sit above the native Home shelves. The TV shows the cover in black and white, plays a test card when nothing is playing, and runs a 3-2-1 film countdown on track changes. The card switches between TV set, flip cel and a 45 RPM turntable.
- **Player bar.** A film-strip console with a cover puck, transport controls, repeat and like buttons, drag and keyboard seeking, volume, a 16-bar ink equalizer and buttons for the queue, equalizer and mini player. It shows a cartoon loading animation while a track loads.
- **Toon Stage page.** A custom page at `/app/saturday-toon` with the big TV, a Now Showing panel, a 48-band ink EQ, picture settings and the full queue.
- **Pocket-TV mini player.** A TV-framed card with the cover, title, artist, scrubber, transport and mini lyrics. If the custom card cannot mount, the native mini player is restyled with CSS instead.
- **Now Playing.** Keeps the native lyrics, with a comic header, a like button and an ON AIR lamp that blinks while music plays. The active lyric line gets brighter ink, with no highlight box.
- **Cursor and icons.** Three hand-drawn cursors (arrow, pointing glove, text I-beam) and a 34-icon pack drawn in wobbly ink strokes.
- **Paper stocks.** Ink on Paper (cream, default), Night Reel (dark) and Newsprint (grey recycled stock). Each stock has its own wallpaper colours.

## Paper stocks

| Variant ID | Name | Look |
| --- | --- | --- |
| `ink-paper` | Ink on Paper | Cream paper, black ink, default |
| `night-reel` | Night Reel | Black paper, cream ink |
| `newsprint` | Newsprint | Grey stock, black ink |

Pick a stock from the theme variant chips in the Store.

## Options

| Option | Where | What it does |
| --- | --- | --- |
| Line boil | Settings card, Toon Stage | Adds a slight wobble to the antenna, idle icon and film countdown |
| Film grain | Settings card, Toon Stage | Turns the moving paper grain on or off |
| Doodle wallpaper | Settings card, Toon Stage | Shows or hides the inked wallpaper behind the app |
| Ink cursors | Settings card, Toon Stage | Turns the custom cursors on or off |
| Ink-only artwork | Settings card, Toon Stage | Shows covers in black and white (off by default) |
| EQ style | Stage EQ | Ink bars or ink wave |

Settings are saved through `LastWave.storage` under the `prefs` key. All animations stop under `prefers-reduced-motion: reduce` and in Performance Mode.

## Install

From the Store, search for **Saturday Toon** and press Install.

To install by hand, copy this folder into the LastWave plugins folder:

```
%APPDATA%/Clash-Projects/LastWave/plugins/saturday-toon/
```

Then open LastWave, go to **Store**, find Saturday Toon and activate it. Restart LastWave if the theme was already installed before you copied the new files.

This plugin needs LastWave 3.0.0 or newer. The plugin id is `saturday-toon` and the API version is 1.

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Plugin manifest: id, version, paper stocks, previews, entry files |
| `theme.css` | Tokens, the three paper stocks, app restyling, components and keyframes |
| `theme.js` | Wallpaper drawing, icon pack, player bar, Home stage, Toon Stage, mini player, settings card, EQ engine |
| `previews/` | Screenshots used by the Store |
| `LICENSE` | MIT licence |

## Fonts and assets

Display and UI text use Bowlby One SC, Bangers, Kalam and Space Mono from Google Fonts, with local fallbacks. The icon pack and doodle wallpaper are inline SVG drawn by the theme at runtime. No image files are used by the theme itself.

## Version

Current version: 2.6.4.

## Credits

Built by [pinakiroy695-boop](https://github.com/pinakiroy695-boop).

## Licence

MIT. See [LICENSE](LICENSE).
