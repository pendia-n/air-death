import { replayRound, STEP_HZ } from "../../public/js/simulation.js";

const initial = () => ({ wins: 0, active: null, result: null });
const SESSION_TIME = 2 * 60 * 60 * 1000;

export class AirStreak {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.wallet = env.BALAGAN_WALLET;
  }

  async state() {
    return await this.storage.get("streak") ?? initial();
  }

  async flush(userId, previous) {
    if (!previous?.pending) return previous;
    let payout;
    try {
      payout = await this.wallet.fetch("https://wallet.internal/reward", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ game: "air-death", userId, runId: previous.id, milestone: 1 }),
      });
      if (!payout.ok) return null;
      await payout.json();
    } catch {
      return null;
    }
    return this.storage.transaction(async tx => {
      const current = await tx.get("streak") ?? initial();
      if (current.result?.id !== previous.id) return { ...previous, pending: false, awarded: true };
      current.result.pending = false;
      current.result.awarded = true;
      await tx.put("streak", current);
      return current.result;
    });
  }

  async fetch(request) {
    const action = new URL(request.url).pathname;
    const userId = request.headers.get("X-Air-Player");
    if (!userId) return Response.json({ error: "Sign in to Balagan" }, { status: 401 });
    if (action === "/status") {
      const data = await this.state();
      return Response.json({ streak: data.wins % 5 });
    }
    if (action === "/start") {
      const { clientId } = await request.json();
      if (typeof clientId !== "string" || !/^[a-f0-9-]{36}$/.test(clientId)) {
        return Response.json({ error: "An attempt identifier is required" }, { status: 400 });
      }
      const old = await this.state();
      if (old.result?.pending && !await this.flush(userId, old.result)) {
        return Response.json({ error: "A wallet award is still pending" }, { status: 503 });
      }
      const round = await this.storage.transaction(async tx => {
        const data = await tx.get("streak") ?? initial();
        if (data.result?.pending) return null;
        if (data.active?.clientId === clientId && Date.now() - data.active.startedAt <= SESSION_TIME) {
          const { id, seed } = data.active;
          return { id, seed, streak: data.wins % 5 };
        }
        if (data.active) data.wins = 0;
        const id = crypto.randomUUID();
        const seed = crypto.getRandomValues(new Uint32Array(1))[0].toString(10);
        data.active = { id, seed, startedAt: Date.now(), clientId };
        await tx.put("streak", data);
        return { id, seed, streak: data.wins % 5 };
      });
      return round ? Response.json(round) : Response.json({ error: "Wallet still processing" }, { status: 503 });
    }
    if (action !== "/finish") return new Response(null, { status: 404 });
    const { id, trace } = await request.json();
    const old = await this.state();
    if (old.result?.id === id) {
      const result = await this.flush(userId, old.result);
      return result ? Response.json(result) : Response.json({ error: "Wallet still processing" }, { status: 503 });
    }
    const active = old.active;
    if (!active || id !== active.id) return Response.json({ error: "Round expired" }, { status: 409 });
    const elapsed = Date.now() - active.startedAt;
    if (elapsed > SESSION_TIME) return Response.json({ error: "Round expired" }, { status: 409 });
    const played = replayRound(active.seed, trace, Math.floor((elapsed + 850) / 1000 * STEP_HZ));
    if (!played.valid) return Response.json({ error: "Round incomplete" }, { status: 422 });
    const result = await this.storage.transaction(async tx => {
      const data = await tx.get("streak") ?? initial();
      if (data.result?.id === id) return data.result;
      if (data.active?.id !== id) return null;
      const won = played.mode === "won";
      data.wins = won ? data.wins + 1 : 0;
      data.active = null;
      data.result = { id, won, streak: data.wins % 5, pending: won && data.wins % 5 === 0, awarded: false };
      await tx.put("streak", data);
      return data.result;
    });
    if (!result) return Response.json({ error: "Round expired" }, { status: 409 });
    const settled = await this.flush(userId, result);
    return settled ? Response.json(settled) : Response.json({ error: "Wallet still processing" }, { status: 503 });
  }
}
