import test from "node:test";
import assert from "node:assert/strict";
import { createStation, findPath, isFullyConnected } from "../public/js/world.js";

test("the same seed reproduces an identical station", () => {
  assert.deepEqual(createStation("COVE-0193"), createStation("COVE-0193"));
});

test("different seeds change the generated station systems", () => {
  const first = createStation("DARK-01");
  const second = createStation("DARK-02");
  assert.notEqual(first.seedHash, second.seedHash);
  assert.notDeepEqual(first.rooms.map((room) => room.key), second.rooms.map((room) => room.key));
});

test("all rooms are connected to the entry and the comms core is reachable", () => {
  for (const seed of ["1", "22", "dead-air", "NIGHT-SHIFT", "4294967295"]) {
    const station = createStation(seed);
    assert.equal(station.rooms.length, 23);
    assert.equal(isFullyConnected(station), true);
    const path = findPath(station.startKey, station.coreKey, station.edges);
    assert.ok(path.length >= 7);
    assert.equal(path[0], station.startKey);
    assert.equal(path.at(-1), station.coreKey);
  }
});

test("the scanner can route from the entry to every recovery objective", () => {
  for (const seed of ["1", "22", "dead-air", "NIGHT-SHIFT", "4294967295"]) {
    const station = createStation(seed);
    const targets = [station.generatorKey, station.relayKey, station.lifeSupportKey, ...station.fragmentKeys, station.coreKey];
    for (const target of targets) {
      const path = findPath(station.startKey, target, station.edges);
      assert.ok(path.length > 1, `${seed}: no route from the entry to ${target}`);
      assert.equal(path[0], station.startKey);
      assert.equal(path.at(-1), target);
    }
  }
});

test("each seed has unique required systems and three recoverable fragments", () => {
  for (const seed of ["1", "8", "17", "station"] ) {
    const station = createStation(seed);
    const required = [station.startKey, station.coreKey, station.generatorKey, station.relayKey, station.lifeSupportKey];
    assert.equal(new Set(required).size, required.length);
    assert.equal(station.fragmentKeys.length, 3);
    assert.equal(new Set(station.fragmentKeys).size, 3);
    assert.ok(station.shiftPairs.length > 0);
  }
});

test("every temporary corridor swap keeps all station rooms connected", () => {
  for (const seed of ["DEAD-AIR", "DARK-01", "NIGHT-SHIFT"]) {
    const station = createStation(seed);
    for (const swap of station.shiftPairs) {
      const add = station.possibleEdges.find((edge) => edge.id === swap.addId);
      const shiftedEdges = station.edges.filter((edge) => edge.id !== swap.removeId);
      assert.ok(add, `missing alternate route ${swap.addId}`);
      shiftedEdges.push(add);
      assert.equal(isFullyConnected({ ...station, edges: shiftedEdges }), true, `disconnected station for ${seed}`);
    }
  }
});
