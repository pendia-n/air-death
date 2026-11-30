import { drawClouds, drawEquipment } from "./scene-objects.js";
import { getCell, THEMES } from "./raycast-world.js";
import { mulberry32 } from "./world.js";

const TEX = 64;
const DISPLAY_W = 400;
const DISPLAY_H = 240;
const FOV_SCALE = 0.72;
const SPRITE_HEIGHT = {
  "ceiling-light": 0.16, "room-sign": 0.35, "signal-shard": 0.66, "cup": 0.22, "stars": 0.92,
  bunk: 0.9, locker: 1.05, chair: 0.62, "holo-frame": 0.9, pipe: 0.85, crate: 0.88, pallet: 0.42,
  "cargo-net": 0.85, barrel: 0.8, "warning-cone": 0.52, forklift: 1.2, planter: 0.7, vine: 1.1,
  "grow-lamp": 0.74, "water-tank": 1.1, "leaf-cluster": 0.8, drip: 0.5, "med-cart": 0.7,
  stretcher: 0.66, cabinet: 1.0, monitor: 0.82, curtain: 1.4, "supply-case": 0.44,
  "record-stack": 0.66, terminal: 0.96, "server-rack": 1.35, "data-cabinet": 1.1, desk: 0.76,
  viewport: 1.4, telescope: 0.9, seat: 0.72, console: 0.95, "tool-cart": 0.72, "cable-coil": 0.32,
  vent: 0.82, ladder: 1.4, "oil-drum": 0.76, coil: 1.22, "power-pylon": 1.5, antenna: 1.2,
  "reactor-console": 1.2, "relay-console": 1.16, "oxygen-reclaimer": 1.17, "transmission-console": 1.35, "airlock-console": 1.0,
};
const SPRITE_WIDTH = {
  bunk: 1.25, stretcher: 1.3, "server-rack": 0.72, "power-pylon": 0.8, antenna: 0.85, viewport: 1.8,
  forklift: 1.55, "leaf-cluster": 0.65, vine: 0.55, stars: 1.75, "room-sign": 1.15,
};

function clamp(value, min = 0, max = 255) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function color(r, g, b, scale = 1) {
  return `rgb(${clamp(r * scale)},${clamp(g * scale)},${clamp(b * scale)})`;
}

function hash(x, y, seed) {
  let value = Math.imul(x ^ seed, 0x45d9f3b);
  value = Math.imul(value ^ y, 0x45d9f3b);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967295;
}

