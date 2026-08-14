import { Config } from "@remotion/cli/config";

// Single source of truth for the composition. Without this the CLI would pick
// up src/index.ts, which used to register a second, out-of-date root.
Config.setEntryPoint("./src/remotion/index.tsx");

Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
Config.setConcurrency(4);
