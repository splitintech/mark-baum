// Install the actual npm artifact into a fresh consumer without workspace links.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
const consumer = mkdtempSync(join(tmpdir(), "mark-baum-packed-"));
try {
  const [pack] = JSON.parse(execFileSync(
    "npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", consumer],
    { cwd: root, encoding: "utf8" },
  ));
  for (const path of ["README.md", "LICENSE", "migrations/003_synthetic_fixture.sql",
    "examples/service/migrate.ts", "examples/service/main.ts"]) {
    assert(pack.files.some(file => file.path === path), `Missing ${path}`);
  }
  assert(!pack.files.some(file => /(^|\/)(\.env|.*\.db(?:-wal|-shm)?$)/.test(file.path)));
  const dependencies = Object.fromEntries(["react", "react-dom", "pg", "tsx"].map(name => [name, lock.packages[`node_modules/${name}`].version]));
  writeFileSync(join(consumer, "package.json"), JSON.stringify({
    name: "mark-baum-packed-consumer", private: true, type: "module", dependencies,
  }));
  execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline", "./" + pack.filename], {
    cwd: consumer, stdio: "inherit",
  });

  const specifiers = Object.keys(manifest.exports).filter(key => !key.endsWith(".css"))
    .map(key => key === "." ? manifest.name : manifest.name + key.slice(1));
  writeFileSync(join(consumer, "imports.mjs"), `
    import assert from "node:assert/strict";
    import { createRequire } from "node:module";
    import { readFile } from "node:fs/promises";
    const require = createRequire(import.meta.url);
    for (const name of ${JSON.stringify(specifiers)}) {
      assert(Object.keys(await import(name)).length, name);
      assert(Object.keys(require(name)).length, name);
    }
    assert((await readFile(require.resolve(${JSON.stringify(manifest.name + "/styles.css")}), "utf8")).length);
  `);
  execFileSync(process.execPath, ["imports.mjs"], { cwd: consumer, stdio: "inherit" });
  console.log(`Installed ${pack.filename}. ${specifiers.length} ESM and CommonJS entry points plus CSS passed.`);

  if (process.env.TEST_DATABASE_URL) {
    copyFileSync(join(root, "scripts/packed-flow.mjs"), join(consumer, "packed-flow.mjs"));
    execFileSync(process.execPath, ["packed-flow.mjs"], { cwd: consumer, stdio: "inherit" });
  } else {
    console.log("Set TEST_DATABASE_URL to exercise the installed service and PostgreSQL ledger.");
  }
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
