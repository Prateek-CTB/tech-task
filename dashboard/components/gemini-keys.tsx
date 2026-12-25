"use client";
// Lets staff add another Gemini key, for when the current one reaches its daily limit or stops working.

import { KeyRound, Trash2 } from "lucide-react";
import { useActionState } from "react";
import { changeKeys } from "../app/data/actions";

export function GeminiKeys({ mainKey, keys, access, most }: {
  mainKey: boolean; keys: { id: string; ending: string }[]; access: "open" | "password" | "blocked"; most: number;
}) {
  const [result, change, busy] = useActionState(changeKeys, null);
  const password = access === "password" && (
    <label>Settings password<input type="password" name="password" required autoComplete="current-password" /></label>
  );

  return (
    <div className="keys">
      <ol>
        {mainKey && <li><KeyRound size={16} aria-hidden /><span>Main key<small>Set in the .env file</small></span></li>}
        {keys.map((key, i) => (
          <li key={key.id}>
            <KeyRound size={16} aria-hidden /><span>{mainKey || i ? "Backup key" : "Main key"}<small>Ends in {key.ending}</small></span>
            {access !== "blocked" && (
              <form action={change}>
                <input type="hidden" name="remove" value={key.id} />
                {password}
                <button type="submit" className="clear" disabled={busy} aria-label={`Remove the key ending in ${key.ending}`}>
                  <Trash2 size={16} aria-hidden />Remove
                </button>
              </form>
            )}
          </li>
        ))}
        {!mainKey && keys.length === 0 && <li className="note">No key yet, so new comments get topics from keywords and aren&apos;t translated.</li>}
      </ol>
      {access === "blocked" ? (
        <p className="note">Keys can only be changed on the computer that runs the dashboard, or with a settings password.</p>
      ) : keys.length < most && (
        <form action={change} className="add">
          <label>Add a key<input type="password" name="key" required autoComplete="off" spellCheck={false} placeholder="Paste a Gemini key" /></label>
          {password}
          <button type="submit" className="button" disabled={busy}>{busy ? "Checking…" : "Add key"}</button>
        </form>
      )}
      <p role="status" className={result?.ok === false ? "problem" : "note"}>{result?.text}</p>
    </div>
  );
}
