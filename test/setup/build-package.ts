// Vitest global setup: builds the package once, per `pnpm test`, into a fresh temporary directory laid out as
// an installed copy (`<root>/node_modules/@artisanxl/trendyol-api/dist`). The tests of the built output read it
// through `inject("packageBuild")`. It never writes `dist/` and does not need `pnpm build` to have run.

import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "tsdown";
import type { TestProject } from "vitest/node";

export interface PackageBuild {
  /** A directory with a `node_modules` that holds the built package, `zod` and `@types/node`. */
  root: string;
  /** The package directory: `package.json` and `dist/`. */
  pkg: string;
  /** The build output, as `dist/` would hold it. */
  dist: string;
}

declare module "vitest" {
  interface ProvidedContext {
    packageBuild: PackageBuild;
  }
}

const REPO = fileURLToPath(new URL("../../", import.meta.url));

/** Links the repo's copy of `name` into `root/node_modules`, so the built `.d.ts` can resolve it. */
function linkDependency(root: string, name: string): void {
  const target = join(root, "node_modules", name);
  mkdirSync(join(target, ".."), { recursive: true });
  symlinkSync(realpathSync(join(REPO, "node_modules", name)), target, "dir");
}

export default async function setup(project: TestProject): Promise<() => void> {
  const root = mkdtempSync(join(tmpdir(), "trendyol-api-build-"));
  const pkg = join(root, "node_modules", "@artisanxl", "trendyol-api");
  const dist = join(pkg, "dist");
  try {
    await build({
      config: join(REPO, "tsdown.config.ts"),
      cwd: REPO,
      outDir: dist,
      sourcemap: false,
      logLevel: "silent",
    });
    cpSync(join(REPO, "package.json"), join(pkg, "package.json"));
    linkDependency(root, "zod");
    linkDependency(root, "@types/node");
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
  project.provide("packageBuild", { root, pkg, dist });
  return () => rmSync(root, { recursive: true, force: true });
}
