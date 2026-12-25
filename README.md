# My Before After — independent starter

Photo-only before/after comparison studio.

## Hard constraints
- No Floot: no hosting, development, previews, checkpoints, or build dependency.
- No video features.
- Photos stay on-device; no cloud photo processing or cloud AI.
- Target stack: React + Vite + TypeScript PWA, IndexedDB for local projects/model cache, MediaPipe Tasks Vision for local segmentation, GitHub source control, Netlify hosting, Capacitor Android APK.
- No backend required for the core editor.

## Included now
- Before/After photo import.
- Side-by-side and top/bottom layouts.
- Aspect ratio and background controls.
- Optional labels.
- High-resolution local PNG export.
- No photo upload endpoint.

## Run
`npm install` then `npm run dev`

## Build
`npm run build`

## Roadmap
1. Restore full editor: per-photo zoom/pan/rotation, crop modes, frames, spacing, presets, reveal slider, 4-photo grid, undo/redo, named projects and IndexedDB persistence.
2. Add self-hosted local AI segmentation; verify telemetry is disabled and inference makes no external requests.
3. Add PWA offline app-shell caching and test cold-start airplane mode.
4. Add Capacitor Android packaging and validate APK on device.
5. Connect GitHub and deploy to Netlify only after source review and approval.


## Editor update
The starter now also includes four-photo 2×2 progress layout, per-photo zoom/position/rotation and fill/fit controls, quick style presets, undo/redo, and named projects stored in IndexedDB. Validate the build and browser behaviour after `npm install` before deployment.


## Reveal comparison
A draggable reveal slider overlays the After image over Before, with adjustable reveal percentage. PNG export supports the reveal composition. The reveal position is included in locally saved projects and undo/redo snapshots.


## Local image import safeguards
- Accepts JPEG, PNG, WebP and AVIF images.
- Rejects files larger than 40 MB.
- Decodes and resizes images in the browser to a maximum 2400 px longest edge.
- Stores an optimized WebP data URL in the local project database.
- No image is sent to a server by the application code.
- Uses system fonts; the UI does not fetch Google Fonts.

The import resize is a local browser operation. Browser support for AVIF decoding depends on the device/browser.

## Build validation
The source was syntax-checked with the TypeScript compiler, but a full build could not be completed because package installation timed out in this environment. Install dependencies with `npm install`, then run `npm run build` locally before deployment.


## Saved project management (v5)
- Open an existing saved project from the project selector.
- Duplicate the current editor state into a new uniquely named project copy.
- Delete a saved project after an explicit confirmation.
- The delete action removes only the saved database record; photos currently loaded in the editor remain available.
- Saving under an existing name updates that project. Use Duplicate when a separate copy is required.


## Local AI background removal (experimental v6)
The editor includes an on-device MediaPipe ImageSegmenter integration. It expects the following local assets:
- `public/mediapipe/wasm/` — MediaPipe Tasks Vision WASM runtime files copied from the installed `@mediapipe/tasks-vision` package.
- `public/models/selfie_segmenter.tflite` — compatible Selfie Segmenter TFLite model.

The editor does not download either asset at runtime. Add these files locally before using background removal. The model asset is intentionally not embedded in this source ZIP. Segmentation quality is optimized for prominent people/foreground subjects and may not work well for every object or complex scene. This feature is experimental and requires browser/device testing.


## MediaPipe local asset setup (v7)
1. Run `npm install`. The postinstall script copies the MediaPipe WASM runtime from the installed package into `public/mediapipe/wasm/`.
2. Run `npm run setup:model` while online. This downloads the official community-hosted Selfie Segmenter model into `public/models/selfie_segmenter.tflite`.
3. Run `npm run build` and test in the browser.
4. For a fully offline deployment, keep both `public/mediapipe/wasm/` and `public/models/selfie_segmenter.tflite` in the deployed app bundle.

The model download is a one-time developer setup action, not an app runtime request. User photos are still processed locally. The app now verifies that the loaded model exposes both `background` and `person` labels; it fails safely instead of guessing mask class indices.

The model binary is not included in this ZIP because this environment could not resolve external download hosts. `npm install` and `npm run setup:model` must be run on a machine with network access. The downloaded model and WASM files should be committed or otherwise included in the static deployment bundle if offline operation is required.


## Android packaging preparation (v9)
Capacitor configuration and dependencies are included.
On a machine with Node.js, npm, Android Studio and Android SDK installed:
1. `npm install`
2. `npm run build`
3. `npx cap add android` (only once)
4. `npx cap sync android`
5. `npx cap open android`
6. In Android Studio, build a debug APK for device testing.

