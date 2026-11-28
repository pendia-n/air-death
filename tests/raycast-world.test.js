import test from "node:test";
import assert from "node:assert/strict";
import { createStation } from "../public/js/world.js";
import { createRenderWorld, isFloor, isWorldConnected } from "../public/js/raycast-world.js";

const SEEDS = ["1", "22", "dead-air", "NIGHT-SHIFT", "4294967295"];

function assertPlayableWorld(station, edges, seedLabel) {
  const world = createRenderWorld(station, edges);
  const start = { x: world.spawn.centerX, y: world.spawn.centerY };
  assert.ok(isFloor(world, start.x, start.y), `${seedLabel}: spawn must be walkable`);
  const requiredKeys = [station.generatorKey, station.relayKey, station.lifeSupportKey, station.coreKey, ...station.fragmentKeys];
  for (const key of requiredKeys) {
    const room = world.rooms[world.roomIndex.get(key)];
    assert.ok(room, `${seedLabel}: required room ${key} exists`);
    assert.ok(isFloor(world, room.centerX, room.centerY), `${seedLabel}: ${key} center is walkable`);
    assert.ok(isWorldConnected(world, start, { x: room.centerX, y: room.centerY }), `${seedLabel}: ${key} is reachable`);
  }
  for (const room of world.rooms) {
    assert.ok(isWorldConnected(world, start, { x: room.centerX, y: room.centerY }), `${seedLabel}: room ${room.key} is reachable`);
  }
  for (const point of [
    { x: -1, y: 0 },
    { x: world.width, y: 0 },
    { x: 0, y: world.height },
  ]) assert.equal(isFloor(world, point.x, point.y), false, `${seedLabel}: world bounds stay solid`);
}

test("each seeded first-person map has a walkable spawn and connected objectives", () => {
  for (const seed of SEEDS) {
    const station = createStation(seed);
    assertPlayableWorld(station, station.edges, seed);
    const world = createRenderWorld(station);
    assert.equal(world.interactives.filter((item) => item.role === "fragment").length, 3);
    for (const role of ["reactor", "relay", "life-support", "comms"]) {
      assert.equal(world.interactives.filter((item) => item.role === role).length, 1, `${seed}: one ${role} console`);
    }
    assert.equal(world.interactives.filter((item) => item.role === "airlock").length, 0, `${seed}: no dead-end spawn console`);
  }
});

test("every temporary corridor shift keeps the tiled route connected", () => {
  for (const seed of ["DEAD-AIR", "DARK-01", "NIGHT-SHIFT"]) {
    const station = createStation(seed);
    for (const swap of station.shiftPairs) {
      const opening = station.possibleEdges.find((edge) => edge.id === swap.addId);
      const shifted = station.edges.filter((edge) => edge.id !== swap.removeId);
      assert.ok(opening, `${seed}: alternate edge ${swap.addId} exists`);
      shifted.push(opening);
      assertPlayableWorld(station, shifted, `${seed}/${swap.removeId}->${swap.addId}`);
    }
  }
});
