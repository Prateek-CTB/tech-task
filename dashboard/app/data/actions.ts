"use server";
// Adding and removing Gemini keys. Next.js already refuses these calls when they come from another website.

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { access, addKey, keyProblem, passwordMatches, removeKey } from "../../lib/keys";

export type Result = { ok: boolean; text: string } | null;

const failed = (text: string) => ({ ok: false, text });

/** Asks Google about the key without using up any of its daily requests. */
async function checkWithGoogle(key: string): Promise<"accepted" | "rejected" | "unknown"> {
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
      { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (response.ok) return "accepted";
    return [400, 401, 403].includes(response.status) ? "rejected" : "unknown";
  } catch {
    return "unknown";
  }
}

/** Removes the key named by "remove", or else adds the one in "key". */
export async function changeKeys(_previous: Result, form: FormData): Promise<Result> {
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const level = access(await headers());
  if (level === "blocked") return failed("Keys can only be changed on the computer that runs the dashboard, or with a settings password.");
  if (level === "password" && !passwordMatches("SETTINGS_PASSWORD", field("password"))) {
    await new Promise((done) => setTimeout(done, 1000)); // slows down guessing
    return failed("That password isn't right.");
  }
  try {
    if (field("remove")) {
      removeKey(field("remove"));
      revalidatePath("/data");
      return { ok: true, text: "Key removed." };
    }
    const key = field("key");
    const problem = keyProblem(key);
    if (problem) return failed(problem);
    const answer = await checkWithGoogle(key);
    if (answer === "rejected") return failed("Google didn't accept this key, so it wasn't saved. Check it in Google AI Studio.");
    addKey(key);
    revalidatePath("/data");
    return { ok: true, text: answer === "accepted" ? "Key added. It will be used from the next update."
      : "Key added, but Google couldn't be reached to check it." };
  } catch {
    return failed("That couldn't be saved. Check that the data folder can be written to.");
  }
}
