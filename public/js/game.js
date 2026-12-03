import { findPath } from "./world.js";
import { getCell, THEMES } from "./raycast-world.js";
import { INPUT, newSimulation, nearestInteraction, stepSimulation, STEP_SECONDS, RULES_VERSION } from "./simulation.js?v=3";
import { Raycaster, describeView } from "./raycast.js";

const $ = (selector) => document.querySelector(selector);
const canvas = $("#station");
const overlay = $("#screen-overlay");
const overlayTitle = $("#overlay-title");
const overlayCopy = $("#overlay-copy");
const overlayAction = $("#overlay-action");
const interactPrompt = $("#interact-prompt");
const promptText = $("#prompt-text");
const toastNode = $("#toast");
const miniMap = $("#mini-map");
const radar = $("#radar-map");
const FRAGMENTS = [
  "The map isn't losing rooms. It's choosing which ones we remember.",
  "I rerouted life support into comms. The signal answered in my own voice.",
  "If the core is still listening, don't send our coordinates. Send the names.",
  "There is a second station in the reflection on the observation glass.",
  "The last crew left the lights on for whoever came after us.",
  "We heard the ship before it arrived. Three knocks from inside the hull.",
  "The air tastes like copper. I think the ventilation is learning us.",
  "One relay, three fragments, and then the door opened by itself.",
  "I left this message in the room that didn't exist yesterday.",
];
const keys = new Set();
const touchKeys = new Set();
let station;
let renderWorld;
let game;
let raycaster;
let lastFrame = performance.now();
let lastHud = 0;
let lastRender = 0;
let elapsedSteps = 0;
let toastTimer;
let lookPointer;
let lastPointerX = 0;
let lastPointerY = 0;
let lookTurn = 0;
let lookPitch = 0;
let interactNext = false;
let session = null;
let memberReady = Promise.resolve();
let preparing = false;
let practiceWins = 0;
let lastActivity = 0;
let lastBeat = 0;
let idleTimeout = false;
let trace = [];
let previousCamera;
let chosenSeed = new URLSearchParams(location.search).get("seed");
let settlementError = null;

async function api(path, body) {
  const response = await fetch("/api/" + path, {
    cache: "no-store",
    ...(body === undefined ? {} : {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)}),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || "Connection unavailable"), data, { status: response.status });
  return data;
}

const localized = (key, values = {}) => window.balaganText?.(key, values)
  ?? key.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);

function showMember() {
  const text = $("#reward-progress");
  const signedIn = Boolean(session?.member);
  $("#member-action").hidden = signedIn;
  $("#head-wallet").hidden = !signedIn;
  if (chosenSeed) text.textContent = localized("Shared station · practice run");
  else if (signedIn) {
    const daily = localized("Daily rewards: {earned} / 20 tokens", { earned: session.dailyEarned ?? 0 });
    if (session.feeDue) {
      text.textContent = `${localized("Timed out · 5 tokens to re-enter")} · ${daily}`;
      if (game?.mode === "briefing") overlayAction.textContent = localized("Re-enter · 5 tokens");
    } else text.textContent = `${daily} · ${localized("Streak: {streak} / 5 consecutive clears", { streak: session.streak })}`;
  } else if (practiceWins % 5) text.textContent = localized("Practice streak · {streak} / 5 clears", { streak: practiceWins % 5 });
  else text.textContent = localized("Free to play · 5 tokens per 5 consecutive clears · max 20 tokens per UTC+3 day");
}

async function refreshMember() {
  try { session = await api("member"); } catch { session = null; }
  showMember();
}

function recordInput(input, turn) {
  const last = trace[trace.length - 1];
  if (!(input & INPUT.use) && last && last[1] === input && last[2] === turn) last[0]++;
  else trace.push([1, input, turn]);
}

