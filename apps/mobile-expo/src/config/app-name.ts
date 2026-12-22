import appName from "./app-name.json";

/**
 * The name people see: on the Home Screen, in the permission prompts (app.config.ts, which reads app-name.json itself
 * because Expo's config loader cannot import TypeScript) and in the app's own copy, where messages/mobile/*.json write
 * it as "{app}" (src/i18n/catalog.ts). A rename is app-name.json alone. The web's messages, copied by
 * `pnpm mobile:messages`, name it themselves.
 */
export const APP_NAME: string = appName.name;
