// Asks for a password before showing anything, when SITE_PASSWORD is set. Without it, no password is needed.
import { NextResponse, type NextRequest } from "next/server";
import { passwordMatches, setting } from "./lib/keys";

export async function proxy(request: NextRequest) {
  if (!setting("SITE_PASSWORD")) return NextResponse.next();
  const [scheme, details = ""] = (request.headers.get("authorization") ?? "").split(" ");
  if (scheme.toLowerCase() === "basic") {
    const login = Buffer.from(details, "base64").toString();
    // The browser also asks for a user name; any is accepted.
    if (passwordMatches("SITE_PASSWORD", login.slice(login.indexOf(":") + 1))) return NextResponse.next();
    await new Promise((done) => setTimeout(done, 1000)); // slows down guessing
  }
  return new NextResponse("This dashboard needs a password.", {
    status: 401, headers: { "WWW-Authenticate": 'Basic realm="Guest reviews", charset="UTF-8"', "Cache-Control": "no-store" },
  });
}