async function settleRound(current, runTrace) {
  if (!current.roundId || current.settling) return;
  current.settling = true;
  settlementError = null;
  $("#retry-credit").hidden = true;
  $("#result-credit").textContent = "Checking round and wallet…";
  try {
    const result = await api("round/finish", { id: current.roundId, trace: runTrace });
    if (session) { session.streak = result.streak; session.dailyEarned = result.dailyEarned ?? session.dailyEarned; session.feeDue = false; }
    showMember();
    if (game !== current) return;
    $("#result-credit").textContent = result.awarded ? localized("+5 Balagan tokens · five rounds cleared")
      : result.capped ? localized("Daily limit reached · clears still count")
        : result.won ? localized("Streak: {streak} / 5 consecutive clears", { streak: result.streak })
          : localized("Streak reset · 0 / 5 consecutive clears");
  } catch (error) {
    if (game !== current) return;
    if (session && error.feeDue) { session.streak = 0; session.feeDue = true; showMember(); }
    settlementError = () => settleRound(current, runTrace);
    $("#result-credit").textContent = "Wallet check interrupted.";
    $("#retry-credit").hidden = false;
  } finally {
    current.settling = false;
  }
}

function freshSeed() {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  return String(random[0]);
}

function setWorld(seed, announce = false, difficulty = 1) {
  const safeSeed = String(seed || freshSeed()).trim().slice(0, 48) || freshSeed();
  game = newSimulation(safeSeed, difficulty);
  station = game.station;
  renderWorld = game.world;
  elapsedSteps = 0;
  previousCamera = { ...game.camera };
  lookTurn = 0;
  lookPitch = 0;
  trace = [];
  idleTimeout = false;
  interactNext = false;
  settlementError = null;
  $("#retry-credit").hidden = true;
  $("#result-credit").textContent = "";
  $("#log-count").textContent = "0 / 3";
  if (raycaster) raycaster.setSeed(station.seedHash);
  else raycaster = new Raycaster(canvas, station.seedHash);
  $("#seed-code").textContent = station.seedHash;
  $("#run-state").textContent = "SIGNAL LOST";
  $("#live-dot").classList.remove("live");
  $("#view-label").textContent = "HELMET CAMERA / PASSIVE SCAN";
  $("#shift-status").textContent = game.shiftStatus;
  $("#sector-readout").textContent = `${station.roomCount} CHAMBERS`;
  $("#room-name").textContent = "ENTRY AIRLOCK";
  $("#pause-button").disabled = true;
  $("#new-seed").hidden = false;
  overlay.hidden = false;
  overlayTitle.innerHTML = "Air <em>Death</em>";
  overlayCopy.textContent = "Inside a shifting station, the air is running out. Follow the gold route to the reactor, then recover the crew’s last transmission.";
  overlayAction.innerHTML = "<span>Enter the station</span><b aria-hidden=\"true\">↗</b>";
  $("#log-entries").innerHTML = '<p class="empty-log">No recovered fragments. Listen to the rooms.</p>';
  showMember();
  updateHud(true);
  if (announce) showToast(`NEW STATION / SEED ${station.seedHash}`);
}

function cameraState() {
  const t = Math.max(0, Math.min(1, elapsedSteps / STEP_SECONDS));
  const now = game.camera;
  return {
    x: previousCamera.x + (now.x - previousCamera.x) * t,
    y: previousCamera.y + (now.y - previousCamera.y) * t,
    angle: now.angle + lookTurn * .001,
    pitch: lookPitch,
  };
}

async function startRun() {
  if (game.mode === "paused") return resumeRun();
  if (game.mode !== "briefing" || preparing) return;
  preparing = true;
  const source = game;
  overlayAction.disabled = true;
  $("#new-seed").disabled = true;
  try {
    await memberReady;
    if (session?.member && !chosenSeed) {
      source.attemptId ??= crypto.randomUUID();
      const round = await api("round/start", { clientId: source.attemptId, rules: RULES_VERSION, confirmFee: Boolean(session.feeDue) });
      if (game !== source) return;
      setWorld(round.seed, false, round.difficulty);
      game.roundId = round.id;
      session.streak = round.streak;
      session.feeDue = false;
      showMember();
    } else if (!chosenSeed && practiceWins % 5) {
      setWorld(source.seed, false, practiceWins % 5 + 1);
    }
    lastActivity = Date.now();
    lastBeat = lastActivity;
    game.mode = "playing";
    overlay.hidden = true;
    $("#pause-button").disabled = false;
    $("#canvas-shell").dataset.playing = "true";
    $("#run-state").textContent = "SECTOR LIVE";
    $("#live-dot").classList.add("live");
    $("#view-label").textContent = "HELMET CAMERA / LIVE";
    showToast(game.difficulty >= 4 ? `STATION ${game.difficulty} / TRACKING CLOUD POSSIBLE`
      : game.difficulty === 3 ? "STATION 3 / CLOUDS SWEEP JUNCTIONS" : "FOLLOW GOLD ROUTE TO REACTOR");
    updateHud(true);
  } catch (error) {
    if (session && error.feeDue) {
      session.feeDue = true;
      session.streak = 0;
      showMember();
    }
    showToast(error.status === 402 && error.feeDue ? error.message : "Could not start a scored round. Try again.");
  } finally {
    overlayAction.disabled = false;
    $("#new-seed").disabled = false;
    preparing = false;
  }
}

