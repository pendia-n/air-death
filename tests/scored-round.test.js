import assert from "node:assert/strict";
import { test } from "node:test";
import { INPUT, MAX_RUN_TICKS, newSimulation, nearestInteraction, replayRound, stepSimulation, cloudDrain, RULES_VERSION } from "../public/js/simulation.js";
import { AirStreak, rewardDayAt } from "../src/worker/streak.js";

function nextCell(world, x, y, goalX, goalY) {
  const start = Math.floor(x) + Math.floor(y) * world.width;
  const goal = Math.floor(goalX) + Math.floor(goalY) * world.width;
  if (start === goal) return [goalX, goalY];
  const previous = new Int32Array(world.cells.length).fill(-1);
  const queue = [start];
  previous[start] = start;
  for (let index = 0; index < queue.length && previous[goal] === -1; index++) {
    const current = queue[index];
    for (const next of [current + 1, current - 1, current + world.width, current - world.width]) {
      if (world.cells[next] === 0 && previous[next] === -1) {
        previous[next] = current;
        queue.push(next);
      }
    }
  }
  assert.notEqual(previous[goal], -1, "required equipment remains reachable");
  let waypoint = goal;
  while (previous[waypoint] !== start) waypoint = previous[waypoint];
  return [waypoint % world.width + .5, Math.floor(waypoint / world.width) + .5];
}

function clear(seed, difficulty = 1) {
  const game = newSimulation(seed, difficulty);
  game.mode = "playing";
  const trace = [];
  let waypoint, navigationWorld, navigationTarget;
  for (let i = 0; game.mode === "playing" && i < MAX_RUN_TICKS; i++) {
    const { station, world, camera } = game;
    const targetKey = !game.powerRestored ? station.generatorKey : !game.commsRouted ? station.relayKey
      : station.fragmentKeys.find(key => !game.recovered.has(key)) ?? station.coreKey;
    const item = world.interactives.find(obj => obj.roomKey === targetKey && obj.role !== "life-support");
    assert.ok(item);
    if (navigationWorld !== world || navigationTarget !== targetKey || !waypoint
        || Math.hypot(waypoint[0] - camera.x, waypoint[1] - camera.y) < .086) {
      waypoint = nextCell(world, camera.x, camera.y, item.x, item.y);
      navigationWorld = world;
      navigationTarget = targetKey;
    }
    let turn = Math.atan2(waypoint[1] - camera.y, waypoint[0] - camera.x) - camera.angle;
    if (Math.hypot(item.x - camera.x, item.y - camera.y) < 1.12) {
      turn = Math.atan2(item.y - camera.y, item.x - camera.x) - camera.angle;
    }
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const delta = Math.max(-600, Math.min(600, Math.round(turn / .001)));
    const input = nearestInteraction(game)?.id === item.id ? INPUT.use : Math.abs(turn) < .16 ? INPUT.forward : 0;
    stepSimulation(game, input, delta);
    const previous = trace[trace.length - 1];
    if (!(input & INPUT.use) && previous?.[1] === input && previous[2] === delta) previous[0]++;
    else trace.push([1, input, delta]);
  }
  assert.equal(game.mode, "won", "fixed-step mission solver can reach all required objectives alive");
  return trace;
}

test("Air Death reward day rolls at 00:05 UTC+3",()=>{
  assert.equal(rewardDayAt(Date.parse("2026-12-03T21:04:59Z")),"2026-12-03");
  assert.equal(rewardDayAt(Date.parse("2026-12-03T21:05:00Z")),"2026-12-04");
});

test("station clear replays from movement and interaction, and its clouds drain progressively", () => {
  const game = newSimulation("air-death-test");
  assert.equal(game.clouds.length, 12);
  const cloud = game.clouds[0];
  const center = cloudDrain([cloud], cloud.x, cloud.y);
  const rim = cloudDrain([cloud], cloud.x + cloud.radius * .65, cloud.y);
  assert.ok(center > rim && rim > 0);
  assert.equal(cloudDrain([cloud], cloud.x + cloud.radius * 1.1, cloud.y), 0);
  const trace = clear(game.seed);
  assert.equal(replayRound(game.seed, trace, MAX_RUN_TICKS).mode, "won");
  assert.equal(replayRound(game.seed, trace.slice(0, -1), MAX_RUN_TICKS).valid, false);
  assert.equal(replayRound(game.seed, trace, 1).valid, false);
});

test("the fifth clear credits its exact round once and a lost round resets the count", async () => {
  const seed = "air-death-test";
  const inputs = clear(seed);
  const store = new Map();
  const tx = {
    async get(key) { return structuredClone(store.get(key)); },
    async put(key, value) { store.set(key, structuredClone(value)); },
  };
  const uniqueAwards = new Set();
  const actor = new AirStreak({ blockConcurrencyWhile: callback => callback(), storage: { ...tx, transaction: async callback => callback(tx) } }, {
    BALAGAN_WALLET: { fetch: async (_, request) => {
      const award = JSON.parse(request.body);
      assert.equal(award.game, "air-death");
      assert.equal(award.userId, "player");
      assert.equal(award.milestone, 1);
      uniqueAwards.add(award.runId);
      return Response.json({ balance: 5, amount: 5, dailyEarned: uniqueAwards.size * 5 });
    } },
  });
  const send = (path, body) => actor.fetch(new Request("https://game.test" + path, {
    method: "POST", headers: { "X-Air-Player": "player" }, body: JSON.stringify(body),
  }));
  const prime = async id => {
    const data = await tx.get("streak") ?? { wins: 0, result: null };
    data.active = { id, seed, startedAt: Date.now() - 900_000 };
    await tx.put("streak", data);
  };
  for (let index = 1; index <= 6; index++) {
    const id = "clear-" + index;
    await prime(id);
    const result = await (await send("/finish", { id, trace: inputs })).json();
    assert.equal(result.streak, index % 5);
    assert.equal(result.awarded, index === 5);
    if (index === 5) assert.equal((await (await send("/finish", { id, trace: inputs })).json()).awarded, true);
  }
  assert.deepEqual([...uniqueAwards], ["clear-5"]);
  assert.equal((await (await send("/status")).json()).dailyLimit,20);
  await prime("expired-oxygen");
  const failed = await (await send("/finish", { id: "expired-oxygen", trace: [[12_000, 0, 0]] })).json();
  assert.equal(failed.won, false);
  assert.equal(failed.streak, 0);
});

