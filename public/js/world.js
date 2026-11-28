export const ROOM_W = 166;
export const ROOM_H = 124;
export const PITCH_X = 218;
export const PITCH_Y = 164;
export const CORRIDOR_W = 34;

const COLUMNS = 7;
const ROWS = 5;
const ROOM_NAMES = [
  ["CREW QUARTERS", "Crew quarters"],
  ["CARGO LOCKER", "Cargo locker"],
  ["HYDROPONICS", "Hydroponics"],
  ["MEDICAL BAY", "Medical bay"],
  ["ARCHIVE", "Archive"],
  ["OBSERVATION", "Observation deck"],
  ["MAINTENANCE", "Maintenance"],
  ["MESS HALL", "Mess hall"],
  ["COMMS ANNEX", "Comms annex"],
  ["WATER RECLAMATION", "Water reclamation"],
];

export function hashSeed(value) {
  const text = String(value ?? "dead-air");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function roomKey(col, row) {
  return `${col},${row}`;
}

function parseKey(key) {
  const [col, row] = key.split(",").map(Number);
  return { col, row };
}

function adjacentKeys(key) {
  const { col, row } = parseKey(key);
  return [
    [col - 1, row],
    [col + 1, row],
    [col, row - 1],
    [col, row + 1],
  ]
    .filter(([nextCol, nextRow]) => nextCol >= 0 && nextCol < COLUMNS && nextRow >= 0 && nextRow < ROWS)
    .map(([nextCol, nextRow]) => roomKey(nextCol, nextRow));
}

function edgeId(a, b) {
  return [a, b].sort().join("|");
}

function shuffle(items, random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function reachable(start, roomKeys, edges) {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const current = queue.shift();
    for (const edge of edges) {
      const next = edge.a === current ? edge.b : edge.b === current ? edge.a : null;
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen.size === roomKeys.size;
}

function graphDistances(start, edges) {
  const distances = new Map([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const current = queue.shift();
    for (const edge of edges) {
      const next = edge.a === current ? edge.b : edge.b === current ? edge.a : null;
      if (next && !distances.has(next)) {
        distances.set(next, distances.get(current) + 1);
        queue.push(next);
      }
    }
  }
  return distances;
}

export function createStation(seedInput) {
  const seedText = String(seedInput ?? "dead-air").trim() || "dead-air";
  const seed = hashSeed(seedText);
  const random = mulberry32(seed);
  const startKey = roomKey(0, 2);
  const coreKey = roomKey(COLUMNS - 1, 2);
  const active = new Set();
  const openEdgeIds = new Set();

  // A guaranteed eastbound spine ensures every seed has a legible route to the comms core.
  for (let col = 0; col < COLUMNS; col += 1) {
    const key = roomKey(col, 2);
    active.add(key);
    if (col > 0) openEdgeIds.add(edgeId(roomKey(col - 1, 2), key));
  }

  // Grow a seeded, connected cluster of service and crew rooms around that spine.
  const targetRooms = 23;
  while (active.size < targetRooms) {
    const candidates = new Set();
    for (const key of active) {
      for (const neighbor of adjacentKeys(key)) {
        if (!active.has(neighbor)) candidates.add(neighbor);
      }
    }
    const candidateList = [...candidates];
    const weights = candidateList.map((key) => {
      const { col } = parseKey(key);
      return 0.75 + col * 0.065 + random() * 0.8;
    });
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    let target = random() * totalWeight;
    let chosen = candidateList[candidateList.length - 1];
    for (let index = 0; index < candidateList.length; index += 1) {
      target -= weights[index];
      if (target <= 0) {
        chosen = candidateList[index];
        break;
      }
    }
    const parents = adjacentKeys(chosen).filter((neighbor) => active.has(neighbor));
    const parent = parents[Math.floor(random() * parents.length)];
    active.add(chosen);
    openEdgeIds.add(edgeId(parent, chosen));
  }

  const possiblePairs = [];
  for (const key of active) {
    for (const neighbor of adjacentKeys(key)) {
      if (active.has(neighbor) && key < neighbor) {
        const id = edgeId(key, neighbor);
        possiblePairs.push({ a: key, b: neighbor, id, original: openEdgeIds.has(id) });
      }
    }
  }
  const closedPairs = shuffle(possiblePairs.filter((pair) => !openEdgeIds.has(pair.id)), random);
  const loopCount = Math.max(5, Math.min(10, Math.ceil(active.size * 0.28)));
  for (const pair of closedPairs.slice(0, loopCount)) openEdgeIds.add(pair.id);

  const edges = possiblePairs
    .filter((pair) => openEdgeIds.has(pair.id))
    .map((pair) => ({ ...pair, original: true }));
  const roomKeys = new Set(active);
  const baseRooms = [...active].map((key) => {
    const { col, row } = parseKey(key);
    return {
      key,
      col,
      row,
      x: col * PITCH_X,
      y: row * PITCH_Y,
      visited: false,
    };
  });

  const specialRoomPool = shuffle(baseRooms.filter((room) => room.key !== startKey && room.key !== coreKey), random);
  const generatorKey = specialRoomPool[0].key;
  const relayKey = specialRoomPool[1].key;
  const lifeSupportKey = specialRoomPool[2].key;
  const fragmentRooms = specialRoomPool.slice(3, 6).map((room) => room.key);
  const specialTypes = new Map([
    [startKey, { type: "airlock", label: "ENTRY AIRLOCK" }],
    [coreKey, { type: "comms", label: "COMMUNICATIONS CORE" }],
    [generatorKey, { type: "reactor", label: "REACTOR CONTROL" }],
    [relayKey, { type: "relay", label: "SIGNAL RELAY" }],
    [lifeSupportKey, { type: "life-support", label: "LIFE SUPPORT" }],
  ]);
  const nameOrder = shuffle(ROOM_NAMES, random);
  let nameIndex = 0;
  const rooms = baseRooms.map((room) => {
    const special = specialTypes.get(room.key);
    const [shortName, displayName] = special
      ? [special.label, special.label.replaceAll(" ", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase())]
      : nameOrder[nameIndex++ % nameOrder.length];
    return {
      ...room,
      type: special?.type ?? "standard",
      label: shortName,
      displayName,
      isFragment: fragmentRooms.includes(room.key),
      fragmentIndex: fragmentRooms.indexOf(room.key),
    };
  });

  const distances = graphDistances(startKey, edges);
  const shiftableEdges = edges.filter((candidate) => {
    const remaining = edges.filter((edge) => edge.id !== candidate.id);
    return reachable(startKey, roomKeys, remaining);
  });
  const shiftAdds = possiblePairs.filter((pair) => !openEdgeIds.has(pair.id));
  const shiftPairs = [];
  for (const remove of shiftableEdges) {
    for (const add of shiftAdds) shiftPairs.push({ removeId: remove.id, addId: add.id });
  }

  return {
    seed: seedText,
    seedHash: seed.toString(16).padStart(8, "0").toUpperCase(),
    columns: COLUMNS,
    rows: ROWS,
    startKey,
    coreKey,
    generatorKey,
    relayKey,
    lifeSupportKey,
    fragmentKeys: fragmentRooms,
    rooms,
    edges,
    possibleEdges: possiblePairs,
    shiftPairs,
    distances: Object.fromEntries(distances),
    roomCount: rooms.length,
    worldWidth: (COLUMNS - 1) * PITCH_X + ROOM_W,
    worldHeight: (ROWS - 1) * PITCH_Y + ROOM_H,
  };
}

export function findPath(start, goal, edges) {
  const queue = [start];
  const previous = new Map([[start, null]]);
  while (queue.length) {
    const current = queue.shift();
    if (current === goal) break;
    for (const edge of edges) {
      const next = edge.a === current ? edge.b : edge.b === current ? edge.a : null;
      if (next && !previous.has(next)) {
        previous.set(next, current);
        queue.push(next);
      }
    }
  }
  if (!previous.has(goal)) return [];
  const path = [];
  for (let key = goal; key !== null; key = previous.get(key)) path.push(key);
  return path.reverse();
}

export function isFullyConnected(station) {
  return reachable(station.startKey, new Set(station.rooms.map((room) => room.key)), station.edges);
}