function pauseRun() {
  if (game.mode !== "playing") return;
  game.mode = "paused";
  keys.clear();
  touchKeys.clear();
  elapsedSteps = 0;
  $("#canvas-shell").dataset.playing = "false";
  if (document.pointerLockElement) document.exitPointerLock?.();
  overlay.hidden = false;
  overlayTitle.innerHTML = "Hold your<br /><em>breath.</em>";
  overlayCopy.textContent = "The station holds still. Oxygen and system shifts pause until you move again.";
  overlayAction.innerHTML = "<span>Resume expedition</span><b aria-hidden=\"true\">↗</b>";
  $("#new-seed").hidden = true;
  $("#pause-button").innerHTML = "Resume";
  $("#view-label").textContent = "SYSTEMS HELD / PAUSED";
}

function resumeRun() {
  if (lastActivity && Date.now() - lastActivity >= 120_000) { expireRun(); return; }
  if (game.mode !== "paused") return;
  game.mode = "playing";
  $("#canvas-shell").dataset.playing = "true";
  overlay.hidden = true;
  $("#pause-button").innerHTML = "Pause <kbd>P</kbd>";
  $("#run-state").textContent = "SECTOR LIVE";
  $("#live-dot").classList.add("live");
  $("#view-label").textContent = "HELMET CAMERA / LIVE";
}

function expireRun() {
  if (idleTimeout || !["paused","playing"].includes(game.mode)) return;
  idleTimeout = true;
  lastActivity = 0;
  if (game.roundId && session) {
    session.feeDue = true;
    session.streak = 0;
  }
  practiceWins = 0;
  endRun(false);
  overlayTitle.textContent = "Station timed out.";
  overlayCopy.textContent = game.roundId ? "Two minutes of inactivity reset your streak. Your next scored station costs 5 tokens." : "Two minutes of inactivity reset your practice streak.";
}

function endRun(won) {
  game.mode = won ? "won" : "lost";
  $("#canvas-shell").dataset.playing = "false";
  if (document.pointerLockElement) document.exitPointerLock?.();
  $("#pause-button").disabled = true;
  $("#live-dot").classList.remove("live");
  if (won) {
    $("#run-state").textContent = "SIGNAL TRANSMITTED";
    $("#view-label").textContent = "CARRIER RESTORED";
    overlayTitle.innerHTML = "The signal<br /><em>got out.</em>";
    overlayCopy.textContent = `You sent all three fragments out into the dark. Station ${station.seedHash} is ready for another visit.`;
    overlayAction.innerHTML = "<span>Find another station</span><b aria-hidden=\"true\">↗</b>";
    showToast("TRANSMISSION SENT / RECOVERY COMPLETE");
  } else {
    $("#run-state").textContent = "SUIT PRESSURE LOST";
    $("#view-label").textContent = "SIGNAL ENDS HERE";
    overlayTitle.innerHTML = "No more<br /><em>air.</em>";
    overlayCopy.textContent = `The station kept the signal. ${game.recovered.size} of 3 fragments survived. Take a different route next time.`;
    overlayAction.innerHTML = "<span>Try a new station</span><b aria-hidden=\"true\">↗</b>";
    showToast("SUIT PRESSURE CRITICAL / RUN ENDED");
  }
  $("#new-seed").hidden = true;
  overlay.hidden = false;
  updateHud(true);
  if (game.roundId && !idleTimeout) {
    void settleRound(game, trace);
  } else if (!chosenSeed && !session?.member) {
    practiceWins = won ? practiceWins + 1 : 0;
    showMember();
  }
}

