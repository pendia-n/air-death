import { mulberry32 } from "./world.js";

export const CELL_X = 11;
export const CELL_Y = 9;
export const ROOM_W = 9;
export const ROOM_H = 7;

export const THEMES = [
  { id: "crew", label: "CREW HABITAT", wall: [73, 116, 112], floor: [35, 64, 62], ceiling: [19, 40, 42], light: [229, 173, 105], ambient: 0.92 },
  { id: "cargo", label: "CARGO BAY", wall: [126, 100, 67], floor: [63, 53, 38], ceiling: [42, 42, 34], light: [244, 170, 73], ambient: 0.79 },
  { id: "hydro", label: "HYDROPONICS", wall: [72, 122, 91], floor: [36, 65, 48], ceiling: [22, 47, 38], light: [162, 206, 123], ambient: 0.91 },
  { id: "medical", label: "MEDICAL BAY", wall: [124, 150, 139], floor: [59, 77, 70], ceiling: [39, 59, 58], light: [178, 215, 193], ambient: 0.94 },
  { id: "archive", label: "ARCHIVE", wall: [102, 91, 122], floor: [49, 42, 63], ceiling: [33, 33, 50], light: [185, 164, 218], ambient: 0.78 },
  { id: "observation", label: "OBSERVATION", wall: [55, 99, 125], floor: [29, 55, 72], ceiling: [18, 33, 51], light: [101, 188, 218], ambient: 0.83 },
  { id: "maintenance", label: "MAINTENANCE", wall: [126, 82, 67], floor: [62, 42, 38], ceiling: [46, 30, 30], light: [232, 130, 83], ambient: 0.77 },
  { id: "reactor", label: "REACTOR CORE", wall: [135, 91, 54], floor: [68, 43, 29], ceiling: [43, 34, 28], light: [255, 151, 61], ambient: 0.74 },
  { id: "comms", label: "SIGNAL CHAMBER", wall: [63, 130, 130], floor: [26, 63, 68], ceiling: [18, 43, 51], light: [101, 226, 211], ambient: 0.86 },
];

const TYPE_THEMES = new Map([
  ["airlock", 0],
  ["reactor", 7],
  ["relay", 8],
  ["comms", 8],
  ["life-support", 2],
]);

const THEME_WORDS = [
  ["HYDROPON", 2], ["MEDICAL", 3], ["MED BAY", 3], ["ARCHIVE", 4], ["OBSERVATION", 5],
  ["MAINTENANCE", 6], ["CARGO", 1], ["WATER", 2], ["MESS HALL", 0], ["CREW", 0], ["ANNEX", 8],
];

const THEME_PROPS = {
  crew: ["bunk", "locker", "chair", "cup", "holo-frame", "pipe"],
  cargo: ["crate", "pallet", "cargo-net", "barrel", "warning-cone", "forklift"],
  hydro: ["planter", "vine", "grow-lamp", "water-tank", "leaf-cluster", "drip"],
  medical: ["med-cart", "stretcher", "cabinet", "monitor", "curtain", "supply-case"],
  archive: ["record-stack", "terminal", "server-rack", "data-cabinet", "signal-shard", "desk"],
  observation: ["viewport", "telescope", "seat", "stars", "console", "holo-frame"],
  maintenance: ["tool-cart", "pipe", "cable-coil", "vent", "ladder", "oil-drum"],
  reactor: ["coil", "power-pylon", "cable-coil", "terminal", "vent", "warning-cone"],
  comms: ["antenna", "console", "signal-shard", "server-rack", "cable-coil", "holo-frame"],
};

function themeFor(room) {
  if (TYPE_THEMES.has(room.type)) return TYPE_THEMES.get(room.type);
  const label = room.label.toUpperCase();
  for (const [word, index] of THEME_WORDS) if (label.includes(word)) return index;
  const names = room.label.length + room.col * 11 + room.row * 7;
  return names % THEMES.length;
}

function indexOf(x, y, width) {
  return y * width + x;
}

