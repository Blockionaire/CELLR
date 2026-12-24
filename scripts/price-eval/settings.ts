import type { AiEnv } from "@/server/env";

/** The app's own defaults (`getAiEnv` with nothing set; a test compares them). The test always asks with these. */
export const APP_DEFAULTS: AiEnv = {
  apiKey: null,
  baseUrl: "https://api.openai.com/v1",
  visionModel: "gpt-6-luna",
  chatModel: "gpt-6-luna",
  adviceModel: "gpt-6-luna",
  reasoningEffort: "none",
};

/**
 * What the shell says differently from the app's defaults. The paid step then refuses: another address would get the key,
 * and another model or effort would measure and cost something else. The shell's own key is not looked at: never used.
 */
export const shellDiffers = (shell: AiEnv): string[] =>
  (Object.keys(APP_DEFAULTS) as Array<keyof AiEnv>).filter(
    (name) => name !== "apiKey" && shell[name] !== APP_DEFAULTS[name],
  );
