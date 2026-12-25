// Gemini keys added in the dashboard. They stay on the server, in a file git ignores, and the collector reads them.
// Nothing here returns a whole key: screens only ever get its last four characters.
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MOST_KEYS = 5;

const LOCAL = /^(localhost|(::ffff:)?127\.0\.0\.1|::1|\[::1\])(:\d+)?$/;

const ROOT = path.join(/* turbopackIgnore: true */ process.cwd(), "..");
const folder = () => (process.env.REVIEWS_DB ? path.dirname(process.env.REVIEWS_DB) : path.join(ROOT, "data"));
const file = () => path.join(folder(), "gemini_keys.json");

/** Reads a setting from the environment or the project's .env file, as the collector does. */
export function setting(name: string): string {
  if (process.env[name] !== undefined) return process.env[name]!.trim();
  try {
    const text = readFileSync(/* turbopackIgnore: true */ path.join(ROOT, ".env"), "utf8");
    return text.match(new RegExp(`^\\s*${name}\\s*=\\s*["']?([^"'\\s#]*)`, "m"))?.[1] ?? "";
  } catch {
    return "";
  }
}

function readKeys(): string[] {
  try {
    const keys = JSON.parse(readFileSync(/* turbopackIgnore: true */ file(), "utf8"));
    return Array.isArray(keys) ? keys.filter((k) => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function writeKeys(keys: string[]) {
  mkdirSync(folder(), { recursive: true });
  // Written next to the real file and then swapped in, so the collector never reads half a file.
  const draft = `${file()}.${randomUUID()}.tmp`;
  writeFileSync(draft, JSON.stringify(keys, null, 2), { mode: 0o600 });
  renameSync(draft, file());
}

const digest = (text: string) => createHash("sha256").update(text).digest();
/** Identifies a key on screen and in forms without revealing it. */
const idOf = (key: string) => digest(key).toString("hex").slice(0, 16);

export const hasMainKey = () => setting("GEMINI_API_KEY") !== "";
export const listKeys = () => readKeys().map((key) => ({ id: idOf(key), ending: key.slice(-4) }));

/** What stops this key from being added, or null if nothing does. */
export function keyProblem(key: string): string | null {
  const keys = readKeys();
  if (!/^[\w.-]{20,200}$/.test(key)) return "That doesn't look like a Gemini key. Copy the whole key, without spaces.";
  if (keys.includes(key) || key === setting("GEMINI_API_KEY")) return "This key has already been added.";
  if (keys.length >= MOST_KEYS) return `You can add up to ${MOST_KEYS} keys. Remove one first.`;
  return null;
}

export const addKey = (key: string) => writeKeys([...readKeys(), key]);
export const removeKey = (id: string) => writeKeys(readKeys().filter((key) => idOf(key) !== id));

/**
 * Everyone who can open the dashboard can read it, so keys can only be changed on the computer it runs on, or with SETTINGS_PASSWORD
 * from .env. A request can lie about the address it asked for, so that alone isn't trusted: the dashboard must also
 * have been started for this computer only, as `npm start` does, and the request must not have been passed on by a proxy.
 */
export function access(headers: { get(name: string): string | null }): "open" | "password" | "blocked" {
  if (setting("SETTINGS_PASSWORD")) return "password";
  const startedFor = process.argv[Math.max(process.argv.lastIndexOf("-H"), process.argv.lastIndexOf("--hostname")) + 1];
  const local = LOCAL.test(startedFor) && LOCAL.test(headers.get("host") ?? "") && LOCAL.test(headers.get("x-forwarded-for") ?? "");
  return local ? "open" : "blocked";
}

export const passwordMatches = (name: "SETTINGS_PASSWORD" | "SITE_PASSWORD", given: string) =>
  timingSafeEqual(digest(given), digest(setting(name)));