function activeRoom() {
  return getCell(renderWorld, game.camera.x, game.camera.y)?.room ?? null;
}

function currentObjectiveTarget() {
  if (!game.powerRestored) return { key: station.generatorKey, role: "reactor", label: "REACTOR CONTROL" };
  if (!game.commsRouted) return { key: station.relayKey, role: "relay", label: "SIGNAL RELAY" };
  const fragmentIndex = station.fragmentKeys.findIndex((key) => !game.recovered.has(key));
  if (fragmentIndex >= 0) return { key: station.fragmentKeys[fragmentIndex], role: "fragment", label: `SIGNAL FRAGMENT ${fragmentIndex + 1}` };
  return { key: station.coreKey, role: "comms", label: "COMMUNICATIONS CORE" };
}

function navigationRoute() {
  const target = currentObjectiveTarget();
  const current = activeRoom()?.key ?? game.currentRoomKey ?? station.startKey;
  const path = findPath(current, target.key, game.activeEdges);
  return { ...target, current, path, steps: Math.max(0, path.length - 1) };
}

function routeEdgeKey(a, b) {
  return [a, b].sort().join("::");
}

function promptFor(item) {
  if (!item) return "";
  switch (item.role) {
    case "reactor": return game.powerRestored ? "REACTOR ONLINE" : "RESTORE REACTOR CONTROL";
    case "relay": return game.commsRouted ? "SIGNAL RELAY ROUTED" : game.powerRestored ? "REROUTE THE SIGNAL" : "REACTOR POWER REQUIRED";
    case "life-support": return game.lifeSupportUsed ? "RECLAIMER EMPTY" : game.powerRestored ? "REFILL OXYGEN / ONE USE" : "LIFE SUPPORT UNPOWERED";
    case "comms": return game.commsRouted && game.recovered.size === 3 ? "TRANSMIT / ESCAPE" : "COMMUNICATIONS CORE LOCKED";
    case "airlock": return "ENTRY AIRLOCK / RETURN MARKER";
    case "fragment": return game.recovered.has(item.roomKey) ? "FRAGMENT RECOVERED" : "RECOVER SIGNAL FRAGMENT";
    default: return "INSPECT";
  }
}

function interact() {
  if (game.mode === "playing") interactNext = true;
}

function addLog(message) {
  const container = $("#log-entries");
  if (game.recovered.size === 1) container.replaceChildren();
  const entry = document.createElement("p");
  entry.textContent = message;
  container.prepend(entry);
  while (container.children.length > 3) container.lastElementChild.remove();
  $("#log-count").textContent = `${game.recovered.size} / 3`;
}