function makeTexture(theme, kind, seed) {
  const canvas = document.createElement("canvas");
  canvas.width = TEX;
  canvas.height = TEX;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const palette = theme[kind];
  const variation = kind === "wall" ? 1 : kind === "floor" ? 0.8 : 0.94;
  const rand = mulberry32(seed ^ (theme.id.charCodeAt(0) * 713));
  const base = color(...palette);
  const brighter = color(...palette, 1.19);
  const darker = color(...palette, 0.62);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, TEX, TEX);

  if (kind === "wall") {
    const grad = ctx.createLinearGradient(0, 0, TEX, TEX);
    grad.addColorStop(0, color(...palette, 1.07));
    grad.addColorStop(0.52, base);
    grad.addColorStop(1, darker);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, TEX, TEX);
    ctx.fillStyle = "rgba(6,18,20,.4)";
    ctx.fillRect(0, 5, TEX, 2);
    ctx.fillRect(0, 57, TEX, 4);
    ctx.fillStyle = color(...palette, 1.24);
    ctx.fillRect(0, 8, TEX, 1);
    ctx.fillStyle = "rgba(8,22,22,.45)";
    ctx.fillRect(3, 10, 58, 1);
    ctx.fillStyle = color(...theme.light, 0.46);
    ctx.fillRect(7, 12, 1, 36);
    ctx.fillRect(56, 12, 1, 36);
    ctx.fillStyle = "rgba(177,203,184,.22)";
    ctx.fillRect(9, 14, 46, 1);
    ctx.fillStyle = "rgba(7,20,20,.33)";
    ctx.fillRect(9, 15, 46, 25);
    if (theme.id === "cargo" || theme.id === "maintenance") {
      ctx.fillStyle = color(...theme.light, 0.48);
      for (let y = 15; y < 54; y += 13) {
        for (let x = 12; x < 53; x += 13) {
          ctx.fillRect(x, y, 2, 2);
          ctx.fillStyle = "rgba(5,14,16,.65)"; ctx.fillRect(x + 3, y + 1, 1, 1);
          ctx.fillStyle = color(...theme.light, 0.48);
        }
      }
      if (theme.id === "cargo") {
        ctx.strokeStyle = "rgba(231,174,93,.53)"; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(15, 47); ctx.lineTo(30, 18); ctx.lineTo(45, 47); ctx.stroke();
      }
    } else if (theme.id === "hydro") {
      ctx.fillStyle = "rgba(57,98,65,.7)";
      for (let i = 0; i < 8; i += 1) {
        const x = 8 + rand() * 46; const y = 12 + rand() * 35;
        ctx.beginPath(); ctx.ellipse(x, y, 2 + rand() * 3, 7 + rand() * 6, (rand() - .5) * .8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "rgba(168,203,110,.54)"; ctx.fillRect(5, 52, 54, 2);
    } else if (theme.id === "medical") {
      ctx.fillStyle = "rgba(225,241,220,.29)";
      ctx.fillRect(29, 20, 6, 20); ctx.fillRect(22, 27, 20, 6);
      ctx.fillStyle = "rgba(90,164,143,.6)"; ctx.fillRect(12, 45, 40, 3);
    } else if (theme.id === "archive") {
      ctx.fillStyle = "rgba(198,173,215,.3)";
      for (let y = 18; y < 48; y += 9) { ctx.fillRect(13, y, 38, 1); ctx.fillRect(13, y + 2, 27 + Math.floor(rand() * 12), 1); }
    } else if (theme.id === "observation") {
      ctx.fillStyle = "rgba(4,14,31,.74)"; ctx.fillRect(12, 16, 40, 25);
      ctx.strokeStyle = "rgba(105,191,216,.7)"; ctx.lineWidth = 2; ctx.strokeRect(11, 15, 42, 27);
      for (let i = 0; i < 14; i += 1) { ctx.fillStyle = `rgba(188,226,238,${.25 + rand() * .65})`; ctx.fillRect(13 + rand() * 37, 18 + rand() * 19, 1 + rand() * 2, 1 + rand()); }
    } else if (theme.id === "reactor") {
      ctx.strokeStyle = "rgba(255,153,61,.46)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(32, 31, 12, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(32, 31, 20, 0, Math.PI * 2); ctx.stroke();
    } else if (theme.id === "comms") {
      ctx.strokeStyle = "rgba(80,222,210,.48)"; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i += 1) { ctx.beginPath(); ctx.arc(32, 36, 8 + i * 7, -Math.PI * .8, -Math.PI * .2); ctx.stroke(); }
      ctx.fillStyle = "rgba(94,220,207,.72)"; ctx.fillRect(29, 18, 6, 6);
    }
    // Modular plates, exposed fasteners, scratches and corrosion specks.
    ctx.strokeStyle = "rgba(5,15,17,.44)"; ctx.lineWidth = 1;
    ctx.strokeRect(8.5, 11.5, 47, 37);
    ctx.fillStyle = "rgba(5,14,15,.78)";
    for (const [x, y] of [[5, 10], [58, 10], [5, 51], [58, 51]]) {
      ctx.beginPath(); ctx.arc(x, y, 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(199,202,172,.48)"; ctx.fillRect(x - 0.5, y - 0.4, 1, 1); ctx.fillStyle = "rgba(5,14,15,.78)";
    }
  } else if (kind === "floor") {
    const grad = ctx.createLinearGradient(0, 0, 0, TEX);
    grad.addColorStop(0, color(...palette, .88)); grad.addColorStop(1, color(...palette, 1.13));
    ctx.fillStyle = grad; ctx.fillRect(0, 0, TEX, TEX);
    ctx.strokeStyle = "rgba(4,15,16,.47)"; ctx.lineWidth = 1;
    ctx.strokeRect(.5, .5, 63, 63);
    ctx.strokeStyle = "rgba(178,190,162,.17)";
    ctx.beginPath(); ctx.moveTo(3, 10); ctx.lineTo(61, 10); ctx.moveTo(3, 54); ctx.lineTo(61, 54); ctx.stroke();
    ctx.fillStyle = color(...theme.light, .31);
    ctx.fillRect(8, 8, 2, 2); ctx.fillRect(54, 8, 2, 2); ctx.fillRect(8, 54, 2, 2); ctx.fillRect(54, 54, 2, 2);
    if (theme.id === "hydro") {
      ctx.fillStyle = "rgba(48,134,109,.32)"; ctx.beginPath(); ctx.ellipse(38, 37, 17, 7, -.3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(148,198,142,.35)"; ctx.beginPath(); ctx.arc(36, 36, 7, 0, Math.PI * 1.7); ctx.stroke();
    } else if (theme.id === "cargo" || theme.id === "maintenance") {
      ctx.fillStyle = "rgba(223,158,75,.26)";
      for (let x = -10; x < 70; x += 13) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 8, 0); ctx.lineTo(x - 18, 64); ctx.lineTo(x - 26, 64); ctx.fill(); }
    } else if (theme.id === "medical") {
      ctx.fillStyle = "rgba(191,227,203,.15)"; ctx.fillRect(30, 2, 3, 60); ctx.fillRect(2, 30, 60, 3);
    } else if (theme.id === "archive") {
      ctx.fillStyle = "rgba(155,126,193,.15)"; ctx.fillRect(4, 13, 56, 1); ctx.fillRect(4, 49, 56, 1);
    }
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, TEX);
    grad.addColorStop(0, color(...palette, 1.24)); grad.addColorStop(1, color(...palette, .76));
    ctx.fillStyle = grad; ctx.fillRect(0, 0, TEX, TEX);
    ctx.strokeStyle = "rgba(3,14,16,.45)"; ctx.lineWidth = 1;
    ctx.strokeRect(2, 2, 60, 60); ctx.strokeRect(9, 9, 46, 46);
    ctx.fillStyle = "rgba(230,220,185,.32)";
    ctx.fillRect(15, 15, 34, 2); ctx.fillRect(15, 47, 34, 2);
    ctx.fillStyle = "rgba(5,20,22,.36)";
    ctx.fillRect(17, 20, 30, 21);
    if (theme.id === "observation") {
      ctx.fillStyle = "rgba(29,59,82,.82)"; ctx.fillRect(18, 21, 28, 18);
      ctx.fillStyle = "rgba(179,219,233,.7)"; ctx.fillRect(24, 25, 2, 2); ctx.fillRect(38, 30, 1, 1);
    } else if (theme.id === "hydro") {
      ctx.strokeStyle = "rgba(98,151,99,.55)"; ctx.beginPath(); ctx.arc(32, 32, 12, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.fillStyle = "rgba(6,18,20,.7)"; ctx.fillRect(23, 22, 18, 15);
      ctx.fillStyle = color(...theme.light, .7); ctx.fillRect(27, 25, 10, 1); ctx.fillRect(27, 29, 6, 1); ctx.fillRect(27, 34, 8, 1);
    }
  }

  const image = ctx.getImageData(0, 0, TEX, TEX);
  return { pixels: image.data, variation };
}