test("round three sweeps junctions and later rounds have one escapable chase", () => {
  const opening = newSimulation("air-death-test", 2);
  const third = newSimulation("air-death-test", 3);
  const fourth = newSimulation("air-death-test", 4);
  assert.equal(opening.clouds.filter(cloud => cloud.axis).length, 0);
  assert.ok(third.clouds.filter(cloud => cloud.axis).length >= 3);
  assert.equal(third.clouds.filter(cloud => cloud.pursuit).length, 0);
  const chase = fourth.clouds.filter(cloud => cloud.pursuit);
  assert.equal(chase.length, 1);
  const cloud = chase[0];
  fourth.camera.x = cloud.x + .15;
  fourth.camera.y = cloud.y;
  fourth.mode = "playing";
  stepSimulation(fourth);
  assert.equal(cloud.following, false, "chase starts after power returns");
  fourth.powerRestored = true;
  stepSimulation(fourth);
  assert.equal(cloud.following, true);
  for (let tick = 0; tick < 8 * 30; tick++) stepSimulation(fourth);
  assert.equal(cloud.following, false, "standing in sight cannot extend the six-second chase");
  for (const difficulty of [3, 4, 5]) {
    assert.equal(replayRound(third.seed, clear(third.seed, difficulty), MAX_RUN_TICKS, difficulty).mode, "won");
  }
});

test("scored start fixes difficulty in server state and resumes the same round", async () => {
  let data = { wins: 3, active: null, result: null };
  const tx = {
    get: async () => structuredClone(data),
    put: async (_, value) => { data = structuredClone(value); },
  };
  const actor = new AirStreak({ blockConcurrencyWhile: callback => callback(), storage: { ...tx, transaction: callback => callback(tx) } }, {});
  const clientId = crypto.randomUUID();
  const start = rules => actor.fetch(new Request("https://game.test/start", {
    method: "POST", headers: { "X-Air-Player": "player" },
    body: JSON.stringify({ clientId, rules }),
  }));
  assert.equal((await start(undefined)).status, 409);
  const round = await (await start(RULES_VERSION)).json();
  assert.equal(round.difficulty, 4);
  assert.equal(data.active.difficulty, 4);
  assert.deepEqual(await (await start(RULES_VERSION)).json(), round);
});

test("idle or lingering after a win expires the streak and charges only a confirmed re-entry", async()=>{
  for (const phase of ["active","between"]) {
    let data={wins:2,betweenAt:phase==="between"?Date.now()-121_000:null,active:phase==="active"?{id:crypto.randomUUID(),lastActive:Date.now()-121_000}:null,result:null};
    const charges=[];
    const tx={get:async()=>structuredClone(data),put:async(_,value)=>{data=structuredClone(value);}};
    const actor=new AirStreak({blockConcurrencyWhile:cb=>cb(),storage:{...tx,transaction:cb=>cb(tx)}},{
      BALAGAN_WALLET:{fetch:async(url,request)=>{
        assert.match(url,/\/entry$/);
        charges.push(JSON.parse(request.body).runId);
        return Response.json({balance:20,cost:5});
      }}
    });
    const send=(path,body)=>actor.fetch(new Request("https://game.test"+path,{method:body?"POST":"GET",headers:{"X-Air-Player":"player"},body:body&&JSON.stringify(body)}));
    assert.deepEqual(await (await send("/status")).json(),{streak:0,feeDue:true,dailyEarned:0,dailyLimit:20});
    const input={clientId:crypto.randomUUID(),rules:RULES_VERSION};
    assert.equal((await send("/start",input)).status,402);
    assert.equal(charges.length,0);
    const accepted=await (await send("/start",{...input,confirmFee:true})).json();
    assert.equal(accepted.streak,0);
    assert.deepEqual(charges,[accepted.id]);
    assert.deepEqual(await (await send("/start",{...input,confirmFee:true})).json(),accepted);
    assert.equal(charges.length,1);
  }
});

test("Air Death stops new milestone payouts at 20 tokens for the current UTC+3 day",async()=>{
  const seed="air-death-test", inputs=clear(seed),store=new Map(),awards=[];
  const day=rewardDayAt();
  store.set("streak",{wins:19,active:{id:"last-five",seed,startedAt:Date.now()-900_000},result:null,rewardDay:day,dailyEarned:20});
  const tx={async get(key){return structuredClone(store.get(key));},async put(key,value){store.set(key,structuredClone(value));}};
  const actor=new AirStreak({blockConcurrencyWhile:callback=>callback(),storage:{...tx,transaction:async callback=>callback(tx)}},{
    BALAGAN_WALLET:{fetch:async()=>{awards.push(true);return Response.json({amount:5,dailyEarned:20});}}
  });
  const response=await actor.fetch(new Request("https://game.test/finish",{method:"POST",headers:{"X-Air-Player":"player"},body:JSON.stringify({id:"last-five",trace:inputs})}));
  const result=await response.json();
  assert.equal(result.capped,true);assert.equal(result.awarded,false);assert.equal(result.dailyEarned,20);
  assert.deepEqual(awards,[]);
});