function updateHud(force = false) {
  if (!force && performance.now() - lastHud < 170) return;
  lastHud = performance.now();
  const oxygen = Math.max(0, Math.ceil(game.oxygen));
  $("#oxygen-number").textContent = `${oxygen}%`;
  $("#oxygen-copy").textContent = oxygen < 18 ? "CRITICAL" : oxygen < 42 ? "DEPLETING" : "STABLE";
  $("#oxygen-copy").classList.toggle("low", oxygen < 25);
  $("#oxygen-number").classList.toggle("low", oxygen < 25);
  $("#oxygen-meter").style.width = `${oxygen}%`;
  $("#oxygen-meter-panel").style.width = `${oxygen}%`;
  $("#oxygen-meter").classList.toggle("low", oxygen < 22);
  $("#power-state").textContent = game.powerRestored ? "ONLINE" : "OFFLINE";
  $("#power-light").classList.toggle("on", game.powerRestored);
  $("#power-caption").textContent = game.powerRestored ? "MAIN BUS / LIFE SUPPORT" : "RESTORE AT REACTOR CONTROL";
  $("#relay-state").textContent = game.commsRouted ? "ROUTED" : "UNROUTED";
  $("#relay-light").classList.toggle("on", game.commsRouted);
  $("#relay-caption").textContent = game.commsRouted ? "CARRIER LOCKED / SIGNAL LIVE" : "FOLLOW THE SIGNAL TRACE";
  $("#shift-count").textContent = game.shiftCount ? String(game.shiftCount).padStart(2, "0") : "NONE";
  $("#shift-light").classList.toggle("warning", Boolean(game.shift));
  if (!game.shift) $("#shift-caption").textContent = game.mode === "briefing" ? "FIRST WINDOW / 00:30" : `NEXT SHIFT / 00:${String(Math.max(0, Math.ceil(game.nextShift - game.elapsed))).padStart(2, "0")}`;
  else $("#shift-caption").textContent = "PASSAGE NETWORK IN FLUX";
  $("#fragment-count").textContent = `${game.recovered.size} / 3`;
  $("#map-count").textContent = `${game.visited.size} / ${station.roomCount} ROOMS`;
  const route = navigationRoute();
  $("#navigation-text").textContent = route.steps
    ? `ROUTE TO ${route.label} / ${route.steps} ROOMS · GOLD TRACE ON SCANNER`
    : `IN ${route.label} / LOOK FOR THE GLOWING CONSOLE`;
  $("#scanner-target").textContent = `TO ${route.label}`;
  const objectives = { reactor: game.powerRestored, relay: game.commsRouted, fragments: game.recovered.size === 3, core: game.mode === "won" };
  for (const [key, complete] of Object.entries(objectives)) $(`[data-objective="${key}"]`)?.classList.toggle("complete", complete);
  const minutes = Math.floor(game.elapsed / 60).toString().padStart(2, "0");
  const seconds = Math.floor(game.elapsed % 60).toString().padStart(2, "0");
  $("#clock-readout").textContent = `${minutes}:${seconds}`;
  $("#signal-text").textContent = game.commsRouted ? "CARRIER LOCKED" : "SIGNAL WEAK";
  $("#signal-bars").classList.toggle("active", game.commsRouted);
  const view = describeView(renderWorld, game.camera.x, game.camera.y);
  $("#room-name").textContent = view.room ? `${view.room.label} / ${view.theme.label}` : "SEALED PASSAGE";
  const target = game.mode === "playing" ? nearestInteraction(game) : null;
  interactPrompt.hidden = !target;
  if (target) promptText.textContent = promptFor(target);
  $("#shift-status").textContent = game.shiftStatus;
  const danger = $("#air-warning");
  const tracking = game.clouds.some(cloud => cloud.following);
  danger.hidden = game.mode !== "playing" || (!tracking && game.exposure <= .015);
  danger.textContent = tracking ? "CLOUD TRACKING YOU · BREAK SIGHT"
    : game.exposure > .75 ? "HEAVY LEAK · LEAVE THE CLOUD" : "AIR LEAK · OXYGEN FALLING";
  const objective = route.steps > 0 ? renderWorld.rooms[renderWorld.roomIndex.get(route.path[1])]
    : renderWorld.interactives.find(item => item.roomKey === route.key && item.role === route.role);
  if (objective) {
    const goalX = objective.centerX ?? objective.x;
    const goalY = objective.centerY ?? objective.y;
    const bearing = Math.atan2(goalY - game.camera.y, goalX - game.camera.x) - game.camera.angle;
    const degrees = Math.atan2(Math.sin(bearing), Math.cos(bearing)) * 180 / Math.PI;
    $("#bearing-arrow").style.transform = `rotate(${degrees}deg)`;
    $("#bearing-line").textContent = Math.abs(degrees) <= 24 ? "AHEAD" : Math.abs(degrees) > 154 ? "BEHIND" : degrees < 0 ? "TURN LEFT" : "TURN RIGHT";
  }
  drawMap(miniMap);
  drawMap(radar);
}

