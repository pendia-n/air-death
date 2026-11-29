import { createStation, mulberry32 } from "./world.js";
import { createRenderWorld, getCell, isFloor, isWorldConnected, ROOM_H, ROOM_W } from "./raycast-world.js";

export const RULES_VERSION = 3;
export const STEP_HZ = 30;
export const STEP_SECONDS = 1 / STEP_HZ;
export const MAX_RUN_TICKS = 24_000;
export const INPUT = { forward: 1, backward: 2, left: 4, right: 8, turnLeft: 16, turnRight: 32, use: 64 };
const MOVE_SPEED = 2.8;
const ROTATE_SPEED = 2.05;
const OXYGEN_RATE = .29;
const SHIFT_INTERVAL = 30;
const SHIFT_DURATION = 16;
const TURN_UNIT = .001;

function createClouds(station, world, difficulty) {
  const random = mulberry32((Number.parseInt(station.seedHash, 16) ^ 0xb08dc01d) >>> 0);
  const choices = world.rooms.filter(room => room.key !== station.startKey && room.key !== station.generatorKey);
  for (let index = choices.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [choices[index], choices[other]] = [choices[other], choices[index]];
  }
  const clouds = choices.slice(0, 12).map((room, index) => ({
    id: index,
    baseX: room.gridX + 2.3 + random() * (ROOM_W - 4.6),
    baseY: room.gridY + 2.3 + random() * (ROOM_H - 4.6),
    drift: .35 + random() * .37,
    speed: .095 + random() * .1,
    phase: random() * Math.PI * 2,
    radius: 1.15 + random() * .63,
    strength: 1.45 + random() * .7,
  }));
  if (difficulty < 3) return clouds;

  const junctions = choices.filter(room => room.key !== station.relayKey &&
    station.edges.filter(edge => edge.a === room.key || edge.b === room.key).length >= 2);
  for (const [index, room] of junctions.slice(0, difficulty === 5 ? 4 : 3).entries()) {
    const horizontal = station.edges.some(edge => {
      const neighborKey = edge.a === room.key ? edge.b : edge.b === room.key ? edge.a : null;
      return neighborKey && world.rooms[world.roomIndex.get(neighborKey)]?.row === room.row;
    });
    const cloud = clouds[index];
    Object.assign(cloud, {
      baseX: room.centerX, baseY: room.centerY,
      axis: horizontal ? "x" : "y", drift: horizontal ? 3.4 : 2.45,
      speed: .48 + (difficulty - 3) * .11,
    });
  }
  if (difficulty >= 4) {
    const relay = world.rooms[world.roomIndex.get(station.relayKey)];
    const pursuer = clouds.at(-1);
    Object.assign(pursuer, {
      baseX: relay.centerX + 1.2, baseY: relay.centerY - .9,
      pursuit: true, following: false, until: 0, cooldown: 0,
    });
  }
  return clouds;
}

function cloudHome(cloud, elapsed) {
  const phase = elapsed * cloud.speed + cloud.phase;
  if (cloud.axis === "x") return { x: cloud.baseX + Math.cos(phase) * cloud.drift, y: cloud.baseY };
  if (cloud.axis === "y") return { x: cloud.baseX, y: cloud.baseY + Math.cos(phase) * cloud.drift };
  return {
    x: cloud.baseX + Math.cos(phase) * cloud.drift,
    y: cloud.baseY + Math.sin(elapsed * cloud.speed * .77 + cloud.phase) * cloud.drift,
  };
}

function clearAirPath(world, cloud, target, distance) {
  const segments = Math.max(1, Math.ceil(distance / .4));
  for (let i = 1; i <= segments; i++) {
    if (!isFloor(world, cloud.x + (target.x - cloud.x) * i / segments,
      cloud.y + (target.y - cloud.y) * i / segments)) return false;
  }
  return true;
}

export function positionClouds(clouds, elapsed, game) {
  for (const cloud of clouds) {
    const home = cloudHome(cloud, elapsed);
    if (!cloud.pursuit || !game || !game.powerRestored) {
      Object.assign(cloud, home);
      continue;
    }

    const distance = Math.hypot(game.camera.x - cloud.x, game.camera.y - cloud.y);
    const seesPlayer = distance <= 7 && clearAirPath(game.world, cloud, game.camera, distance);
    if (cloud.following && (elapsed >= cloud.until || !seesPlayer)) {
      cloud.following = false;
      cloud.cooldown = elapsed + 14;
    }
    if (!cloud.following && seesPlayer && elapsed >= cloud.cooldown) {
      cloud.following = true;
      cloud.until = elapsed + (game.difficulty === 5 ? 8 : 6);
    }
    const target = cloud.following ? game.camera : home;
    const remaining = Math.hypot(target.x - cloud.x, target.y - cloud.y);
    const speed = cloud.following ? (game.difficulty === 5 ? 1.45 : 1.18) : 1.3;
    const fraction = remaining ? Math.min(1, speed * STEP_SECONDS / remaining) : 0;
    const x = cloud.x + (target.x - cloud.x) * fraction;
    const y = cloud.y + (target.y - cloud.y) * fraction;
    if (isFloor(game.world, x, y)) Object.assign(cloud, {x, y});
  }
}

