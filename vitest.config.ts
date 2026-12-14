import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: "jsdom",
      include: ["src/**/*.test.{ts,tsx}"],
      setupFiles: ["./src/test/setup.ts"],
      // The library's entry imports its stylesheet, which Node cannot load unless Vite transforms it.
      server: { deps: { inline: [/@kleros\/ui-components-library/] } },
    },
  })
);
