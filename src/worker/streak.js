import { replayRound, STEP_HZ, RULES_VERSION } from "../../public/js/simulation.js";

export const rewardDayAt = (time = Date.now()) => new Date(time + 175 * 60_000).toISOString().slice(0, 10);
const DAILY_REWARD_LIMIT = 20;
const initial = () => ({ wins: 0, active: null, result: null, rewardDay: rewardDayAt(), dailyEarned: 0 });
const IDLE_MS = 120_000;
const SESSION_TIME = 2 * 60 * 60 * 1000;

export class AirStreak {
  constructor(ctx, env) {
    this.ctx = ctx;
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
      payout = await payout.json();
    } catch {
      return null;
    }
    return this.storage.transaction(async tx => {
      const current = await tx.get("streak") ?? initial();
      if (current.result?.id !== previous.id) return { ...previous, pending: false, awarded: true };
      current.result.pending = false;
      current.result.awarded = (payout.amount ?? 5) > 0;
      current.result.capped = Boolean(payout.capped || (payout.amount === 0));
      if (Number.isSafeInteger(payout.dailyEarned)) current.dailyEarned = payout.dailyEarned;
      current.result.dailyEarned = current.dailyEarned ?? 0;
      await tx.put("streak", current);
      return current.result;
    });
  }

  fetch(request) {
    return this.ctx.blockConcurrencyWhile(() => this.handle(request));
  }

  async expire() {
    const data = await this.state();
    let changed = false;
    const rewardDay = rewardDayAt();
    if (data.rewardDay !== rewardDay) {
      data.rewardDay = rewardDay;
      data.dailyEarned = 0;
      changed = true;
    } else if (!Number.isSafeInteger(data.dailyEarned)) {
      data.dailyEarned = 0;
      changed = true;
    }
    const since = data.active?.lastActive ?? (data.wins ? data.betweenAt : null);
    if (since != null && Date.now() - since >= IDLE_MS) {
      data.wins = 0;
      data.active = null;
      data.betweenAt = null;
      data.feeDue = true;
      changed = true;
    }
    if (changed) await this.storage.put("streak", data);
    return data;
  }

  async handle(request) {
    const action = new URL(request.url).pathname;
    const userId = request.headers.get("X-Air-Player");
    if (!userId) return Response.json({ error: "Sign in to Balagan" }, { status: 401 });
    if (action === "/status") {
      const data = await this.expire();
      return Response.json({ streak: data.wins % 5, feeDue: Boolean(data.feeDue), dailyEarned: data.dailyEarned, dailyLimit: DAILY_REWARD_LIMIT });
    }
    if (action === "/activity") {
      const data = await this.expire();
      const { id } = await request.json();
      if (!data.active || data.active.id !== id) return Response.json({ error: "Station timed out", feeDue: Boolean(data.feeDue) }, { status: 409 });
      data.active.lastActive = Date.now();
      await this.storage.put("streak", data);
      return Response.json({ active: true });
    }
    if (action === "/start") {
      const { clientId, rules, confirmFee } = await request.json();
      if (typeof clientId !== "string" || !/^[a-f0-9-]{36}$/.test(clientId)) {
        return Response.json({ error: "An attempt identifier is required" }, { status: 400 });
      }
      let old = await this.expire();
      if (old.result?.pending) {
        if (!await this.flush(userId, old.result)) return Response.json({ error: "A wallet award is still pending" }, { status: 503 });
        old = await this.state();
      }
      let restartId;
      if (old.feeDue) {
        if (rules !== RULES_VERSION || confirmFee !== true) return Response.json({ error: "Re-entry costs 5 tokens", feeDue: true }, { status: 402 });
        restartId = old.restartId ?? crypto.randomUUID();
        old.restartId = restartId;
        await this.storage.put("streak", old);
        const charge = await this.wallet.fetch("https://wallet.internal/entry", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ game: "air-death", userId, runId: restartId }),
        });
        if (!charge.ok) return Response.json({ error: charge.status === 402 ? "You need 5 tokens to re-enter" : "Wallet unavailable", feeDue: true }, { status: charge.status === 402 ? 402 : 503 });
      }
      const round = await this.storage.transaction(async tx => {
        const data = await tx.get("streak") ?? initial();
        if (data.result?.pending) return null;
        if (data.active?.clientId === clientId && Date.now() - data.active.startedAt <= SESSION_TIME) {
          const { id, seed, difficulty = 1 } = data.active;
          return { id, seed, difficulty, streak: data.wins % 5 };
        }
        const difficulty = data.active ? 1 : data.wins % 5 + 1;
        if (difficulty >= 3 && rules !== RULES_VERSION && rules !== 2) return { refresh: true };
        if (data.active) data.wins = 0;
        const id = restartId ?? crypto.randomUUID();
        const seed = crypto.getRandomValues(new Uint32Array(1))[0].toString(10);
        const now = Date.now();
        data.active = { id, seed, difficulty, startedAt: now, clientId, ...(rules === RULES_VERSION ? { lastActive: now } : {}) };
        data.feeDue = false;
        data.restartId = null;
        data.betweenAt = null;
        await tx.put("streak", data);
        return { id, seed, difficulty, streak: data.wins % 5 };
      });
      if (round?.refresh) return Response.json({ error: "Reload Air Death to play the next station." }, { status: 409 });
      return round ? Response.json(round) : Response.json({ error: "Wallet still processing" }, { status: 503 });
    }
    if (action !== "/finish") return new Response(null, { status: 404 });
    const { id, trace } = await request.json();
    const old = await this.expire();
    if (old.result?.id === id) {
      const result = await this.flush(userId, old.result);
      return result ? Response.json(result) : Response.json({ error: "Wallet still processing" }, { status: 503 });
    }
    const active = old.active;
    if (!active || id !== active.id) return Response.json({ error: "Round expired", feeDue: Boolean(old.feeDue) }, { status: 409 });
    const elapsed = Date.now() - active.startedAt;
    if (elapsed > SESSION_TIME) return Response.json({ error: "Round expired", feeDue: Boolean(old.feeDue) }, { status: 409 });
    const played = replayRound(active.seed, trace, Math.floor((elapsed + 850) / 1000 * STEP_HZ), active.difficulty ?? 1);
    if (!played.valid) return Response.json({ error: "Round incomplete" }, { status: 422 });
    const result = await this.storage.transaction(async tx => {
      const data = await tx.get("streak") ?? initial();
      if (data.result?.id === id) return data.result;
      if (data.active?.id !== id) return null;
      const won = played.mode === "won";
      data.wins = won ? data.wins + 1 : 0;
      data.active = null;
      data.betweenAt = Date.now();
      const milestone = won && data.wins % 5 === 0;
      const capped = milestone && (data.dailyEarned ?? 0) >= DAILY_REWARD_LIMIT;
      data.result = { id, won, streak: data.wins % 5, pending: milestone && !capped, awarded: false,
        capped, rewardDay: data.rewardDay, dailyEarned: data.dailyEarned ?? 0 };
      await tx.put("streak", data);
      return data.result;
    });
    if (!result) return Response.json({ error: "Round expired", feeDue: Boolean(old.feeDue) }, { status: 409 });
    const settled = await this.flush(userId, result);
    return settled ? Response.json(settled) : Response.json({ error: "Wallet still processing" }, { status: 503 });
  }
}
