import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/index.ts", testing: "src/testing.ts", stage: "src/stage.ts" },
  format: "esm",
  platform: "neutral",
  target: "node22",
  dts: true,
  clean: true,
  sourcemap: true,
});