Do not run `cap add android` again if the `android/` folder already exists. The Android project is not included in this ZIP; it is generated locally by Capacitor. A signed release APK requires a release keystore and separate signing configuration.


## Touch-first photo adjustment (v10)
The photo adjustment cards now include direct manipulation:
- One finger drag repositions the photo.
- Two-finger pinch changes zoom.
- Two-finger twist rotates the photo.
- Fill frame, Fit photo and Reset remain quick actions.
- Numeric sliders are moved into a collapsed Advanced manual controls section.
- Gestures use Pointer Events and `touch-action: none` on the adjustment surface.


## Before / After caption tags (v12)
- Replaces plain floating captions with full-width, high-contrast bottom tags.
- Before uses a blue tag; After uses a red tag.
- Four-photo grid uses distinct colours for the additional stages.
- Reveal mode uses matching blue and red corner labels.


## Before / After tag colour update (v13)
- BEFORE tag: red.
- AFTER tag: green.
- Applies to side-by-side photo captions and reveal-mode labels.


## v14 label appearance refinement
Before/After labels are now text-only overlays: no filled background, border, or pill. BEFORE text is red and AFTER text is green, with a subtle dark shadow for contrast over photographs.


## v15 reference-style Before / After tags
- Restores solid, full-width caption strips attached to the bottom edge of each photo cell.
- BEFORE strip is red; AFTER strip is green, following the user's explicit colour instruction.
- Caption strips overlay the photo area; they do not create a separate row beneath the photos.
- Reveal labels use the same red/green treatment.


## v16 MediaPipe model installation and confidence-mask correction
- Model source: Google's official MediaPipe model storage.
- Run `npm run setup:model` to install it. The setup script verifies exact byte size and SHA-256 before saving.
- The app preflights model response, size and SHA-256 before creating the segmenter. Missing/corrupt files now show a clear repair command instead of a FlatBuffer trace.
- The Selfie Segmenter returns a person confidence mask. The app requests `outputConfidenceMasks: true`, reads `confidenceMasks[0].getAsFloat32Array()`, and uses the confidence values as alpha. It no longer assumes category labels `background` and `person`.


## v17 mobile layout and functional controls
- Fixed the empty 4-grid canvas: empty photo slots now span the complete canvas instead of occupying only the first grid cell.
- Side-by-side and stacked layouts now use a resizable partition, from 25:75 to 75:25.
- Drag the divider directly on the canvas, or use Frame → Partition.
- The partition value is saved with projects and included in undo/redo.
- PNG export respects the selected partition proportion.
- Reveal mode hides the separate-photo divider and exposes its own reveal percentage control in Arrow.
- Settings now exposes the project name, Undo, Redo, Duplicate, Delete saved project, and Photo adjustments.
- Border swatches visibly indicate the active background and are undoable.
- Reset restores the default split layout and composition.


## Optional During stage (v18)
- Frame panel includes an optional Add During toggle.
- In Split or Stack mode, the canvas shows BEFORE / DURING / AFTER in order.
- DURING uses the `stage3` photo slot and amber caption strip; BEFORE remains red and AFTER green.
- The During stage is disabled by default. Existing two-photo projects remain two-photo comparisons.
- During-enabled state is saved, restored, included in undo/redo snapshots and exported to PNG.


## Optional paired photo rows (v19)
- Frame panel has an optional Add photo row toggle, switching between one and two Before/After pairs.
- Two-row mode uses a two-column grid: BEFORE column on the left and AFTER column on the right.
- BEFORE / AFTER colour headers appear at both the top and bottom edges, matching the requested reference.
- The second pair uses the existing additional photo slots, so no backend or cloud storage is introduced.
- Row mode is mutually exclusive with the optional During stage and the four-grid layout.
- Row count and all four photo slots are included in local project saving and PNG export.


## v20 paired-row separator
- Adds a full-width horizontal divider between the first and second Before/After photo rows.
- Divider is white with a subtle edge/shadow for visibility across light and dark photos.
- Divider is part of the canvas and therefore included in PNG export.


## v21 paired-row preview refinement
- Adds a vertical white divider between Before and After columns as well as the horizontal divider between photo rows.
- Paired-row mode now displays each selected photo immediately; unfilled slots remain individually selectable instead of hiding all images until all four slots are filled.
- Export draws both dividers across the complete two-row composition.


