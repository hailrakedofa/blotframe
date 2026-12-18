# Blotframe

**Redact screenshots offline.** Cover names, email addresses or barcodes with solid pixels, then inspect the exact PNG before sharing it. One HTML file, no server or sign-in.

**Try it:** the fictional Sunset Relay ticket opens with three masks. Hold **B** to reveal the guest details, let go and choose **Review PNG**. The file checker should report **106,032 covered pixels** in a 1440 × 900 image.

![Blotframe editing a concert ticket with the guest name, email and ticket code covered.](docs/workspace.jpg)

## Quick start

1. Open [Blotframe.html](./Blotframe.html) on GitHub. Click **Download raw file** (the down arrow above the code). The code view itself is not the editor.
2. Open the downloaded HTML in a current desktop browser. You can disconnect first. Try the ticket or select **Open image**. You can also paste or drop one image.
3. Drag a **Mask** beyond the edges of each sensitive area. **Move** selects and resizes masks. **Crop** removes everything outside the frame from the output.
4. Choose **Review PNG**. Use **Jump to mask → Show at 100%** to see a mask and its surroundings in the decoded output. Scan the rest of the image for missed details. Select **Save PNG** and share only the new `blotframe.png`, not your original or a screenshot of this editor.

In the sample, jump to **Ticket code** to inspect the bottom-right mask without scrolling there from the top. With a crop, the list includes only masks that intersect the output and uses their position in the saved image.

For a bug report, for example, crop to the error panel, cover the account name and the request ID, and leave the error message readable. No automatic detection: **you decide what needs hiding**.

## What the file check does

- **Renders a new bitmap.** Transparent input is flattened onto white. The visible crop and opaque masks are painted into a new canvas at source resolution, independently of zoom or selection handles.
- **Removes image metadata.** The exporter checks PNG lengths and checksums and keeps just `IHDR`, `IDAT` and `IEND`. It does not copy the original filename, EXIF, text, thumbnails or editing history.
- **Reopens the download bytes.** Before offering Save, it checks dimensions, opacity of every output pixel and the color of each covered pixel. Later masks win; overlap counts only once. The preview and download use the same blob.

This checks only the rectangles you drew. It cannot detect an uncovered code, a reflection, identifying context or information encoded in visible pixels. **Hold to reveal** intentionally displays private details. Avoid using it while sharing your screen.

## Editing

| Action | Control |
| --- | --- |
| Draw, move, crop | **M**, **V**, **C**. Drag to draw or pull a corner to resize. |
| Precise placement | **A** adds a mask. Type source-pixel **X**, **Y**, **W**, **H** or use the arrow keys outside an input. **Alt** resizes; **Shift** steps by 10 px. |
| Undo / redo | **Ctrl** or **⌘** + **Z**; add **Shift** to redo. Up to 80 edits. |
| Zoom / pan | **+**, **−**, **0** to fit, **1** for actual pixels. Scroll or drag the empty space in Move mode. |
| Compare / remove | Hold **B** or the eye button. **Delete** removes the selected mask. |
| Return to drawing | **Done** or **Esc**. **Reset crop** restores the full image and any masks outside the crop. |

**Input:** one still PNG, JPEG or WebP, up to 24 MiB, 12 megapixels and 8,192 px per side. Up to 100 masks. Large images need enough browser memory. Output is an opaque PNG; it can be larger than a JPEG. Color-managed images may look different after conversion.

**Privacy boundary:** no upload, analytics, remote scripts, local storage or service worker. The original remains in the editor while you work. Clearing or replacing the image resets this page's undo history, not your files, system clipboard, browser history or backups. Use a trusted browser and device.

## Build and verify

No development tools are needed to use the app. To modify it, use Node.js 22.2+ and edit `src/`. The build inlines the styles and scripts and computes a Content Security Policy hash.

```sh
npm run build
npm run check
npm test
```

The unit suite includes 1,000 deterministic mask/crop comparisons and corruption checks. To exercise the actual HTML, including downloads and independent PNG decoding:

```sh
npm ci --ignore-scripts
npx playwright install chromium
npm run test:browser
```

The browser suite opens the local file offline, checks all pixels against a generated fixture, tests rotation, clipboard and drop events, simulates touch, checks layouts from 320 to 1920 px, and runs axe scans. Set `CHROMIUM_PATH` for an existing Chromium binary or `BLOTFRAME_HTML` to test a separately downloaded copy. `npm run docs:images` reruns the browser checks and recreates the original artwork and screenshot.

Validated in headless Chromium. Other engines, physical phones, assistive technologies and OS-level clipboard behavior have not been independently verified.

**Share if useful:** “Blotframe lets you black out private details in a screenshot without uploading it. It checks the saved PNG pixels, too.” [Project link](https://github.com/hailrakedofa/blotframe)
