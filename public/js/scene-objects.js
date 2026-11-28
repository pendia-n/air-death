const NEAR = .14;
const FACE_SIDES = [
  [[0, 3, 2, 1], 2], [[4, 5, 6, 7], 0], [[0, 1, 5, 4], 1],
  [[1, 2, 6, 5], 2], [[2, 3, 7, 6], 1], [[3, 0, 4, 7], 2],
];

const shells = [
  ["#8c9d89", "#475f54", "#263d3b"], ["#aa9674", "#665842", "#3d312c"],
  ["#98a5b2", "#47596e", "#2b3c51"], ["#799896", "#466764", "#2b484c"],
];
const metal = ["#a1aa97", "#677970", "#3c5351"];
const topScreen = ["#c1e8a3", "#79a67e", "#375b50"];
const dark = ["#334b47", "#1b3333", "#122a2b"];
const red = ["#fa9678", "#b85343", "#773b32"];
const gold = ["#ffd885", "#d3944d", "#704a36"];
const quiet = ["#55796f", "#365851", "#243d41"];
const accent = ["#a1dfd3", "#62adad", "#337376"];

function addBox(faces, x, y, z, w, d, h, colors) {
  const points = [
    [x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z],
    [x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h],
  ];
  for (const [ids, color] of FACE_SIDES) faces.push([ids.map(index => points[index]), colors[color]]);
}

function equipment(item, lit, time) {
  const faces = [];
  if (item.kind === "signal-shard") {
    const height = .72 + Math.sin(time * 2 + item.fragmentIndex) * .08;
    const corners = [[.25, 0, height], [0, .25, height], [-.25, 0, height], [0, -.25, height]];
    for (let index = 0; index < 4; index++) {
      const a = corners[index], b = corners[(index + 1) % 4];
      faces.push([[a, b, [0, 0, height + .36]], accent[index % 3]]);
      faces.push([[b, a, [0, 0, height - .37]], quiet[index % 3]]);
    }
    return faces;
  }

  const kind = ["reactor", "relay", "life-support", "comms"].indexOf(item.role);
  const shell = shells[Math.max(0, kind)];
  const light = lit ? gold : kind === 0 ? red : accent;
  addBox(faces, -.43, -.35, 0, .86, .7, .10, dark);
  addBox(faces, -.37, -.28, .10, .74, .57, .58, shell);
  addBox(faces, -.43, -.32, .68, .86, .63, .12, metal);
  addBox(faces, -.39, -.10, .80, .78, .37, .22, shell);
  addBox(faces, -.33, -.085, 1.02, .66, .32, .025, dark);
  addBox(faces, -.28, -.05, 1.045, .56, .24, .01, topScreen);
  for (let row = 0; row < 3; row++) {
    const length = row === 1 ? .29 : .39;
    addBox(faces, -.23, .014 + row * .052, 1.056, length, .015, .001, dark);
  }
  for (let i = 0; i < 4; i++) addBox(faces, -.30 + .17 * i, -.244, .797, .09, .075, .022, i === 0 ? light : dark);

  if (kind === 0 || kind === 2) {
    for (const side of [-1, 1]) {
      const x = side * .48 - .085;
      addBox(faces, x, -.09, .13, .17, .27, .53, light);
      addBox(faces, x - .021, -.12, .12, .21, .32, .10, metal);
      addBox(faces, x - .021, -.12, .59, .21, .32, .11, metal);
    }
  } else {
    addBox(faces, .26, .15, 1.03, .066, .06, kind === 3 ? .49 : .32, metal);
    addBox(faces, .22, .11, kind === 3 ? 1.48 : 1.34, .15, .13, .075, light);
  }
  return faces;
}

