# PlainSOP — Private Offline Step-by-Step SOP & Guide Recorder

> **100% Offline · Zero Accounts · Zero Cloud Uploads · Irreversible `<canvas>` PII Redaction**

PlainSOP is a lightweight Manifest V3 browser extension built in **Vanilla HTML, CSS, and JavaScript** (zero bundlers, zero external CDNs, zero minification) targeting **Microsoft Edge Add-ons**, **Firefox Add-ons (AMO)**, and **Opera Add-ons** (including Opera GX).

## Project Structure

- `manifest.edge.json` — Chromium MV3 manifest (Microsoft Edge, Opera / Opera GX, future Chrome Web Store)
- `manifest.firefox.json` — Gecko MV3 manifest (Firefox AMO, Zen, Floorp, Waterfox, LibreWolf)
- `src/` — Extension runtime source (UI in standard US English; educational code comments in PT-BR)
- `docs/` — Static US English website ready for GitHub Pages (`index.html`, `manual.html`, `templates.html`, `privacy.html`)
- `scripts/build.ps1` — Windows PowerShell packager producing `dist/plainsop-edge.zip` and `dist/plainsop-firefox.zip`

## Build Packages (Windows PowerShell)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build.ps1
```

Outputs:
- `dist/edge_staging/` & `dist/plainsop-edge.zip`
- `dist/firefox_staging/` & `dist/plainsop-firefox.zip`

## Local Testing Checklist

1. **Microsoft Edge:** Open `edge://extensions`, enable **Developer mode**, click **Load unpacked**, select `dist/edge_staging`.
2. **Opera / Opera GX:** Open `opera://extensions`, enable **Developer mode**, click **Load unpacked**, select `dist/edge_staging`.
3. **Mozilla Firefox:** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, select `dist/firefox_staging/manifest.json`.
4. **AMO Lint (Node.js):**
   ```powershell
   npx web-ext lint --source-dir dist/firefox_staging
   ```

## AMO Reviewer Notes

- **No bundler / no minification:** All JavaScript files under `src/` are original, human-readable ES modules / vanilla scripts.
- **Minimal permissions:**
  - `activeTab`: Captures screenshots (`captureVisibleTab`) of the active tab strictly when the user clicks **Start Recording**.
  - `scripting`: Injects `src/content-script.js` on demand into the active tab only during an active recording session.
  - `storage`: Persists local settings, export counter, and optional Pro license state in `storage.local` (guide steps and PNG blobs are stored locally in `IndexedDB`).
  - `https://payhip.com/*` (`optional_host_permissions` on Edge/Opera; `host_permissions` on Firefox): Contacted **only** when a paid user explicitly clicks **Activate Pro License** to verify their Payhip license key (`GET https://payhip.com/api/v2/license/verify`). Free users generate zero network traffic.
- **No `<all_urls>`, no remote scripts, no `innerHTML`, no `eval()`.**

## Support

- Email: `plainsop@outlook.com`
