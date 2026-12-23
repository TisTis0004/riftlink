#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const bridgeDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(bridgeDir, "..", "..");

const args = process.argv.slice(2);
const cjsOnly = args.includes("--cjs-only");

let targetArg = "both";
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg.startsWith("--target=")) {
    targetArg = arg.slice("--target=".length).trim().toLowerCase();
  } else if (arg === "--target" && i + 1 < args.length) {
    targetArg = args[i + 1].trim().toLowerCase();
    i++;
  }
}

if (!["both", "linux", "windows"].includes(targetArg)) {
  console.error(
    `Invalid --target value "${targetArg}". Expected "linux", "windows", or "both".`
  );
  process.exit(1);
}

const entryPoint = path.join(bridgeDir, "src", "index.ts");
const distDir = path.join(bridgeDir, "dist");
const binDir = path.join(distDir, "bin");
const cjsOutfile = path.join(distDir, "riftlink-bridge.cjs");

fs.mkdirSync(distDir, { recursive: true });

console.log(`[build-binary] Bundling ${path.relative(repoRoot, entryPoint)} -> ${path.relative(repoRoot, cjsOutfile)}...`);

await esbuild.build({
  entryPoints: [entryPoint],
  outfile: cjsOutfile,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: false,
  minify: false,
  keepNames: true,
  logLevel: "info",
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  banner: {
    js: "#!/usr/bin/env node\n",
  },
});

try {
  fs.chmodSync(cjsOutfile, 0o755);
} catch {
  // Ignore chmod errors on Windows
}

const cjsStats = fs.statSync(cjsOutfile);
console.log(
  `[build-binary] Built CJS bundle: ${cjsOutfile} (${(cjsStats.size / 1024).toFixed(1)} KiB)`
);

if (cjsOnly) {
  console.log("[build-binary] --cjs-only set; skipping native binary compilation.");
  process.exit(0);
}

function resolveBunExecutable() {
  if (process.platform !== "win32") {
    const localScriptBun = path.join(repoRoot, "scripts", "bun");
    if (fs.existsSync(localScriptBun) && fs.existsSync(path.join(repoRoot, ".tools", "bun", "bun"))) {
      return localScriptBun;
    }
  }
  return "bun";
}

const bunBin = resolveBunExecutable();
fs.mkdirSync(binDir, { recursive: true });

const targets = [];
if (targetArg === "both" || targetArg === "linux") {
  targets.push({
    name: "Linux x64",
    bunTarget: "bun-linux-x64",
    outfile: path.join(binDir, "riftlink-bridge-linux-x64"),
  });
}
if (targetArg === "both" || targetArg === "windows") {
  targets.push({
    name: "Windows x64 (.exe)",
    bunTarget: "bun-windows-x64",
    outfile: path.join(binDir, "riftlink-bridge-windows-x64.exe"),
  });
}

for (const target of targets) {
  console.log(
    `[build-binary] Compiling ${target.name} via ${bunBin} (${target.bunTarget}) -> ${path.relative(repoRoot, target.outfile)}...`
  );
  const result = spawnSync(
    bunBin,
    [
      "build",
      cjsOutfile,
      "--compile",
      `--target=${target.bunTarget}`,
      "--outfile",
      target.outfile,
    ],
    {
      cwd: bridgeDir,
      stdio: "inherit",
      env: process.env,
    }
  );

  if (result.error) {
    console.error(
      `[build-binary] Failed to execute ${bunBin}: ${result.error.message}`
    );
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(
      `[build-binary] Bun compile failed for ${target.name} with exit code ${result.status}`
    );
    process.exit(result.status ?? 1);
  }

  const stat = fs.statSync(target.outfile);
  console.log(
    `[build-binary] Compiled ${target.name}: ${target.outfile} (${(stat.size / (1024 * 1024)).toFixed(2)} MiB)`
  );
}

console.log("[build-binary] All requested artifacts built successfully.");
