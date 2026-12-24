import appName from "./app-name.json";

/**
 * The name people see: on the Home Screen, in the permission prompts (app.config.ts) and in the app's own copy, where
 * messages/mobile/*.json write it as "{app}" (src/i18n/catalog.ts). A rename is app-name.json alone. The web's
 * messages, copied by `pnpm mobile:messages`, name it themselves.
 *
 * The same file holds the bundle identifier, which only the build reads. Until the owner has decided it, it is a
 * placeholder, and no build starts with it (build-check.ts).
 */
export const APP_NAME: string = appName.name;