export function cloudDrain(clouds, x, y) {
  let drain = 0;
  for (const cloud of clouds) {
    const distanceSquared = (cloud.x - x) ** 2 + (cloud.y - y) ** 2;
    if (distanceSquared >= cloud.radius ** 2) continue;
    const intensity = 1 - Math.sqrt(distanceSquared) / cloud.radius;
    drain += cloud.strength * intensity ** 1.5;
  }
  return drain;
}

export function newSimulation(seed, difficulty = 1) {
  const station = createStation(seed);
  const world = createRenderWorld(station);
  const camera = { x: world.spawn.centerX, y: world.spawn.centerY, angle: 0, pitch: 0 };
  const clouds = createClouds(station, world, difficulty);
  positionClouds(clouds, 0);
  const game = {
    seed, difficulty, station, world, camera, clouds, oxygen: 100, exposure: 0, ticks: 0, elapsed: 0,
    mode: "briefing", powerRestored: false, commsRouted: false, lifeSupportUsed: false,
    recovered: new Set(), visited: new Set([station.startKey]), currentRoomKey: station.startKey,
    activeEdges: station.edges, shift: null, shiftCount: 0, nextShift: SHIFT_INTERVAL,
    shiftRandom: mulberry32((Number.parseInt(station.seedHash, 16) ^ 0x9d835b1d) >>> 0),
    shiftStatus: "STATIC ROUTING / FIRST SHIFT PENDING",
  };
  return game;
}

function fits(world, x, y) {
  const radius = .19;
  return isFloor(world, x - radius, y - radius) && isFloor(world, x + radius, y - radius)
    && isFloor(world, x - radius, y + radius) && isFloor(world, x + radius, y + radius);
}

export function nearestInteraction(game) {
  const { camera, world } = game;
  let found = null;
  let nearest = 1.48;
  for (const item of world.interactives) {
    const dx = item.x - camera.x, dy = item.y - camera.y;
    const distance = Math.hypot(dx, dy);
    if (distance > nearest) continue;
    const ahead = dx * Math.cos(camera.angle) + dy * Math.sin(camera.angle);
    if (distance > .52 && ahead < distance * .22) continue;
    if (!isFloor(world, camera.x + dx * .5, camera.y + dy * .5)) continue;
    nearest = distance;
    found = item;
  }
  return found;
}

function useSystem(game) {
  const item = nearestInteraction(game);
  if (!item) return { message: "NO SYSTEM IN REACH / FOLLOW THE GOLD ROUTE" };
  switch (item.role) {
    case "reactor":
      if (game.powerRestored) return { message: "MAIN BUS STABLE / LIFE SUPPORT ACTIVE" };
      game.powerRestored = true;
      game.oxygen = Math.max(0, game.oxygen - 3);
      return { message: "REACTOR ONLINE / OXYGEN DRAIN REDUCED" };
    case "relay":
      if (!game.powerRestored) return { message: "RESTORE REACTOR POWER FIRST" };
      game.commsRouted = true;
      return { message: "SIGNAL RELAY ROUTED / CARRIER FOUND" };
    case "life-support":
      if (!game.powerRestored) return { message: "RECLAIMER OFFLINE / RESTORE REACTOR FIRST" };
      if (game.lifeSupportUsed) return { message: "RECLAIMER EMPTY / SUPPLY ALREADY USED" };
      game.lifeSupportUsed = true;
      game.oxygen = Math.min(100, game.oxygen + 34);
      return { message: "OXYGEN RESERVE RESTORED" };
    case "fragment":
      if (game.recovered.has(item.roomKey)) return { message: "FRAGMENT ALREADY CACHED" };
      game.recovered.add(item.roomKey);
      return { message: `SIGNAL FRAGMENT ${game.recovered.size} / 3 RECOVERED`, fragment: item.fragmentIndex };
    case "comms":
      if (!game.commsRouted || game.recovered.size !== 3) return { message: "ROUTE THE RELAY AND RECOVER ALL THREE FRAGMENTS" };
      game.mode = "won";
      return { message: "TRANSMISSION SENT / RECOVERY COMPLETE" };
    default:
      return { message: "NO RESPONSE / SYSTEM UNPOWERED" };
  }
}

function playerInBridge(game, edge) {
  const a = game.world.rooms[game.world.roomIndex.get(edge.a)];
  const b = game.world.rooms[game.world.roomIndex.get(edge.b)];
  if (!a || !b) return false;
  const { x, y } = game.camera;
  if (a.col !== b.col) {
    const left = a.col < b.col ? a : b;
    return x > left.gridX + ROOM_W - .25 && x < left.gridX + 11.25 && Math.abs(y - left.centerY) < 1.7;
  }
  const upper = a.row < b.row ? a : b;
  return y > upper.gridY + ROOM_H - .25 && y < upper.gridY + 9.25 && Math.abs(x - upper.centerX) < 1.7;
}

