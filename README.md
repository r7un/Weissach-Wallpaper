# Weissach

An animated wallpaper for Mac, in the spirit of Apple's Macintosh wallpaper: flat inks, visible pixels, always moving. Sports cars hold still while the world tears past them. Now and then a very small coupe drives across your desktop, towing something Ayrton Senna said about winning.

![Weissach running: a car at speed, a quote sliding past, then a change of scene and colour](docs/preview.gif)

Named after the place near Stuttgart where Porsche's engineers do their work. Ferry Porsche broke ground there on 16 October 1961, arriving on a bulldozer. This is a thank-you to everyone who has gone back to the test track since then to look for one more tenth.

**[Set it up on your Mac](docs/SETUP.md)**

## What it does

- **20 scenes** from 14 photographs, all redrawn by one recipe so they belong together.
- **9 colours**, each in light and dark, plus two that change by themselves.
- **Moving layers.** The car and the background are separate, so the streaks really do rush past. Each change of scene is a dithered wipe with a surge of speed.
- **Senna's words**, each with [the source behind it](docs/QUOTES.md). Popular lines he probably never said are left out.
- **Good manners.** It sits behind your icons, pauses when it is covered, and respects Low Power Mode and Reduce Motion. Nothing is sent anywhere.

![All nine colours in dark and light](docs/themes.jpg)

| Colour | | Colour | |
|---|---|---|---|
| Spektrum | Drifts through every colour | Minze | Mint |
| Zufall | A new colour each scene | Riviera | Blue |
| Schiefer | Slate | Violett | Violet |
| Rot | Red | Rubin | Ruby |
| Glut | Ember | Nacht | Night |
| Gelb | Yellow | | |

## Try it without installing

Download the repository and open `web/index.html` in a browser. Press H to hide the controls, N for the next scene, Q for a quote.

## Make it yours

| To change | Edit |
|---|---|
| Colours | `web/themes.js`. Five inks per theme; new themes appear in the menu by themselves |
| Quotes | `web/quotes.js` |
| Photos | `tools/scenes.json`, `tools/masks`, then run `tools/prepare_scenes.py` |

Run `./install.command` again afterwards.

## How the pictures are made

Each photograph is cropped, and the car is cut out. The car is flattened into cartoon areas with inked contours and given a white keyline. The background is dragged into motion streaks. Both are matched to a shared tonal curve and dithered with the method Bill Atkinson wrote for the first Macintosh. What is left is a map of ink numbers with no colour of its own, which is why any theme can print any scene.

## Licence

- **Code and documentation:** [GPL-3.0-or-later](LICENSE). Use it, change it, share it, and keep it free.
- **Pictures:** made from Unsplash photographs under the [Unsplash License](https://unsplash.com/license). [Photographers and links](docs/CREDITS.md).
- **Fonts:** D-DIN and IBM Plex Mono, [SIL Open Font License](docs/licenses).
- **Quotes:** Ayrton Senna's words, quoted with attribution. They are not covered by the licences above.

Weissach is an independent fan project. It is not affiliated with, sponsored by or endorsed by Porsche, the Nürburgring, the Senna family or Senna Brands, or any company whose name appears on a car. All trademarks belong to their owners.