## v22 paired row container fix
- Replaces the four direct canvas children with two explicit row containers.
- Each row has exactly two columns: Before on the left and After on the right.
- Rows split the canvas height equally and remain stable across viewport widths.
- Adds clear central vertical and horizontal separators.


## v23: functional Frame spacing and photo text
- Gap presets now create visible spacing in the paired two-row layout as well as the other layouts.
- Text tab adds an optional “Write text on photo” tool. User can enter text, choose the target photo, choose text colour and size, and toggle it on/off.
- Text overlay is rendered in the live canvas and PNG export, and saved with local projects.


## v24 — draggable text and full-height mobile editor
- Photo text can be dragged directly on the selected image using touch or mouse.
- Text position is stored as percentage coordinates, so it scales with the photo pane.
- Text position is included in undo/redo, local project save/open/duplicate, and PNG export.
- Text panel includes a position readout and Center text action.
- Mobile editor now uses the available viewport height: the photo canvas expands to consume unused vertical space, while the tool dock and export action remain accessible.
- The tool panel can scroll when its controls exceed the available height.


## v25 — Add During from the Photo tray
- Photo tab now shows an optional Add During tile beside Before and After.
- Tapping Add During enables the third stage and adds its photo selector to the same tray.
- During is labelled DURING (amber treatment in the thumbnail tray); the main canvas continues to show it between Before and After.
- The option is hidden in four-grid and paired-row layouts where the stage arrangement is different.


## v26 — Ratio selection with optional During
- Removes the mobile CSS rule that forcibly set the canvas aspect-ratio to auto, which prevented the Ratio tab from changing canvas proportions.
- The canvas now keeps the selected inline aspect-ratio for 1:1, 4:5, 3:4, 9:16, 16:9 and 19:11 while Before/During/After is active.
- Canvas is no longer stretched to fill the remaining flex space; the editor itself scrolls vertically when a taller ratio needs more space.
- The toolbar, tabs and export action remain reachable by scrolling the editor.


## v27 — Visual template gallery
- Replaces the four text-only preset buttons with a horizontally scrollable gallery of visual template thumbnails.
- Includes Minimal (side-by-side), Editorial (stacked), Social (square comparison), Progress (four-photo grid), Landscape, Portrait, Three stages (Before/During/After), and Four stages (two comparison rows).
- Selecting a card applies its corresponding layout, aspect ratio, spacing, background and label defaults.
- Gallery thumbnails are CSS previews and do not require remote image assets.


## v28 — compact mobile screen layout
- Removes shell/editor bottom padding and fixed-height overflow that caused unused blank space beneath Export PNG.
- Compresses the header, template cards/gallery, tool dock and export action to reclaim vertical space.
- Gives the comparison canvas the remaining available viewport height.
- Keeps tool panels internally scrollable when their controls need more room.
- Uses viewport-height layout on mobile; desktop layout is unchanged.


## v29 — comparison direction and editorial labels
- Editorial/top-bottom layout: BEFORE caption is placed at the top of the upper panel; AFTER caption remains at the bottom of the lower panel.
- Adds a direction arrow to split and stack comparison layouts.
- Arrow is positioned over the shared divider at the exact partition point, centred across both panels, rather than inside either photo.
- Arrow is visual-only and does not block photo selection or divider dragging.


## v30 — label placement and grid direction arrows
- Tightens Editorial label placement using first/second figure selectors: BEFORE at the top of the upper photo; AFTER at the bottom of the lower photo.
- Adds two right-facing arrows to the Progress 2×2 grid, each centred on the vertical divider within its own photo row.
- Keeps the side-by-side and stacked arrows centred on their adjustable shared divider.
- Grid arrows are decorative and do not intercept touch input.


## v31 — restore visible Before / During / After tags
- Editorial preset now enables labels instead of disabling them.
- Adds explicit photo-panel slot classes so BEFORE is red, DURING amber, and AFTER green.
- Forces the label strip to remain visible at the correct edge in side-by-side and top/bottom layouts whenever Show labels is enabled.
- Empty photo placeholders also display their stage tags, instead of hiding them.
- The existing Hide labels control remains available.


## v32 — Progress preset stage naming
- Progress preset only: BEFORE, STAGE-1, STAGE-2, AFTER.
- Other presets retain their existing BEFORE / DURING / AFTER / STAGE 4 labels.
- Selecting another preset resets the Progress-specific naming.