function drawMap(element) {
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.floor(rect.width * dpr);
  const height = Math.floor(rect.height * dpr);
  if (element.width !== width || element.height !== height) { element.width = width; element.height = height; }
  const miniContext = element.getContext("2d");
  miniContext.setTransform(dpr, 0, 0, dpr, 0, 0);
  miniContext.clearRect(0, 0, rect.width, rect.height);
  miniContext.fillStyle = "#061719";
  miniContext.fillRect(0, 0, rect.width, rect.height);
  const cols = station.columns; const rows = station.rows;
  const margin = element === radar ? 7 : 12;
  const cellW = (rect.width - margin * 2) / cols;
  const cellH = (rect.height - margin * 2) / rows;
  const route = navigationRoute();
  const routeRooms = new Set(route.path);
  const routeEdges = new Set(route.path.slice(1).map((key, index) => routeEdgeKey(route.path[index], key)));
  const visible = new Set(game.visited);
  for (const key of route.path) visible.add(key);
  for (const key of game.visited) {
    const room = renderWorld.rooms[renderWorld.roomIndex.get(key)];
    if (room) for (const edge of game.activeEdges) {
      if (edge.a === key) visible.add(edge.b);
      if (edge.b === key) visible.add(edge.a);
    }
  }
  miniContext.lineWidth = 2;
  for (const edge of game.activeEdges) {
    if (!visible.has(edge.a) && !visible.has(edge.b)) continue;
    const a = station.rooms.find((room) => room.key === edge.a);
    const b = station.rooms.find((room) => room.key === edge.b);
    const ax = margin + (a.col + .5) * cellW; const ay = margin + (a.row + .5) * cellH;
    const bx = margin + (b.col + .5) * cellW; const by = margin + (b.row + .5) * cellH;
    const followsRoute = routeEdges.has(routeEdgeKey(edge.a, edge.b));
    miniContext.lineWidth = followsRoute ? 3 : 2;
    miniContext.strokeStyle = followsRoute ? "#e5a64a" : game.shift ? "#a46b49" : "#35605d";
    miniContext.beginPath(); miniContext.moveTo(ax, ay); miniContext.lineTo(bx, by); miniContext.stroke();
  }
  for (const room of station.rooms) {
    if (!visible.has(room.key)) continue;
    const x = margin + (room.col + .5) * cellW; const y = margin + (room.row + .5) * cellH;
    const theme = THEMES[renderWorld.themeForRoom(room.key)];
    miniContext.fillStyle = room.key === route.key ? "#f5cd79" : game.visited.has(room.key) ? `rgb(${Math.round(theme.light[0] * .66)},${Math.round(theme.light[1] * .66)},${Math.round(theme.light[2] * .66)})` : routeRooms.has(room.key) ? "#9b7745" : "#173a3d";
    miniContext.fillRect(x - 3, y - 2.4, 6, 4.8);
    if (room.key === route.key) {
      miniContext.strokeStyle = "#fff0c2";
      miniContext.lineWidth = 1;
      miniContext.strokeRect(x - 4.5, y - 4, 9, 8);
    }
    if (room.key === station.coreKey) { miniContext.fillStyle = "#e5a64a"; miniContext.fillRect(x - 2, y - 1.4, 4, 2.8); }
  }
  const columnSpan = renderWorld.width - 2;
  const rowSpan = renderWorld.height - 2;
  const mapX = x => margin + (x - 1) * (rect.width - 2 * margin) / columnSpan;
  const mapY = y => margin + (y - 1) * (rect.height - 2 * margin) / rowSpan;
  for (const cloud of game.clouds) {
    if (Math.hypot(cloud.x - game.camera.x, cloud.y - game.camera.y) > 15) continue;
    miniContext.strokeStyle = cloud.following ? "#ff664f" : "#eb989a";
    miniContext.lineWidth = cloud.following ? 2 : 1;
    miniContext.beginPath();
    miniContext.arc(mapX(cloud.x), mapY(cloud.y), (element === radar ? 2.3 : 3.5) + (cloud.following ? 2 : 0), 0, Math.PI * 2);
    miniContext.stroke();
  }
  const pointX = mapX(game.camera.x);
  const pointY = mapY(game.camera.y);
  miniContext.save();
  miniContext.translate(pointX, pointY);
  const scaleX = (rect.width - 2 * margin) / columnSpan;
  const scaleY = (rect.height - 2 * margin) / rowSpan;
  miniContext.rotate(Math.atan2(Math.sin(game.camera.angle) * scaleY, Math.cos(game.camera.angle) * scaleX));
  miniContext.fillStyle = "#e5ffff";
  miniContext.strokeStyle = "#032124";
  miniContext.lineWidth = 1.4;
  miniContext.beginPath();
  miniContext.moveTo(7, 0); miniContext.lineTo(-4, -4); miniContext.lineTo(-2, 0); miniContext.lineTo(-4, 4);
  miniContext.closePath(); miniContext.fill(); miniContext.stroke();
  miniContext.restore();
  miniContext.fillStyle = "#bfdbd9";
  miniContext.font = "bold 8px monospace";
  miniContext.fillText("N ↑", 4, 9);

}