function putFloor(map, roomMap, themeMap, width, height, x, y, themeId, roomId) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const index = indexOf(x, y, width);
  map[index] = 0;
  themeMap[index] = themeId;
  roomMap[index] = roomId;
}

function addProp(items, random, room, theme, kind, minDistance = 1) {
  const x = room.gridX + 1.35 + random() * (ROOM_W - 2.7);
  const y = room.gridY + 1.35 + random() * (ROOM_H - 2.7);
  const cx = room.gridX + ROOM_W / 2;
  const cy = room.gridY + ROOM_H / 2;
  if (Math.hypot(x - cx, y - cy) < minDistance) return;
  items.push({ id: `${room.key}-${kind}-${items.length}`, kind, x, y, roomKey: room.key, themeId: theme, interactive: false });
}

export function createRenderWorld(station, edges = station.edges) {
  const width = station.columns * CELL_X + 2;
  const height = station.rows * CELL_Y + 2;
  const cells = new Uint8Array(width * height).fill(1);
  const themeMap = new Uint8Array(width * height);
  const roomMap = new Int16Array(width * height).fill(-1);
  const indexByKey = new Map();
  const rooms = station.rooms.map((room, index) => {
    const themeId = themeFor(room);
    const gridX = room.col * CELL_X + 1;
    const gridY = room.row * CELL_Y + 1;
    const view = { ...room, index, gridX, gridY, centerX: gridX + ROOM_W / 2, centerY: gridY + ROOM_H / 2, themeId };
    indexByKey.set(room.key, index);
    for (let y = gridY; y < gridY + ROOM_H; y += 1) {
      for (let x = gridX; x < gridX + ROOM_W; x += 1) putFloor(cells, roomMap, themeMap, width, height, x, y, themeId, index);
    }
    for (let y = gridY - 1; y <= gridY + ROOM_H; y += 1) {
      for (let x = gridX - 1; x <= gridX + ROOM_W; x += 1) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const tile = indexOf(x, y, width);
        if (cells[tile] !== 0) themeMap[tile] = themeId;
      }
    }
    return view;
  });

  const corridors = [];
  for (const edge of edges) {
    const a = rooms[indexByKey.get(edge.a)];
    const b = rooms[indexByKey.get(edge.b)];
    if (!a || !b) continue;
    const bridgeTheme = a.themeId;
    if (a.col !== b.col) {
      const left = a.col < b.col ? a : b;
      const right = a.col < b.col ? b : a;
      const startX = left.gridX + ROOM_W;
      for (let y = left.gridY + 2; y <= left.gridY + 4; y += 1) {
        for (let x = startX; x < right.gridX; x += 1) putFloor(cells, roomMap, themeMap, width, height, x, y, bridgeTheme, left.index);
      }
      corridors.push({ a: left.key, b: right.key, x1: left.gridX + ROOM_W - 0.5, y1: left.centerY, x2: right.gridX + 0.5, y2: right.centerY, orientation: "horizontal", themeId: bridgeTheme });
    } else {
      const upper = a.row < b.row ? a : b;
      const lower = a.row < b.row ? b : a;
      const startY = upper.gridY + ROOM_H;
      for (let x = upper.gridX + 3; x <= upper.gridX + 5; x += 1) {
        for (let y = startY; y < lower.gridY; y += 1) putFloor(cells, roomMap, themeMap, width, height, x, y, bridgeTheme, upper.index);
      }
      corridors.push({ a: upper.key, b: lower.key, x1: upper.centerX, y1: upper.gridY + ROOM_H - 0.5, x2: lower.centerX, y2: lower.gridY + 0.5, orientation: "vertical", themeId: bridgeTheme });
    }
  }

  const random = mulberry32((Number.parseInt(station.seedHash, 16) ^ 0x6ac690c5) >>> 0);
  const props = [];
  const interactives = [];
  const fixedItems = [
    [station.generatorKey, "reactor-console", "reactor"],
    [station.relayKey, "relay-console", "relay"],
    [station.lifeSupportKey, "oxygen-reclaimer", "life-support"],
    [station.coreKey, "transmission-console", "comms"],
  ];
  for (const [key, kind, role] of fixedItems) {
    const room = rooms[indexByKey.get(key)];
    if (!room) continue;
    const point = { x: room.centerX, y: room.centerY, roomKey: room.key, themeId: room.themeId, kind, role, interactive: true };
    interactives.push({ ...point, id: `console-${key}` });
  }
  station.fragmentKeys.forEach((key, index) => {
    const room = rooms[indexByKey.get(key)];
    if (!room) return;
    interactives.push({ id: `fragment-${key}`, x: room.centerX + 1.15, y: room.centerY - 0.25, roomKey: key, themeId: room.themeId, kind: "signal-shard", role: "fragment", fragmentIndex: index, interactive: true });
  });

  for (const room of rooms) {
    const pool = THEME_PROPS[THEMES[room.themeId].id];
    const count = 3 + Math.floor(random() * 4);
    for (let index = 0; index < count; index += 1) {
      const kind = pool[Math.floor(random() * pool.length)];
      addProp(props, random, room, room.themeId, kind, 2.1);
    }
    // Rooms receive deterministic procedural wall dressing and overhead light fixtures.
    const centerX = room.centerX;
    props.push({ id: `light-${room.key}`, kind: "ceiling-light", x: centerX, y: room.gridY + 0.55, roomKey: room.key, themeId: room.themeId, interactive: false });
    if (random() > 0.5) {
      props.push({ id: `sign-${room.key}`, kind: "room-sign", x: centerX, y: room.gridY + 1.0, roomKey: room.key, themeId: room.themeId, label: room.label, interactive: false });
    }
  }
  return {
    width,
    height,
    cells,
    themeMap,
    roomMap,
    rooms,
    corridors,
    props,
    interactives,
    roomIndex: indexByKey,
    spawn: rooms[indexByKey.get(station.startKey)],
    themeForRoom: (key) => rooms[indexByKey.get(key)]?.themeId ?? 0,
  };
}