function updateShifts(game) {
  const station = game.station;
  if (game.shift && game.elapsed >= game.shift.endsAt) {
    const opened = station.possibleEdges.find(edge => edge.id === game.shift.choice.addId);
    if (!opened || !playerInBridge(game, opened)) {
      game.activeEdges = station.edges;
      game.world = createRenderWorld(station);
      game.shift = null;
      game.shiftStatus = "SHIFT ENDED / BASE ROUTE RESTORED";
    }
  }
  if (game.elapsed < game.nextShift || game.shift) return;
  game.nextShift = game.elapsed + SHIFT_INTERVAL;
  const choices = station.shiftPairs.filter(pair => {
    const closing = station.edges.find(edge => edge.id === pair.removeId);
    return closing && !playerInBridge(game, closing);
  });
  if (!choices.length) return;
  const choice = choices[Math.floor(game.shiftRandom() * choices.length)];
  const opened = station.possibleEdges.find(edge => edge.id === choice.addId);
  if (!opened) return;
  const edges = [...station.edges.filter(edge => edge.id !== choice.removeId), opened];
  const nextWorld = createRenderWorld(station, edges);
  const core = nextWorld.rooms[nextWorld.roomIndex.get(station.coreKey)];
  if (!fits(nextWorld, game.camera.x, game.camera.y)
      || !isWorldConnected(nextWorld, game.camera, { x: core.centerX, y: core.centerY })) return;
  game.activeEdges = edges;
  game.world = nextWorld;
  game.shift = { choice, endsAt: game.elapsed + SHIFT_DURATION };
  game.shiftCount++;
  game.shiftStatus = "ROUTE SHIFT / PASSAGES MOVING";
}

export function stepSimulation(game, input = 0, turn = 0) {
  if (game.mode !== "playing") return null;
  const { camera, world } = game;
  const forward = Number(Boolean(input & INPUT.forward)) - Number(Boolean(input & INPUT.backward));
  const strafe = Number(Boolean(input & INPUT.right)) - Number(Boolean(input & INPUT.left));
  const keyboardTurn = Number(Boolean(input & INPUT.turnRight)) - Number(Boolean(input & INPUT.turnLeft));
  camera.angle += keyboardTurn * ROTATE_SPEED * STEP_SECONDS + turn * TURN_UNIT;
  if (forward || strafe) {
    const speed = MOVE_SPEED * STEP_SECONDS / (forward && strafe ? Math.SQRT2 : 1);
    const dirX = Math.cos(camera.angle), dirY = Math.sin(camera.angle);
    const dx = (dirX * forward - dirY * strafe) * speed;
    const dy = (dirY * forward + dirX * strafe) * speed;
    if (fits(world, camera.x + dx, camera.y)) camera.x += dx;
    if (fits(world, camera.x, camera.y + dy)) camera.y += dy;
  }
  const room = getCell(world, camera.x, camera.y)?.room;
  const newRoom = room && !game.visited.has(room.key) ? room : null;
  if (room) {
    game.currentRoomKey = room.key;
    game.visited.add(room.key);
  }
  game.ticks++;
  game.elapsed = game.ticks * STEP_SECONDS;
  updateShifts(game);
  positionClouds(game.clouds, game.elapsed, game);
  game.exposure = cloudDrain(game.clouds, camera.x, camera.y);
  const drain = (game.powerRestored ? OXYGEN_RATE * .69 : OXYGEN_RATE) + (game.shift ? .13 : 0) + game.exposure;
  game.oxygen = Math.max(0, game.oxygen - drain * STEP_SECONDS);
  if (game.oxygen <= 0 || game.ticks >= MAX_RUN_TICKS) {
    game.mode = "lost";
    return null;
  }
  return input & INPUT.use ? useSystem(game) : newRoom ? { message: newRoom.label + " / ROOM ENTERED" } : null;
}

export function replayRound(seed, trace, maxTicks, difficulty = 1) {
  if (!Array.isArray(trace) || trace.length > MAX_RUN_TICKS) return { valid: false };
  let ticks = 0;
  for (const row of trace) {
    if (!Array.isArray(row) || row.length !== 3) return { valid: false };
    const [length, input, turn] = row;
    if (!Number.isInteger(length) || length < 1 || !Number.isInteger(input) || input < 0 || input > 127
      || !Number.isInteger(turn) || Math.abs(turn) > 600 || (input & INPUT.use && length !== 1)) return { valid: false };
    ticks += length;
    if (ticks > Math.min(maxTicks, MAX_RUN_TICKS)) return { valid: false };
  }
  const game = newSimulation(seed, difficulty);
  game.mode = "playing";
  for (const [length, input, turn] of trace) {
    for (let index = 0; index < length; index++) stepSimulation(game, input, turn);
  }
  return { valid: game.mode === "won" || game.mode === "lost", mode: game.mode, ticks: game.ticks };
}
