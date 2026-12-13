# Architecture and rendering scope

Glyph Studio targets Glyph commit [00c532fb297a900ed945e51037b5da09856f7fe6](https://github.com/kkaemok/Glyph/tree/00c532fb297a900ed945e51037b5da09856f7fe6). The shell uses the rail, selection treatment, typography, and palette of the [Sculk panel](https://github.com/kkaemok/Sculk/tree/3f9e2858befed6085eb29afe2c751f2361ed0068/apps/sculk/src/web/assets). The embedded Sculk-distributed JetBrains Mono fonts retain their OFL notice.

## Application boundaries

- `src/model` defines and validates the project schema, migrates v0.8, manages undo checkpoints and selection, and stores the project through IndexedDB.
- `src/engine` defines coordinate and layout rules, decodes raster assets, paints Canvas 2D, and generates and imports Glyph files. Simulation is separate from serialized bindings. React is absent from these modules.
- `src/ui` implements the workspace, inspectors, asset picker, pointer gestures, and accessibility labels. Desktop and touch layouts use the same state and canvas renderer.

## v0.8 inventory

The application carries forward image, text, and listener-bar layers, the Dongwon preset, native Health and TunaCan bindings, custom value and maximum expressions, PNG fill and empty textures, bar labels, left/right fill and stages, layer order, duplication, snapping, alignment and keyboard movement. It retains editable anchors and logical/physical preview dimensions, simulation, Minecraft mockup and pixel modes, undo/redo, project JSON, YAML inspection, ZIP export, and touch editing.

Version 2 adds multiple HUDs, reusable asset management, visibility and lock state, box and multi-selection, groups, flow layouts, precise nudging, configurable rulers/grids, zoom, pan, resolution comparison, sprite playback, conditions, and render-scale/opacity controls. Hidden layers stay in the editable project and are omitted from the export.

## Source-backed geometry

- `GuiLocation`, `HudImpl`, and the 26.3 text shader place anchors at a percentage of the GUI projection. Studio models that space using `ceil(framebuffer / effective scale)` per axis and preserves fractional anchors. Editor scaling, panning, and viewport size never mutate exported offsets.
- `PixelLocation` stores integer offsets. `HudLayout.Impl` adds the legacy Y offset of −54 pixels when enabled. Studio adds +54 to the exported HUD instance in that mode so the authored coordinates remain visual positions.
- `LayoutGroup`, `HudParser`, `FlowLayout`, and `LayoutComponentContainer` inform row advance, stack and column placement, width alignment, and offsets. Studio emits native layout keys and explicit column cell heights. Composite bars belong in absolute layouts.
- `ImageType`, `SplitType`, and `HudImageParser` inform trimming and listener frames. Single/listener PNGs retain transparent pixels for Glyph to trim. Export compensates the top trim because the image parser applies horizontal trim offsets but uses the configured Y for ascent. Sequences trim width only. Image height rounds first and drives the effective horizontal scale.
- `HudTextParser`, `TextRenderer`, and `TextManagerImpl` inform the ASCII bitmap masks, 8px base font, spacing, baseline shift, and integer text alignment. The configuration uses Glyph's default bitmap merge.
- `RenderScale` and `ShaderManagerImpl` define the scale pivot and static scale multipliers. For static scale the preview uses GUI dimensions divided by framebuffer dimensions, as in the shader.

## Boundaries of the preview

Canvas preview models Glyph geometry. Server placeholder registrations, rich text formatting, non-ASCII font metrics, shader depth and blending, and the actual Minecraft framebuffer need a live client for final visual verification. Studio evaluates conditions for supported numeric simulation values and leaves other conditions to Glyph. It exposes looping linear group movement and spritesheet sequences. Existing Glyph ZIP imports support a subset of absolute layouts and report omitted settings; original files should be retained for configurations outside that subset.

The demo parser check uses the actual Glyph managers with stubbed runtime providers. It does not launch Paper or a Minecraft client.