export function isFloor(world, x, y) {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  if (cellX < 0 || cellY < 0 || cellX >= world.width || cellY >= world.height) return false;
  return world.cells[indexOf(cellX, cellY, world.width)] === 0;
}

export function getCell(world, x, y) {
  const cellX = Math.floor(x);
  const cellY = Math.floor(y);
  if (cellX < 0 || cellY < 0 || cellX >= world.width || cellY >= world.height) return null;
  const index = indexOf(cellX, cellY, world.width);
  return {
    floor: world.cells[index] === 0,
    themeId: world.themeMap[index],
    roomIndex: world.roomMap[index],
    room: world.rooms[world.roomMap[index]] ?? null,
  };
}

export function isWorldConnected(world, from, to) {
  const startX = Math.floor(from.x);
  const startY = Math.floor(from.y);
  const goalX = Math.floor(to.x);
  const goalY = Math.floor(to.y);
  const start = startY * world.width + startX;
  const goal = goalY * world.width + goalX;
  if (!isFloor(world, from.x, from.y) || !isFloor(world, to.x, to.y)) return false;
  const seen = new Uint8Array(world.cells.length);
  const queueX = new Int32Array(world.cells.length);
  const queueY = new Int32Array(world.cells.length);
  let head = 0;
  let tail = 0;
  queueX[tail] = startX;
  queueY[tail] = startY;
  tail += 1;
  seen[start] = 1;
  while (head < tail) {
    const x = queueX[head];
    const y = queueY[head];
    head += 1;
    const here = y * world.width + x;
    if (here === goal) return true;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= world.width || ny >= world.height) continue;
      const index = ny * world.width + nx;
      if (world.cells[index] !== 0 || seen[index]) continue;
      seen[index] = 1;
      queueX[tail] = nx;
      queueY[tail] = ny;
      tail += 1;
    }
  }
  return false;
}