function makeSprite(kind, theme, variant = 0) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  const accent = color(...theme.light);
  const steel = color(...theme.wall, 1.1);
  const dark = "#101d1c";
  const shadow = "rgba(4,12,13,.65)";
  const panel = color(...theme.wall, .68);
  const drawBox = (x, y, w, h, fill, stroke = shadow) => {
    ctx.fillStyle = fill; ctx.fillRect(x, y, w, h);
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.strokeRect(x + .5, y + .5, w - 1, h - 1); }
  };
  const screen = (x, y, w, h) => {
    drawBox(x, y, w, h, "#061517", "rgba(130,206,189,.65)");
    ctx.fillStyle = accent;
    ctx.fillRect(x + 3, y + 3, w * .57, 1);
    ctx.fillRect(x + 3, y + 6, w * .35, 1);
    ctx.fillStyle = "rgba(130,224,199,.65)";
    ctx.fillRect(x + w - 5, y + 3, 2, 2);
  };
  const baseLegs = (x1 = 17, x2 = 44) => {
    ctx.fillStyle = dark; ctx.fillRect(x1, 70, 5, 22); ctx.fillRect(x2 - 5, 70, 5, 22);
    ctx.fillStyle = "#5f7772"; ctx.fillRect(x1 - 2, 90, 9, 3); ctx.fillRect(x2 - 7, 90, 9, 3);
  };

  if (["reactor-console", "relay-console", "transmission-console", "airlock-console", "console", "terminal"].includes(kind)) {
    baseLegs(18, 46);
    drawBox(12, 47, 40, 23, panel, "rgba(185,207,180,.45)");
    screen(17, 28, 30, 21);
    drawBox(19, 50, 25, 4, "#304a47", null);
    ctx.fillStyle = accent; ctx.fillRect(21, 57, 4, 3); ctx.fillRect(30, 57, 4, 3); ctx.fillRect(39, 57, 4, 3);
    if (kind === "reactor-console") { ctx.strokeStyle = "#e59a45"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(32, 18, 9, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = "#ffc866"; ctx.beginPath(); ctx.arc(32, 18, 3, 0, Math.PI * 2); ctx.fill(); }
    if (kind === "transmission-console") { ctx.strokeStyle = "#70d9ca"; ctx.beginPath(); ctx.arc(32, 18, 8, -.9, -.25); ctx.stroke(); ctx.beginPath(); ctx.arc(32, 18, 13, -.9, -.25); ctx.stroke(); }
    if (kind === "airlock-console") { ctx.fillStyle = "#e46a56"; ctx.fillRect(29, 57, 7, 4); }
  } else if (["server-rack", "data-cabinet", "locker", "cabinet", "water-tank"].includes(kind)) {
    baseLegs(17, 47);
    drawBox(12, 14, 40, 74, panel, "rgba(180,200,180,.5)");
    ctx.fillStyle = "rgba(223,234,207,.2)"; ctx.fillRect(17, 20, 30, 2);
    for (let y = 28; y < 75; y += 11) {
      drawBox(17, y, 30, 7, "#132c2d", "rgba(140,174,164,.18)");
      ctx.fillStyle = accent; ctx.fillRect(20, y + 2, 4, 2);
      ctx.fillStyle = "#6db499"; ctx.fillRect(28, y + 2, 2, 2); ctx.fillRect(34, y + 2, 2, 2);
      ctx.fillStyle = "rgba(171,197,178,.4)"; ctx.fillRect(39, y + 3, 5, 1);
    }
    if (kind === "water-tank") { ctx.fillStyle = "rgba(92,191,173,.43)"; ctx.fillRect(18, 43, 28, 31); ctx.strokeStyle = "#68d2bd"; ctx.strokeRect(18, 43, 28, 31); }
  } else if (["crate", "supply-case", "record-stack", "barrel", "oil-drum", "pallet"].includes(kind)) {
    baseLegs(15, 49);
    drawBox(10, 48, 44, 30, kind === "record-stack" ? "#594b68" : kind === "supply-case" ? "#708277" : "#706348", "rgba(15,24,20,.8)");
    ctx.strokeStyle = "rgba(226,183,113,.54)"; ctx.lineWidth = 2;
    ctx.strokeRect(14, 52, 36, 22);
    ctx.beginPath(); ctx.moveTo(15, 53); ctx.lineTo(49, 73); ctx.moveTo(49, 53); ctx.lineTo(15, 73); ctx.stroke();
    ctx.fillStyle = accent; ctx.fillRect(29, 61, 6, 5);
    if (kind === "barrel" || kind === "oil-drum") { ctx.fillStyle = "#4c5550"; ctx.beginPath(); ctx.ellipse(32, 48, 17, 6, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(15, 49, 34, 25); ctx.fillStyle = "#767e70"; ctx.fillRect(15, 55, 34, 3); ctx.beginPath(); ctx.ellipse(32, 74, 17, 6, 0, 0, Math.PI * 2); ctx.fill(); }
    if (kind === "record-stack") { for (let i = 0; i < 5; i += 1) { ctx.fillStyle = ["#977464", "#576f70", "#9d956b"][i % 3]; ctx.fillRect(15 + (i % 2) * 4, 44 - i * 6, 30, 5); } }
  } else if (["signal-shard"].includes(kind)) {
    ctx.save(); ctx.shadowColor = accent; ctx.shadowBlur = 16 + variant % 8;
    ctx.fillStyle = "rgba(108,231,215,.28)";
    ctx.beginPath(); ctx.moveTo(32, 9); ctx.lineTo(48, 40); ctx.lineTo(35, 69); ctx.lineTo(15, 44); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#b9fff0"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "rgba(248,255,231,.86)"; ctx.beginPath(); ctx.moveTo(31, 19); ctx.lineTo(39, 41); ctx.lineTo(32, 59); ctx.lineTo(23, 42); ctx.closePath(); ctx.fill();
    ctx.restore();
  } else if (["bunk", "stretcher"].includes(kind)) {
    baseLegs(13, 51);
    drawBox(8, 49, 48, 23, kind === "stretcher" ? "#8e9786" : "#526b64", "rgba(205,216,187,.4)");
    drawBox(11, 43, 19, 9, "#b7b8a0", null);
    ctx.fillStyle = "#313f3d"; ctx.fillRect(11, 54, 42, 4);
    if (kind === "stretcher") { ctx.fillStyle = "#be5d50"; ctx.fillRect(29, 52, 4, 5); }
  } else if (["planter", "leaf-cluster", "vine"].includes(kind)) {
    drawBox(14, 67, 38, 17, "#453e2d", "rgba(214,181,103,.4)");
    ctx.fillStyle = "#30291e"; ctx.fillRect(16, 66, 34, 5);
    const r = mulberry32(variant * 355 + 123);
    for (let i = 0; i < 8; i += 1) {
      const x = 19 + r() * 26; const y = 29 + r() * 34;
      ctx.strokeStyle = i % 2 ? "#82ac69" : "#bfd18a"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(32, 69); ctx.quadraticCurveTo(x + 12, y + 18, x, y); ctx.stroke();
      ctx.fillStyle = i % 2 ? "#4f8757" : "#94b96d";
      ctx.beginPath(); ctx.ellipse(x, y, 6, 11, (r() - .5) * 1.1, 0, Math.PI * 2); ctx.fill();
    }
  } else if (["coil", "power-pylon", "antenna"].includes(kind)) {
    baseLegs(15, 49);
    const glow = kind === "power-pylon" ? "rgba(255,144,54,.7)" : "rgba(115,226,204,.67)";
    ctx.strokeStyle = steel; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(32, 26); ctx.lineTo(32, 78); ctx.stroke();
    for (let y = 35; y <= 65; y += 10) {
      ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(32, y, 17, 5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = glow; ctx.fillRect(29, y - 2, 6, 4);
    }
    if (kind === "antenna") { ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(32, 28, 12, Math.PI, 0); ctx.arc(32, 28, 19, Math.PI, 0); ctx.stroke(); }
    if (kind === "power-pylon") { ctx.fillStyle = "rgba(255,156,65,.17)"; ctx.beginPath(); ctx.arc(32, 47, 22, 0, Math.PI * 2); ctx.fill(); }
  } else if (["monitor", "med-cart", "tool-cart", "forklift", "desk", "chair", "seat", "telescope", "oxygen-reclaimer"].includes(kind)) {
    baseLegs(16, 48);
    drawBox(11, 51, 42, 18, panel, "rgba(168,193,177,.45)");
    screen(18, 27, 28, 24);
    ctx.fillStyle = accent; ctx.fillRect(17, 57, 3, 3); ctx.fillRect(42, 57, 3, 3);
    if (kind === "med-cart" || kind === "tool-cart") { ctx.fillStyle = "#222e2d"; ctx.beginPath(); ctx.arc(17, 76, 5, 0, Math.PI * 2); ctx.arc(47, 76, 5, 0, Math.PI * 2); ctx.fill(); }
    if (kind === "telescope") { ctx.strokeStyle = "#b5c2b0"; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(20, 31); ctx.lineTo(45, 20); ctx.stroke(); ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.strokeRect(39, 15, 12, 9); }
    if (kind === "chair" || kind === "seat") { drawBox(19, 49, 27, 15, "#51615b"); drawBox(18, 34, 29, 17, "#64766c"); }
    if (kind === "forklift") { ctx.fillStyle = "#dca84f"; ctx.fillRect(13, 48, 37, 21); ctx.fillRect(43, 39, 4, 39); ctx.fillRect(47, 74, 11, 3); }
    if (kind === "oxygen-reclaimer") { ctx.fillStyle = "#73c99d"; ctx.beginPath(); ctx.arc(32, 16, 8, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#eff2d0"; ctx.beginPath(); ctx.arc(32, 16, 3, 0, Math.PI * 2); ctx.fill(); }
  } else if (["pipe", "vent", "ladder", "cable-coil", "drip", "grow-lamp", "ceiling-light", "room-sign", "curtain", "cargo-net"].includes(kind)) {
    if (kind === "ceiling-light" || kind === "grow-lamp") {
      ctx.shadowColor = accent; ctx.shadowBlur = 10; ctx.fillStyle = accent; ctx.fillRect(17, 48, 30, 5); ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,221,153,.55)"; ctx.fillRect(20, 49, 24, 2);
      ctx.fillStyle = "#546b64"; ctx.fillRect(22, 40, 2, 9); ctx.fillRect(40, 40, 2, 9);
    } else if (kind === "room-sign") {
      drawBox(7, 43, 50, 20, "#1b3535", "rgba(231,183,103,.6)");
      ctx.fillStyle = accent; ctx.fillRect(14, 50, 29, 2); ctx.fillRect(14, 55, 19, 1);
    } else if (kind === "vent") {
      drawBox(12, 44, 40, 22, "#334b47", "rgba(181,197,172,.3)");
      ctx.fillStyle = "#101d1c"; for (let y = 48; y < 63; y += 4) ctx.fillRect(16, y, 32, 2);
    } else if (kind === "ladder") {
      ctx.strokeStyle = "#9a9a78"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(19, 12); ctx.lineTo(19, 90); ctx.moveTo(45, 12); ctx.lineTo(45, 90); ctx.stroke();
      ctx.lineWidth = 2; for (let y = 20; y < 87; y += 11) { ctx.beginPath(); ctx.moveTo(19, y); ctx.lineTo(45, y); ctx.stroke(); }
    } else if (kind === "pipe") {
      ctx.strokeStyle = "#71857b"; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(18, 14); ctx.lineTo(18, 65); ctx.quadraticCurveTo(18, 78, 34, 78); ctx.lineTo(50, 78); ctx.stroke();
      ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(19, 21); ctx.lineTo(19, 61); ctx.stroke();
    } else if (kind === "cable-coil") {
      ctx.strokeStyle = "#e0aa55"; ctx.lineWidth = 3; for (let i = 0; i < 4; i += 1) { ctx.beginPath(); ctx.ellipse(32, 64 - i * 4, 18 - i, 9 - i, 0, 0, Math.PI * 2); ctx.stroke(); }
      ctx.strokeStyle = "#182c2b"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(25, 35); ctx.bezierCurveTo(44, 20, 50, 44, 36, 51); ctx.stroke();
    } else if (kind === "curtain") {
      ctx.fillStyle = "rgba(152,190,175,.45)"; ctx.fillRect(8, 15, 48, 74);
      ctx.strokeStyle = "rgba(216,232,208,.4)"; ctx.lineWidth = 2; ctx.beginPath(); for (let x = 13; x < 56; x += 8) { ctx.moveTo(x, 18); ctx.lineTo(x - 3, 86); } ctx.stroke();
    } else if (kind === "cargo-net") {
      ctx.strokeStyle = "rgba(212,177,115,.6)"; ctx.lineWidth = 2; for (let y = 20; y < 80; y += 11) { ctx.beginPath(); ctx.moveTo(9, y); ctx.lineTo(55, y + 10); ctx.stroke(); } for (let x = 13; x < 57; x += 11) { ctx.beginPath(); ctx.moveTo(x, 17); ctx.lineTo(x - 6, 84); ctx.stroke(); }
    } else { ctx.fillStyle = "#79cebb"; ctx.beginPath(); ctx.ellipse(32, 63, 5, 11, 0, 0, Math.PI * 2); ctx.fill(); }
  } else {
    // Fallback object reads as a unique, compact equipment case.
    drawBox(14, 48, 36, 31, panel, "rgba(190,203,169,.4)");
    ctx.fillStyle = accent; ctx.fillRect(22, 58, 20, 2); ctx.fillRect(22, 64, 12, 2);
  }
  ctx.fillStyle = shadow; ctx.beginPath(); ctx.ellipse(32, 91, 19, 3, 0, 0, Math.PI * 2); ctx.fill();
  return canvas;
}

function textureIndex(x, y, world, width) {
  const ix = Math.floor(x); const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= world.width || iy >= world.height) return 0;
  return world.themeMap[iy * world.width + ix] % THEMES.length;
}

function texel(texture, u, v, light, dst, index) {
  const x = (Math.floor(u * TEX) & (TEX - 1));
  const y = (Math.floor(v * TEX) & (TEX - 1));
  const source = (y * TEX + x) * 4;
  const data = texture.pixels;
  dst[index] = clamp(data[source] * light);
  dst[index + 1] = clamp(data[source + 1] * light);
  dst[index + 2] = clamp(data[source + 2] * light);
  dst[index + 3] = 255;
}

export function createMaterials(seed) {
  const seedValue = Number.parseInt(String(seed), 16) >>> 0;
  const materials = THEMES.map((theme, index) => ({
    theme,
    wall: makeTexture(theme, "wall", seedValue + index * 13),
    floor: makeTexture(theme, "floor", seedValue + index * 29),
    ceiling: makeTexture(theme, "ceiling", seedValue + index * 47),
  }));
  const spriteCache = new Map();
  return {
    materials,
    sprite(kind, themeId, variant = 0) {
      const key = `${kind}:${themeId}:${variant % 19}`;
      if (!spriteCache.has(key)) spriteCache.set(key, makeSprite(kind, THEMES[themeId] ?? THEMES[0], variant));
      return spriteCache.get(key);
    },
  };
}

export class Raycaster {
  constructor(canvas, seed) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.internal = document.createElement("canvas");
    this.internal.width = DISPLAY_W;
    this.internal.height = DISPLAY_H;
    this.internalCtx = this.internal.getContext("2d", { alpha: false, willReadFrequently: false });
    this.image = this.internalCtx.createImageData(DISPLAY_W, DISPLAY_H);
    this.pixels = this.image.data;
    this.zBuffer = new Float32Array(DISPLAY_W);
    this.materials = createMaterials(seed);
    this.time = 0;
    this.staticRand = mulberry32((Number.parseInt(String(seed), 16) ^ 0x87ad3e21) >>> 0);
    this.dust = Array.from({ length: 58 }, () => ({ x: this.staticRand(), y: this.staticRand(), phase: this.staticRand() * Math.PI * 2, size: this.staticRand() > .84 ? 2 : 1 }));
  }

  setSeed(seed) {
    this.materials = createMaterials(seed);
    this.staticRand = mulberry32((Number.parseInt(String(seed), 16) ^ 0x87ad3e21) >>> 0);
    this.dust = Array.from({ length: 58 }, () => ({ x: this.staticRand(), y: this.staticRand(), phase: this.staticRand() * Math.PI * 2, size: this.staticRand() > .84 ? 2 : 1 }));
  }

  render(world, camera, state, dt = 0) {
    this.time += dt;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(1.35, window.devicePixelRatio || 1);
    const targetW = Math.floor(rect.width * dpr);
    const targetH = Math.floor(rect.height * dpr);
    const width = rect.width < 600 ? 280 : DISPLAY_W;
    const height = Math.max(150, Math.min(455, Math.round(width * rect.height / rect.width)));
    if (this.internal.height !== height || this.internal.width !== width) {
      this.internal.width = width;
      this.internal.height = height;
      this.zBuffer = new Float32Array(width);
      this.image = this.internalCtx.createImageData(width, height);
      this.pixels = this.image.data;
    }
    const focalLength = width / (2 * FOV_SCALE);
    const pixels = this.pixels;
    const horizon = Math.floor(height * (.49 + (camera.pitch ?? 0) * .14));
    pixels.fill(0);
    if (this.planeLighting?.length !== width) this.planeLighting = Float32Array.from({length: width}, (_, x) => Math.exp(-Math.abs(x / width - .5) * 2.4) * .12);
    const dirX = Math.cos(camera.angle);
    const dirY = Math.sin(camera.angle);
    const planeX = -dirY * FOV_SCALE;
    const planeY = dirX * FOV_SCALE;
    const rayLeftX = dirX - planeX;
    const rayLeftY = dirY - planeY;
    const rayRightX = dirX + planeX;
    const rayRightY = dirY + planeY;
    const cameraX = camera.x;
    const cameraY = camera.y;
    const flicker = 0.96 + Math.sin(this.time * 7.1) * 0.016 + Math.sin(this.time * 13.7 + 1.2) * 0.012;
    const lampPulse = 0.96 + Math.sin(this.time * 3.4) * .04;

    // DDA wall pass: one grid ray per screen column, with a per-column depth buffer.
    for (let x = 0; x < width; x += 1) {
      const cameraOffset = (2 * x) / width - 1;
      const rayDirX = dirX + planeX * cameraOffset;
      const rayDirY = dirY + planeY * cameraOffset;
      let mapX = Math.floor(cameraX);
      let mapY = Math.floor(cameraY);
      const deltaX = rayDirX === 0 ? 1e30 : Math.abs(1 / rayDirX);
      const deltaY = rayDirY === 0 ? 1e30 : Math.abs(1 / rayDirY);
      const stepX = rayDirX < 0 ? -1 : 1;
      const stepY = rayDirY < 0 ? -1 : 1;
      let sideX = (rayDirX < 0 ? cameraX - mapX : mapX + 1 - cameraX) * deltaX;
      let sideY = (rayDirY < 0 ? cameraY - mapY : mapY + 1 - cameraY) * deltaY;
      let side = 0;
      let hit = false;
      for (let step = 0; step < 128 && !hit; step += 1) {
        if (sideX < sideY) { sideX += deltaX; mapX += stepX; side = 0; }
        else { sideY += deltaY; mapY += stepY; side = 1; }
        if (mapX < 0 || mapY < 0 || mapX >= world.width || mapY >= world.height) { hit = true; mapX = Math.max(0, Math.min(world.width - 1, mapX)); mapY = Math.max(0, Math.min(world.height - 1, mapY)); }
        else hit = world.cells[mapY * world.width + mapX] !== 0;
      }
      let distance = side === 0 ? sideX - deltaX : sideY - deltaY;
      distance = Math.max(.12, Math.min(64, distance));
      this.zBuffer[x] = distance;
      const wallHeight = Math.min(height * 4, Math.floor(focalLength / distance));
      const drawStart = Math.max(0, horizon - Math.floor(wallHeight * .5));
      const drawEnd = Math.min(height - 1, horizon + Math.floor(wallHeight * .5));
      let wallX = side === 0 ? cameraY + distance * rayDirY : cameraX + distance * rayDirX;
      wallX -= Math.floor(wallX);
      let texX = Math.floor(wallX * TEX);
      if ((side === 0 && rayDirX > 0) || (side === 1 && rayDirY < 0)) texX = TEX - texX - 1;
      const themeId = textureIndex(mapX, mapY, world, width);
      const material = this.materials.materials[themeId];
      const theme = material.theme;
      const distanceLight = 1 / (1 + distance * .092);
      const sideLight = side ? .76 : 1;
      const flashlight = Math.exp(-Math.abs(cameraOffset) * 2.6) * .21 * lampPulse;
      const reactorAlarm = state.reactorOnline ? 0 : (theme.id === "reactor" ? .12 + Math.abs(Math.sin(this.time * 2.8)) * .12 : 0);
      const mainLight = Math.max(.12, theme.ambient * (state.reactorOnline ? 1 : .74) * flicker * distanceLight * sideLight + flashlight + reactorAlarm);
      for (let y = drawStart; y <= drawEnd; y += 1) {
        const fraction = (y - (horizon - wallHeight * .5)) / wallHeight;
        const v = Math.max(0, Math.min(.999, fraction));
        const dest = (y * width + x) * 4;
        texel(material.wall, (texX + .5) / TEX, v, mainLight, pixels, dest);
      }
      const seam = (x % 4 === 0) ? .55 : .9;
      for (let y = Math.max(0, drawStart - 1); y <= Math.min(height - 1, drawEnd + 1); y += 1) {
        const dest = (y * width + x) * 4;
        if (pixels[dest + 3] === 0) { pixels[dest] = 10; pixels[dest + 1] = 22; pixels[dest + 2] = 23; pixels[dest + 3] = 255; }
        if (y === drawStart || y === drawEnd) { pixels[dest] = clamp(pixels[dest] * seam); pixels[dest + 1] = clamp(pixels[dest + 1] * seam); pixels[dest + 2] = clamp(pixels[dest + 2] * seam); }
      }
    }

    // Scanline floor/ceiling casting. Texture coordinates are interpolated across each row.
    for (let y = 0; y < height; y += 1) {
      const floorSide = y > horizon;
      if (y === horizon) continue;
      const rowDistance = .5 * focalLength / Math.abs(y - horizon);
      if (rowDistance > 40) continue;
      const leftX = floorSide ? rayLeftX : rayLeftX;
      const leftY = floorSide ? rayLeftY : rayLeftY;
      const stepWorldX = rowDistance * (rayRightX - rayLeftX) / width;
      const stepWorldY = rowDistance * (rayRightY - rayLeftY) / width;
      let worldX = cameraX + rowDistance * leftX;
      let worldY = cameraY + rowDistance * leftY;
      const depthLight = 1 / (1 + rowDistance * (floorSide ? .083 : .102));
      for (let x = 0; x < width; x += 1) {
        if (rowDistance < this.zBuffer[x] + .06) {
          const cellX = Math.floor(worldX);
          const cellY = Math.floor(worldY);
          if (cellX >= 0 && cellY >= 0 && cellX < world.width && cellY < world.height) {
            const mapIndex = cellY * world.width + cellX;
            if (world.cells[mapIndex] === 0) {
              const themeId = world.themeMap[mapIndex] % THEMES.length;
              const material = this.materials.materials[themeId];
              const tex = floorSide ? material.floor : material.ceiling;
              const theme = material.theme;
              const focal = this.planeLighting[x];
              const light = Math.max(.11, theme.ambient * depthLight * (floorSide ? 1 : .78) * flicker + focal * lampPulse);
              const u = worldX - cellX;
              const v = worldY - cellY;
              texel(tex, u, v, light, pixels, (y * width + x) * 4);
            }
          }
        }
        worldX += stepWorldX;
        worldY += stepWorldY;
      }
    }

    this.internalCtx.putImageData(this.image, 0, 0);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) { this.canvas.width = targetW; this.canvas.height = targetH; }
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.internal, 0, 0, targetW, targetH);
    this.drawBillboards(world, camera, state, targetW, targetH, dpr);
    this.drawFirstPersonFrame(targetW, targetH, dpr, camera, state.exposure);
  }

  drawBillboards(world, camera, state, targetW, targetH, dpr) {
    const ctx = this.ctx;
    const focalPixels = targetW / (2 * FOV_SCALE);
    const horizon = targetH * (.49 + (camera.pitch ?? 0) * .14);
    const cameraDirX = Math.cos(camera.angle);
    const cameraDirY = Math.sin(camera.angle);
    const planeX = -cameraDirY * FOV_SCALE;
    const planeY = cameraDirX * FOV_SCALE;
    const determinant = 1 / (planeX * cameraDirY - cameraDirX * planeY);
    const projection = { camera, cosine: cameraDirX, sine: cameraDirY, focal: focalPixels, horizon,
      width: targetW, height: targetH, time: this.time, depthBuffer: this.zBuffer };
    drawClouds(ctx, state.clouds, projection, this.time);
    const sprites = [...world.props, ...world.interactives]
      .filter(item => item.role !== "fragment" || !state.recovered.has(item.roomKey))
      .map((item) => {
        const dx = item.x - camera.x;
        const dy = item.y - camera.y;
        const transformX = determinant * (cameraDirY * dx - cameraDirX * dy);
        const transformY = determinant * (-planeY * dx + planeX * dy);
        return { item, transformX, transformY, distance: Math.hypot(dx, dy) };
      })
      .filter((sprite) => sprite.transformY > .25 && sprite.transformY < 14 && Math.abs(sprite.transformX / sprite.transformY) < 1.9)
      .sort((a, b) => b.transformY - a.transformY);

    for (const sprite of sprites) {
      const { item, transformX, transformY } = sprite;
      const themeId = item.themeId ?? 0;
      const isTarget = item.roomKey === state.targetRoomKey && item.role === state.targetRole;
      const screenX = Math.floor((targetW / 2) * (1 + transformX / transformY));
      const height = Math.abs(Math.floor((focalPixels / transformY) * (SPRITE_HEIGHT[item.kind] ?? .72)));
      const width = Math.max(1, Math.floor((focalPixels / transformY) * (SPRITE_WIDTH[item.kind] ?? .72)));
      const bottom = horizon + focalPixels * .5 / transformY;
      const top = bottom - height;
      const startX = Math.max(0, screenX - Math.floor(width / 2));
      const endX = Math.min(targetW - 1, screenX + Math.floor(width / 2));
      if (item.interactive) {
        drawEquipment(ctx, item, projection, isTarget);
      } else {
        const image = this.materials.sprite(item.kind, themeId, item.fragmentIndex ?? 0);
        const spriteLeft = screenX - width / 2;
        const depthWidth = this.zBuffer.length;
        const first = Math.floor(startX / targetW * depthWidth);
        const through = Math.min(depthWidth, Math.ceil((endX + 1) / targetW * depthWidth));
        let left = -1;
        for (let column = first; column <= through; column++) {
          const visible = column < through && transformY < this.zBuffer[column];
          if (visible && left < 0) left = column;
          if (!visible && left >= 0) {
            const a = Math.max(startX, left / depthWidth * targetW);
            const b = Math.min(endX + 1, column / depthWidth * targetW);
            if (b > a) ctx.drawImage(image, (a - spriteLeft) / width * image.width, 0,
              (b - a) / width * image.width, image.height, a, top, b - a, height);
            left = -1;
          }
        }
      }
      const middle = Math.floor(screenX / targetW * this.zBuffer.length);
      const visibleLabel = middle >= 0 && middle < this.zBuffer.length && transformY < this.zBuffer[middle];
      if (isTarget && visibleLabel && sprite.distance < 8) {
        ctx.save();
        ctx.font = `bold ${Math.max(8, 9 * dpr)}px monospace`;
        ctx.textAlign = "center";
        ctx.fillStyle = "#ffe1a0";
        ctx.fillText(state.targetLabel, screenX, Math.max(16 * dpr, top - 6 * dpr));
        ctx.restore();
      } else if (visibleLabel && item.role === "fragment" && sprite.distance < 6) {
        ctx.save();
        ctx.font = `${Math.max(8, 9 * dpr)}px monospace`;
        ctx.textAlign = "center";
        ctx.fillStyle = `rgba(164,255,229,${Math.max(.2, 1 - sprite.distance * .09)})`;
        ctx.fillText(window.balaganText?.("SIGNAL ECHO") ?? "SIGNAL ECHO", screenX, Math.max(16 * dpr, top - 5 * dpr));
        ctx.restore();
      }
    }
  }

  drawFirstPersonFrame(targetW, targetH, dpr, camera, exposure) {
    const ctx = this.ctx;
    ctx.save();
    const cx = targetW * .5;
    const cy = targetH * (.5 + (camera.pitch ?? 0) * .13);
    const vignette = ctx.createRadialGradient(cx, cy, targetH * .06, cx, cy, targetH * .82);
    vignette.addColorStop(0, "rgba(4,13,15,0)");
    vignette.addColorStop(.64, "rgba(4,14,16,.06)");
    vignette.addColorStop(1, "rgba(2,9,11,.57)");
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, targetW, targetH);
    if (exposure > 0) {
      const gas = ctx.createRadialGradient(cx, cy, targetH * .11, cx, cy, Math.hypot(targetW, targetH) * .48);
      gas.addColorStop(0, "rgba(221,82,105,0)");
      gas.addColorStop(1, `rgba(221,82,105,${Math.min(.62, exposure * .39)})`);
      ctx.fillStyle = gas;
      ctx.fillRect(0, 0, targetW, targetH);
    }

    // Small analog helmet reticle and a glancing flashlight housing make the camera feel embodied.
    ctx.strokeStyle = "rgba(199,228,211,.5)"; ctx.lineWidth = 1 * dpr;
    ctx.beginPath(); ctx.moveTo(cx - 7 * dpr, cy); ctx.lineTo(cx - 3 * dpr, cy); ctx.moveTo(cx + 3 * dpr, cy); ctx.lineTo(cx + 7 * dpr, cy); ctx.moveTo(cx, cy - 7 * dpr); ctx.lineTo(cx, cy - 3 * dpr); ctx.moveTo(cx, cy + 3 * dpr); ctx.lineTo(cx, cy + 7 * dpr); ctx.stroke();
    ctx.fillStyle = "rgba(230,181,101,.72)"; ctx.fillRect(cx - .7 * dpr, cy - .7 * dpr, 1.4 * dpr, 1.4 * dpr);

    const bob = Math.sin(this.time * 2.4) * 1.7 * dpr;
    const handGrad = ctx.createLinearGradient(targetW * .78, targetH * .76, targetW * .95, targetH);
    handGrad.addColorStop(0, "rgba(78,91,77,.02)"); handGrad.addColorStop(.68, "rgba(30,44,41,.82)"); handGrad.addColorStop(1, "rgba(9,20,21,.96)");
    ctx.fillStyle = handGrad;
    ctx.beginPath(); ctx.moveTo(targetW * .8, targetH); ctx.lineTo(targetW * .85, targetH * .84 + bob); ctx.lineTo(targetW * .9, targetH * .8 + bob); ctx.lineTo(targetW, targetH * .85); ctx.lineTo(targetW, targetH); ctx.fill();
    ctx.fillStyle = "#bb955e"; ctx.fillRect(targetW * .89, targetH * .83 + bob, targetW * .04, targetH * .032);
    ctx.fillStyle = "rgba(255,188,95,.45)"; ctx.fillRect(targetW * .897, targetH * .836 + bob, targetW * .027, targetH * .011);

    // Suspended dust glints only near the beam; positions are seeded so a shared seed is reproducible.
    for (const fleck of this.dust) {
      const x = (fleck.x * targetW + Math.sin(this.time * .31 + fleck.phase) * 6 * dpr) % targetW;
      const y = (fleck.y * targetH + Math.sin(this.time * .22 + fleck.phase) * 4 * dpr) % targetH;
      const beam = Math.exp(-Math.abs(x / targetW - .53) * 10);
      if (beam < .33) continue;
      ctx.fillStyle = `rgba(198,226,192,${beam * (.15 + .14 * Math.sin(this.time + fleck.phase))})`;
      ctx.fillRect(x, y, fleck.size * dpr, fleck.size * dpr);
    }
    ctx.restore();
  }
}

export function describeView(world, x, y) {
  const cell = getCell(world, x, y);
  if (!cell?.room) return { label: "SEALED PASSAGE", theme: THEMES[0] };
  return { label: cell.room.label, theme: THEMES[cell.themeId] ?? THEMES[0], room: cell.room };
}
