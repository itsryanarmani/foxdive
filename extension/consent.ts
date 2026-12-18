// Firefox data-collection consent. By default Foxdive sends nothing anywhere
// (scripted, Ollama, llama-server and in-browser presets keep page text on
// this computer), so the manifest declares required: ["none"]. A cloud preset
// sends page text to the provider the user picked, so the manifest also
// declares optional: ["websiteContent"], and Foxdive asks Firefox for it when
// the user picks a cloud preset. Chrome has no such permission.
// A local preset with a base URL that is not loopback counts as cloud too.
import { api, isFirefox } from "./api.js";

export { sendsOffDevice } from "./cloud.js";
const WEBSITE_CONTENT = { data_collection: ["websiteContent"] };

/**
 * Asks Firefox to allow sending website content. Call it straight from the
 * user's click or change handler, before any await, or Firefox refuses.
 * Resolves true in Chrome (no such permission) and false if refused.
 */
export function requestWebsiteContent(): Promise<boolean> {
  if (!isFirefox || !api.permissions) return Promise.resolve(true);
  try {
    return api.permissions.request(WEBSITE_CONTENT).catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}

/** Whether Firefox currently allows sending website content (true in Chrome). */
export async function hasWebsiteContent(): Promise<boolean> {
  if (!isFirefox || !api.permissions) return true;
  try {
    return await api.permissions.contains(WEBSITE_CONTENT);
  } catch {
    return false;
  }
}
