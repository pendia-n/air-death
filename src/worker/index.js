import { gameAuth, gameUser } from "./auth.js";
export { AirStreak } from "./streak.js";

const GAME = "air-death";
const PRIMARY = "air-death.balagan.live";
const FORMER = "air-outing.balagan.live";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin" };

function json(data, status = 200) {
  return Response.json(data, { status, headers });
}

async function readRoundBody(request) {
  const max = 430_000;
  if (!request.headers.get("Content-Type")?.startsWith("application/json")
      || Number(request.headers.get("Content-Length") || 0) > max || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > max) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    const body = JSON.parse(text + decoder.decode());
    return body && typeof body === "object" && !Array.isArray(body) ? JSON.stringify(body) : null;
  } catch {
    return null;
  }
}

async function fetch(request, env) {
  const url = new URL(request.url);
  if (url.hostname === FORMER) {
    url.hostname = PRIMARY;
    return Response.redirect(url, 308);
  }
  if (url.pathname.startsWith("/auth/")) {
    const result = await gameAuth(request, env, GAME);
    return result ?? new Response(null, { status: 404, headers });
  }
  if (url.pathname.startsWith("/internal/")) return new Response(null, { status: 404, headers });
  if (url.pathname === "/api/health" && request.method === "GET") return json({ ok: true, game: GAME });
  if (url.pathname === "/api/seed" && request.method === "GET") {
    return json({ seed: crypto.getRandomValues(new Uint32Array(1))[0].toString(10) });
  }
  const route = { "/api/member": ["GET", "/status"],
    "/api/round/start": ["POST", "/start"], "/api/round/activity": ["POST", "/activity"], "/api/round/finish": ["POST", "/finish"] }[url.pathname];
  if (!route) {
    if (url.pathname.startsWith("/api/")) return json({ error: "Unknown route" }, 404);
    return env.ASSETS.fetch(request);
  }
  if (request.method !== route[0]) return json({ error: "Method not allowed" }, 405);
  if (request.method === "POST" && request.headers.get("Origin") !== url.origin) {
    return json({ error: "Request origin does not match the game" }, 403);
  }
  const user = await gameUser(request, env, GAME);
  if (!user && route[1] === "/status") return json({ member: false, streak: 0 });
  if (!user) return json({ error: "Sign in to Balagan" }, 401);

  const body = request.method === "POST" ? await readRoundBody(request) : undefined;
  if (body === null) return json({ error: "Round data is too large or invalid" }, 400);
  const actor = env.STREAKS.get(env.STREAKS.idFromName(String(user.id)));
  const result = await actor.fetch("https://air-streak.internal" + route[1], {
    method: request.method, headers: { "X-Air-Player": String(user.id), "Content-Type": "application/json" }, body,
  });
  const response = await result.json();
  return json(route[1] === "/status" ? { ...response, member: true } : response, result.status);
}

export default {
  async fetch(request, env) {
    try {
      return await fetch(request, env);
    } catch {
      return json({ error: "Air Death is temporarily unavailable. Try again." }, 503);
    }
  },
};