function showToast(text) {
  toastNode.textContent = text;
  toastNode.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastNode.classList.remove("show"), 2600);
}

async function generateRun() {
  if (preparing || game.settling) return;
  chosenSeed = null;
  const url = new URL(window.location.href);
  url.searchParams.delete("seed");
  history.replaceState({}, "", url);
  setWorld(freshSeed(), true);
}

async function copySeed() {
  const url = new URL(window.location.href);
  url.searchParams.set("seed", game.seed);
  try {
    await navigator.clipboard.writeText(url.toString());
    showToast(`SEED LINK COPIED / ${station.seedHash}`);
  } catch {
    showToast(`SEED ${game.seed} / SHARE THE ADDRESS BAR`);
  }
}

function toggleScanner() {
  const expanded = $("#scanner-panel").classList.toggle("scanner-expanded");
  $("#canvas-shell").classList.toggle("scanner-open", expanded);
  drawMap(radar);
  $("#scanner-toggle").setAttribute("aria-expanded", String(expanded));
  $("#scanner-instruction").textContent = expanded ? "M / COLLAPSE ROUTE" : "M / EXPAND ROUTE";
}

function onKeyDown(event) {
  if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement) {
    if (event.key === "Enter" || event.key === " ") return;
  }
  const key = event.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) { keys.add(key); return; }
  if (event.repeat) return;
  if (key === "e" || key === "enter") {
    if (game.mode === "briefing") startRun();
    else if (game.mode === "paused") resumeRun();
    else if (game.mode === "playing") interact();
    else generateRun();
  } else if (key === "p" || key === "escape") {
    if (game.mode === "playing") pauseRun();
    else if (game.mode === "paused") resumeRun();
  } else if (key === "m") {
    toggleScanner();
  }
}

