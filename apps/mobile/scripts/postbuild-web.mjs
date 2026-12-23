#!/usr/bin/env node
/**
 * Post-build step for GitHub Pages SPA & /pair deep-link support.
 * - Copies dist-web/index.html -> dist-web/404.html
 * - Writes dist-web/.nojekyll
 * - Writes dist-web/pair/index.html redirecting to "../" + search + hash
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MOBILE_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(MOBILE_DIR, "dist-web");

function main() {
  const indexHtmlPath = path.join(DIST_DIR, "index.html");
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(
      `Expected Vite build output at ${indexHtmlPath}, but file does not exist.`
    );
  }

  // 1. Copy index.html -> 404.html for GitHub Pages SPA fallback
  const notFoundPath = path.join(DIST_DIR, "404.html");
  fs.copyFileSync(indexHtmlPath, notFoundPath);

  // 2. Disable Jekyll processing on GitHub Pages
  const noJekyllPath = path.join(DIST_DIR, ".nojekyll");
  fs.writeFileSync(noJekyllPath, "");

  // 3. Dedicated /pair/index.html redirect preserving ?query and #key= hash
  const pairDir = path.join(DIST_DIR, "pair");
  fs.mkdirSync(pairDir, { recursive: true });
  const pairIndexHtml = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#010A13" />
    <title>RiftLink — Opening Pairing Link…</title>
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background-color: #010A13;
        color: #F0E6D2;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
        text-align: center;
      }
      a {
        color: #0AC8B9;
      }
    </style>
    <script>
      window.location.replace("../" + window.location.search + window.location.hash);
    </script>
  </head>
  <body>
    <noscript>
      <p>JavaScript is required to open RiftLink. <a href="../">Continue to RiftLink</a>.</p>
    </noscript>
  </body>
</html>
`;
  fs.writeFileSync(path.join(pairDir, "index.html"), pairIndexHtml, "utf8");

  console.log(
    "postbuild-web: generated 404.html, .nojekyll, and pair/index.html in dist-web/"
  );
}

main();