function clipNear(points) {
  const output = [];
  for (let index = 0; index < points.length; index++) {
    const a = points[index], b = points[(index + 1) % points.length];
    const aInside = a.depth >= NEAR, bInside = b.depth >= NEAR;
    if (aInside) output.push(a);
    if (aInside !== bInside) {
      const t = (NEAR - a.depth) / (b.depth - a.depth);
      output.push({ depth: NEAR, side: a.side + (b.side - a.side) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return output;
}

export function drawEquipment(context, item, projection, target) {
  const { camera, cosine, sine, focal, horizon, width, height, time, depthBuffer } = projection;
  const rotation = item.kind === "signal-shard" ? time * .9 : ((item.x * 3 + item.y) % 4) * Math.PI / 2;
  const sin = Math.sin(rotation), cos = Math.cos(rotation);
  const shapes = equipment(item, target, time).flatMap(([vertices, color]) => {
    const cameraPoints = vertices.map(([x, y, z]) => {
      const dx = item.x + x * cos - y * sin - camera.x;
      const dy = item.y + x * sin + y * cos - camera.y;
      return { depth: dx * cosine + dy * sine, side: -dx * sine + dy * cosine, z };
    });
    const clipped = clipNear(cameraPoints);
    if (clipped.length < 3) return [];
    return [{
      color,
      depth: clipped.reduce((total, p) => total + p.depth, 0) / clipped.length,
      points: clipped.map(p => [width / 2 + p.side * focal / p.depth, horizon + (.5 - p.z) * focal / p.depth]),
    }];
  });
  shapes.sort((a, b) => b.depth - a.depth);
  for (const shape of shapes) {
    let minX = width, maxX = 0;
    for (const [x] of shape.points) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
    const first = Math.max(0, Math.floor(minX / width * depthBuffer.length));
    const end = Math.min(depthBuffer.length, Math.ceil(maxX / width * depthBuffer.length));
    if (first >= end) continue;
    let visible = 0;
    for (let pixel = first; pixel < end; pixel++) if (shape.depth < depthBuffer[pixel] + .06) visible++;
    if (!visible) continue;
    context.save();
    if (visible < end - first) {
      const column = width / depthBuffer.length;
      context.beginPath();
      for (let pixel = first; pixel < end; pixel++) {
        if (shape.depth < depthBuffer[pixel] + .06) context.rect(pixel * column, 0, column + .1, height);
      }
      context.clip();
    }
    context.beginPath();
    context.moveTo(...shape.points[0]);
    for (const p of shape.points.slice(1)) context.lineTo(...p);
    context.closePath();
    context.fillStyle = shape.color;
    context.fill();
    context.restore();
  }
}

export function drawClouds(context, clouds, projection, elapsed) {
  const { camera, cosine, sine, focal, horizon, width, height, depthBuffer } = projection;
  for (const cloud of clouds) {
    const dx = cloud.x - camera.x, dy = cloud.y - camera.y;
    const depth = dx * cosine + dy * sine;
    if (depth < .35 || depth > 11) continue;
    const screenX = width / 2 + (-dx * sine + dy * cosine) * focal / depth;
    const feet = horizon + focal * .35 / depth;
    const size = Math.min(width * .92, focal * cloud.radius / depth);
    if (screenX + size < 0 || screenX - size >= width) continue;
    const span = width / depthBuffer.length;
    const first = Math.max(0, Math.floor((screenX - size) / span));
    const end = Math.min(depthBuffer.length, Math.ceil((screenX + size) / span));
    context.save();
    context.beginPath();
    for (let i = first; i < end; i++) if (depth < depthBuffer[i]) context.rect(i * span, 0, span + .1, height);
    context.clip();
    context.translate(screenX, feet);
    context.scale(1, .48);
    const gas = context.createRadialGradient(0, 0, 0, 0, 0, size);
    gas.addColorStop(0, "rgba(226,108,119,.38)");
    gas.addColorStop(.55, "rgba(240,104,138,.22)");
    gas.addColorStop(1, "rgba(224,90,137,0)");
    context.fillStyle = gas;
    context.fillRect(-size, -size, size * 2, size * 2);
    for (let i = 0; i < 13; i++) {
      const angle = i * 2.399 + elapsed * .17;
      const radius = size * (.14 + .65 * (i / 13));
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius * .7 + Math.sin(elapsed * .8 + i) * size * .13;
      const opacity = .26 + .11 * Math.sin(elapsed + i);
      context.fillStyle = `rgba(255,172,159,${opacity})`;
      context.beginPath();
      context.arc(x, y, Math.max(1, Math.min(3.4, size * .025)), 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }
}
