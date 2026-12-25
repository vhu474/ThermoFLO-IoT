# Site background

Soft coloured blobs on black, with flowing edges, drawn once with WebGL2 and redrawn when the
window changes size. Nothing animates.

| File                | What it does                                                                  |
| ------------------- | ----------------------------------------------------------------------------- |
| `background.json`   | The picture: colours, positions and sizes. Edit this to change the background |
| `blobBackground.ts` | Draws it. Loaded once from `src/main.tsx`                                     |
| `backgroundSeed.ts` | Rearranges it for the open device (see below)                                 |
| `oklab.ts`          | Converts the hex colours to OKLab, where the background mixes them            |
| `body.css`          | A plain CSS gradient in the same colours, shown if the browser has no WebGL2  |

## How it's drawn

1. **Warp.** Each pixel's position is shifted by two layers of simplex noise (domain warping),
   so the blobs' edges curl instead of being round.
2. **Blobs.** Each blob adds a gaussian density around its centre. The blob colours are mixed
   in proportion to their density, in OKLab so the mixes stay clean, and laid over the base
   colour where the total density passes a threshold.
3. **Finish.** A faint vignette darkens the corners, and ±1/255 of per-pixel noise stops the
   dark fades from banding.

The picture is designed in a 16:9 frame and cropped to fill the screen, like CSS
`background-size: cover`.

## A background for each device

On the client and admin pages, the open device's name seeds the background. The colours stay
as `background.json` sets them, but each blob moves up to 0.15 of the frame from its place,
and the warp gets its own pattern. The same name always gives the same background (case and
surrounding spaces don't matter), and different names give different ones. With no device
open, for example on the sign-in page, the background is exactly as `background.json` sets it.

The CSS fallback in `body.css` doesn't change per device.

## Changing the background

Edit `background.json`; the dev server shows the change straight away.

| Setting       | Meaning                                                                         |
| ------------- | ------------------------------------------------------------------------------- |
| `base`        | The colour behind everything                                                    |
| `blobs`       | Up to 16 blobs: `x` and `y` from 0 to 1 across and down the frame, and a colour |
| `blobSize`    | A blob's radius, as a fraction of the frame's height                            |
| `softness`    | 0 for hard edges; higher values fade them                                       |
| `warp`        | How far the edges flow (0 for plain round blobs)                                |
| `warpScale`   | How fine the ripples are                                                        |
| `seed`        | Picks the warp's pattern when no device is open; a device name replaces it      |
| `vignette`    | How much the corners darken, from 0 to 1                                        |
| `frameAspect` | The design frame's width / height                                               |

A black blob darkens the area around it, which helps shape the colours. If you change the
colours, update the fallback gradient in `body.css` to match.

## Licence

`blobBackground.ts` and `oklab.ts` are under the MIT License (see their headers). The shader
also uses three MIT-licensed pieces, credited where they appear: 2D simplex noise (Ashima Arts,
Stefan Gustavson), Hash without Sine (David Hoskins) and the OKLab conversion (Björn Ottosson).
