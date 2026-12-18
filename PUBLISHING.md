# Publishing Foxdive

Nothing here has been run against a live store or registry. These are the steps I expect, for the owner to run.

## 0. Before any release

```sh
npm ci
npx playwright install chromium          # E2E + bench
FIREFOX=/path/to/firefox npm run ci:local   # lint, typecheck, unit tests, build, zips, addons-linter, E2E (Chromium + Firefox)
npm run bench                            # refresh artifacts/bench.json, then update the README table
```

- `extension/manifest.json` and `package.json` must have the same `version`; `build:ext` refuses otherwise.
- Replace the placeholder links in `README.md` (AMO and CWS listing URLs) once the listings exist.
- Check `git status` is clean and tag: `git tag v0.1.0`.

## 1. npm

```sh
npm whoami                       # log in first: npm login
npm pack --dry-run               # check the file list: dist/lib, dist/web, dist/extension, cli, fixtures, NOTICE.md, README.md, LICENSE, package.json
npm publish --access public      # prepublishOnly runs npm run build
```

The package name `foxdive` must be free on npm (check `npm view foxdive`). The tarball is about 7.2 MB compressed (29 MB unpacked), mostly the ONNX Runtime WASM in `dist/extension/ort/` that `npx foxdive try` needs for the in-browser model.

Note: the fox* dependencies declare `engines.node >= 24`; on Node 22, npm prints an EBADENGINE warning but installs.

## 2. Firefox — addons.mozilla.org (AMO)

1. `npm run build:ext` → `dist/foxdive-firefox.zip`.
2. `npm run source-archive` → `dist/foxdive-source.zip`. **AMO needs it**, because the add-on is bundled with esbuild (not minified, but bundled).
3. On https://addons.mozilla.org/developers/ → Submit a New Add-on → "On this site".
4. Upload `dist/foxdive-firefox.zip`. The add-on ID is `foxdive@itsryanarmani.com` (from the manifest); the first upload claims it.
5. When asked "Do you need to submit source code?": **Yes**, upload `dist/foxdive-source.zip`. Build notes for the reviewer:

   ```text
   Node 22+ and npm. In the unzipped source:
     npm ci
     npm run build:ext
   The result is dist/foxdive-firefox.zip (and dist/firefox/ unpacked).
   Bundler: esbuild 0.28 (scripts/build-ext.mjs), no minification.
   Third-party code bundled unmodified: Transformers.js and ONNX Runtime Web
   (browser-model.js and ort/, loaded only when the user picks the in-browser
   model or opens the voice window). addons-linter reports 3 warnings, all in
   that third-party code (Function constructor / dynamic import in ONNX Runtime
   and Transformers.js); 0 errors.
   ```

6. Listing: copy from `store/listing.md`; privacy policy from `store/privacy-policy.md`; screenshots from `store/screenshots/` (1280×800).
7. Category: Other. License: MIT. Support site: the GitHub issues URL.
8. Data collection: the manifest declares `data_collection_permissions` with `required: ["none"]` (true for the default path: the scripted, Ollama, llama-server and in-browser presets send nothing) and `optional: ["websiteContent"]`, which Foxdive requests with `browser.permissions.request({ data_collection: ["websiteContent"] })` when the user picks a cloud preset.

## 3. Chrome Web Store (CWS)

1. `npm run build:ext` → `dist/foxdive-chrome.zip`.
2. https://chrome.google.com/webstore/devconsole → New item → upload the zip.
3. Store listing: name, summary (113 chars) and description from `store/listing.md`; category Productivity; icon `extension/icons/icon-128.png`; screenshots `store/screenshots/*.png` (1280×800).
4. Privacy practices tab:
   - Single purpose: "An AI agent that reads and acts on the web page the user asks it to, by voice or text."
   - Permission justifications: copy the table in `store/listing.md` (`storage`, `scripting`, `offscreen`, host access).
   - Remote code: **No**. All code ships in the package; models are data files fetched from pinned Hugging Face commits and hash-checked.
   - Data usage: the developer collects nothing, but with a cloud preset the extension sends website content to the provider the user picked. The careful answer is to tick **Website content** (sent only to the user-chosen model provider, for the feature the user started) and certify the three disclosures (no sale, no unrelated use, no creditworthiness). Owner's call.
   - Privacy policy URL: publish `store/privacy-policy.md` (for example on GitHub) and paste the URL.
5. Submit for review. Expect questions about broad host access; the justification is in the listing.

## 4. After the stores approve

- Put the real AMO and CWS links in `README.md` (search for `placeholder`).
- `git push --tags` (the owner; this build did not push anything).