function frame(now) {
  if (lastActivity && Date.now() - lastActivity >= 120_000) expireRun();
  const dt = Math.min(.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (game.mode === "playing") {
    elapsedSteps += dt;
    while (elapsedSteps >= STEP_SECONDS && game.mode === "playing") {
      elapsedSteps -= STEP_SECONDS;
      const pressed = key => keys.has(key) || touchKeys.has(key);
      const input = (pressed("w") || pressed("arrowup") ? INPUT.forward : 0)
        | (pressed("s") || pressed("arrowdown") ? INPUT.backward : 0)
        | (pressed("a") ? INPUT.left : 0) | (pressed("d") ? INPUT.right : 0)
        | (pressed("arrowleft") ? INPUT.turnLeft : 0) | (pressed("arrowright") ? INPUT.turnRight : 0)
        | (interactNext ? INPUT.use : 0);
      interactNext = false;
      const turn = Math.max(-600, Math.min(600, Math.round(lookTurn)));
      lookTurn -= turn;
      previousCamera = { ...game.camera };
      if (game.roundId) recordInput(input, turn);
      const event = stepSimulation(game, input, turn);
      renderWorld = game.world;
      const moved = Math.hypot(game.camera.x - previousCamera.x, game.camera.y - previousCamera.y) > .005;
      if (moved || (input & INPUT.use)) {
        lastActivity = Date.now();
        if (game.roundId && lastActivity - lastBeat >= 12_000) {
          lastBeat = lastActivity;
          void api("round/activity", {id:game.roundId}).catch(error => {
            if (error.status === 409 && error.feeDue) expireRun();
          });
        }
      }
      if (event?.fragment !== undefined) addLog(FRAGMENTS[event.fragment % FRAGMENTS.length]);
      if (event?.message) showToast(event.message);
      if (game.mode === "won" || game.mode === "lost") endRun(game.mode === "won");
    }
    updateHud();
  }
  const interval = game.mode === "playing" ? 0 : 85;
  if (now - lastRender >= interval) {
    lastRender = now;
    const target = currentObjectiveTarget();
    raycaster.render(renderWorld, cameraState(), {
      reactorOnline: game.powerRestored, recovered: game.recovered, clouds: game.clouds,
      exposure: game.exposure, targetRoomKey: target.key, targetRole: target.role, targetLabel: target.label
    }, dt);
  }
  requestAnimationFrame(frame);
}

function setupLook() {
  canvas.addEventListener("click", (event) => {
    if (game.mode !== "playing" || event.pointerType === "touch" || !matchMedia("(pointer: fine)").matches) return;
    if (canvas.requestPointerLock && document.pointerLockElement !== canvas) {
      try { canvas.requestPointerLock()?.catch(() => {}); } catch { /* Drag look remains available. */ }
    }
  });
  document.addEventListener("pointerlockchange", () => {
    const locked = document.pointerLockElement === canvas;
    $("#look-hint").textContent = locked ? "MOUSE LOOK / ESC TO RELEASE" : "CLICK OR DRAG TO LOOK";
    $("#canvas-shell").classList.toggle("mouse-locked", locked);
  });
  document.addEventListener("mousemove", (event) => {
    if (game.mode !== "playing" || document.pointerLockElement !== canvas) return;
    lookTurn += event.movementX * 2.6;
    lookPitch = Math.max(-.65, Math.min(.65, lookPitch - event.movementY * .0015));
  });
  canvas.addEventListener("pointerdown", (event) => {
    if (game.mode !== "playing" || lookPointer !== undefined) return;
    lookPointer = event.pointerId;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (game.mode !== "playing" || event.pointerId !== lookPointer || document.pointerLockElement === canvas) return;
    lookTurn += (event.clientX - lastPointerX) * (event.pointerType === "touch" ? 8.5 : 5);
    lookPitch = Math.max(-.65, Math.min(.65, lookPitch - (event.clientY - lastPointerY) * .005));
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(type, event => {
      if (event.pointerId === lookPointer) lookPointer = undefined;
    });
  }
  window.addEventListener("blur", () => { keys.clear(); touchKeys.clear(); lookPointer = undefined; });
  document.addEventListener("visibilitychange", () => { if (document.hidden) pauseRun(); });
}

function setupTouchControls() {
  for (const button of document.querySelectorAll("[data-touch-key]")) {
    const key = button.dataset.touchKey;
    const release = () => {
      button.classList.remove("held");
      touchKeys.delete(key);
    };
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      if (game.mode !== "playing") return;
      touchKeys.add(key);
      button.classList.add("held");
      button.setPointerCapture?.(event.pointerId);
    });
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
  }
  $("#touch-interact").addEventListener("click", interact);
  $("#touch-scanner").addEventListener("click", toggleScanner);
}

function init() {
  const seed = chosenSeed || freshSeed();
  setWorld(seed);
  $("#overlay-action").addEventListener("click", () => {
    if (game.mode === "paused") resumeRun();
    else if (game.mode === "won" || game.mode === "lost") generateRun();
    else startRun();
  });
  $("#new-seed").addEventListener("click", generateRun);
  $("#pause-button").addEventListener("click", () => game.mode === "playing" ? pauseRun() : resumeRun());
  $("#share-seed").addEventListener("click", copySeed);
  $("#fullscreen-button").addEventListener("click", () => {
    if (!document.fullscreenElement) $("#canvas-shell").requestFullscreen?.();
    else document.exitFullscreen?.();
  });
  $("#scanner-toggle").addEventListener("click", toggleScanner);
  $("#retry-credit").addEventListener("click", () => settlementError?.());
  memberReady = refreshMember();
  setupTouchControls();
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", (event) => keys.delete(event.key.toLowerCase()));
  setupLook();
  if ("ResizeObserver" in window) new ResizeObserver(() => { drawMap(miniMap); drawMap(radar); }).observe(miniMap);
  overlayAction.disabled = false;
  requestAnimationFrame(frame);
}

init();
