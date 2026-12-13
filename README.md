# Glyph Studio

Glyph Studio is a browser editor for Minecraft Java HUDs targeting [Glyph](https://github.com/kkaemok/Glyph). Open the editor to position text, images, and progress bars, simulate server values, inspect the generated YAML, and export a Glyph plugin configuration bundle. Projects and assets are processed locally.

## Development

Use Node.js 22.12 or later.

```sh
npm ci
npm run dev
```

Vite prints the local editor URL. Run `npm run build` to produce `dist/` and `npm run preview` to serve the production build.

## Cloudflare Pages

Connect the `kkaemok/glyphstudio` repository in Cloudflare Pages. Use the repository root, `npm run build` as the build command, and `dist` as the output directory. Set `NODE_VERSION` to `22` if the build image requires a version override. No application environment variables are required.

Use a preview deployment of `feat/glyph-studio` while reviewing the app. Select `main` for production after the editor branch has been merged with approval.

## Project and export formats

- **Open** accepts Studio version 2 JSON, the attached v0.8 version 1 project format, and compatible Glyph configuration ZIPs. Glyph ZIP import currently reconstructs absolute image and text layers. The editor displays warnings for skipped elements or unsupported settings.
- **Save** downloads an editable `.glyph.json`. IndexedDB also retains the current project in the current browser origin. Save a project file to move it between devices or deployments.
- **Export ZIP** creates `huds/`, `layouts/`, and the applicable `images/`, `texts/`, and `assets/` directories. Unpack these into `plugins/Glyph/`, add the exported HUD IDs to the existing `default-hud` list, and use the same `disable-legacy-offset` value as in Studio. Reload Glyph and regenerate the server resource pack. TunaCan bars require the relevant PlaceholderAPI integration.

## Verification

```sh
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to test with an installed Chromium. Set `GLYPH_SAMPLE_ZIP` to an absolute path to capture the Playwright-exported fixture. To exercise the sample with the pinned Glyph distribution, build Glyph with Java 25 and run:

```sh
# In the Glyph checkout
bash ./gradlew build :glyph-paper-api:writeCompatibilityClasspath

# In Glyph Studio
bash tools/check-glyph-export.sh /path/to/Glyph /path/to/studio-sample.zip
```

The fixture runner invokes Glyph's YAML, image, font, layout, and HUD loaders using a small bootstrap with stub health and PAPI providers. See [Architecture and rendering scope](ARCHITECTURE.md) for the v0.8 inventory, source references, and preview limitations.
