// Pixelwild — main game entry point.
// The game systems live here for the first prototype and can be split into
// engine/ modules as the project grows.

const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");
const saveStatus = document.querySelector("#save-status");
const toast = document.querySelector("#toast");
const timeLabel = document.querySelector("#time-label");
const selectedName = document.querySelector("#selected-name");

const VIEW_W = canvas.width;
const VIEW_H = canvas.height;
const TILE = 32;
const WORLD_W = 180;
const WORLD_H = 64;
const GRAVITY = 1500;
const MOVE_SPEED = 230;
const JUMP_SPEED = 540;
const SAVE_KEY = "pixelwild-world-v1";

const BLOCKS = {
  0: { name: "Air", solid: false },
  1: { name: "Grass", solid: true, color: "#79b84f" },
  2: { name: "Dirt", solid: true, color: "#93613d" },
  3: { name: "Stone", solid: true, color: "#828d88" },
  4: { name: "Wood", solid: true, color: "#a87543" },
  5: { name: "Leaves", solid: true, color: "#4f9149" }
};
const HOTBAR = [1, 2, 3, 4];
const keys = new Set();
const pointer = { x: 0, y: 0, inside: false, down: false };
const touch = { left: false, right: false, jump: false };

let world = [];
let surface = [];
let selectedSlot = 0;
let cameraX = 0;
let cameraY = 0;
let dayTime = 0.18;
let lastFrame = 0;
let mineCooldown = 0;
let toastTimer = 0;
let dirty = false;

const player = {
  x: 8 * TILE,
  y: 0,
  w: 21,
  h: 48,
  vx: 0,
  vy: 0,
  onGround: false,
  facing: 1
};

function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function generateWorld() {
  world = Array.from({ length: WORLD_H }, () => Array(WORLD_W).fill(0));
  surface = [];
  let height = 27;
  for (let x = 0; x < WORLD_W; x++) {
    height += (hash(x * 0.73) - 0.5) * 2.2;
    height = Math.max(19, Math.min(34, height));
    const top = Math.round(height + Math.sin(x * 0.09) * 2);
    surface[x] = top;
    for (let y = top; y < WORLD_H; y++) {
      if (y === top) world[y][x] = 1;
      else if (y < top + 4) world[y][x] = 2;
      else world[y][x] = 3;
    }
  }

  // Small trees, spaced out so the starting area stays readable.
  for (let x = 12; x < WORLD_W - 8; x++) {
    if (hash(x * 3.1) > 0.91 && Math.abs(x - 8) > 5) {
      const ground = surface[x];
      for (let y = ground - 4; y < ground; y++) world[y][x] = 4;
      for (let dy = -6; dy <= -3; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (Math.abs(dx) + Math.abs(dy + 4) < 4 && world[ground + dy]?.[x + dx] === 0) {
            world[ground + dy][x + dx] = 5;
          }
        }
      }
    }
  }

  // A shallow, safe starter clearing.
  const startX = 8;
  for (let x = startX - 2; x <= startX + 2; x++) {
    const top = surface[x];
    for (let y = top - 5; y < top; y++) world[y][x] = 0;
  }
  player.x = startX * TILE;
  player.y = (surface[startX] - 3) * TILE - player.h;
  player.vx = 0;
  player.vy = 0;
  dirty = true;
}

function tileAt(tx, ty) {
  if (tx < 0 || tx >= WORLD_W || ty >= WORLD_H) return 3;
  if (ty < 0) return 0;
  return world[ty]?.[tx] ?? 0;
}

function setTile(tx, ty, id) {
  if (tx < 0 || tx >= WORLD_W || ty < 0 || ty >= WORLD_H) return false;
  world[ty][tx] = id;
  dirty = true;
  return true;
}

function collides(x, y, w, h) {
  const left = Math.floor(x / TILE);
  const right = Math.floor((x + w - 1) / TILE);
  const top = Math.floor(y / TILE);
  const bottom = Math.floor((y + h - 1) / TILE);
  for (let ty = top; ty <= bottom; ty++) {
    for (let tx = left; tx <= right; tx++) {
      if (BLOCKS[tileAt(tx, ty)]?.solid) return true;
    }
  }
  return false;
}

function movePlayer(dt) {
  const left = keys.has("a") || keys.has("arrowleft") || touch.left;
  const right = keys.has("d") || keys.has("arrowright") || touch.right;
  player.vx = (right ? 1 : 0) - (left ? 1 : 0);
  player.vx *= MOVE_SPEED;
  if (player.vx) player.facing = Math.sign(player.vx);

  const jumpPressed = keys.has(" ") || keys.has("w") || keys.has("arrowup") || touch.jump;
  if (jumpPressed && player.onGround) {
    player.vy = -JUMP_SPEED;
    player.onGround = false;
  }

  player.vy = Math.min(player.vy + GRAVITY * dt, 900);
  const nextX = player.x + player.vx * dt;
  if (!collides(nextX, player.y, player.w, player.h)) player.x = nextX;
  else player.vx = 0;

  const nextY = player.y + player.vy * dt;
  if (!collides(player.x, nextY, player.w, player.h)) {
    player.y = nextY;
    player.onGround = false;
  } else {
    if (player.vy > 0) player.onGround = true;
    player.vy = 0;
  }

  player.x = Math.max(0, Math.min(WORLD_W * TILE - player.w, player.x));
  if (player.y > WORLD_H * TILE) {
    player.x = 8 * TILE;
    player.y = (surface[8] - 3) * TILE - player.h;
    player.vy = 0;
  }
}

function drawBlock(id, x, y, size = TILE) {
  if (id === 0) return;
  const px = Math.floor(x);
  const py = Math.floor(y);
  ctx.fillStyle = BLOCKS[id].color;
  ctx.fillRect(px, py, size, size);
  if (id === 1) {
    ctx.fillStyle = "#a0d66b";
    ctx.fillRect(px, py, size, 7);
    ctx.fillStyle = "#689b43";
    ctx.fillRect(px, py + 7, size, 3);
    ctx.fillStyle = "#8c5e3c";
    ctx.fillRect(px, py + 10, size, size - 10);
  } else if (id === 2) {
    ctx.fillStyle = "rgba(55,32,19,.18)";
    ctx.fillRect(px + 5, py + 8, 4, 3);
    ctx.fillRect(px + 21, py + 20, 5, 4);
    ctx.fillStyle = "rgba(255,210,150,.13)";
    ctx.fillRect(px + 13, py + 4, 3, 3);
  } else if (id === 3) {
    ctx.fillStyle = "rgba(255,255,255,.13)";
    ctx.fillRect(px + 5, py + 6, 8, 3);
    ctx.fillRect(px + 19, py + 19, 7, 3);
    ctx.fillStyle = "rgba(0,0,0,.12)";
    ctx.fillRect(px + 13, py + 12, 5, 4);
  } else if (id === 4) {
    ctx.fillStyle = "#87572f";
    ctx.fillRect(px + 7, py, 4, size);
    ctx.fillRect(px + 21, py, 3, size);
    ctx.fillStyle = "rgba(255,220,160,.2)";
    ctx.fillRect(px + 14, py, 2, size);
  } else if (id === 5) {
    ctx.fillStyle = "rgba(180,235,120,.22)";
    ctx.fillRect(px + 5, py + 5, 8, 7);
    ctx.fillRect(px + 19, py + 17, 7, 6);
  }
  ctx.strokeStyle = "rgba(20,35,24,.12)";
  ctx.strokeRect(px + .5, py + .5, size - 1, size - 1);
}

function drawSky() {
  const daylight = (Math.sin(dayTime * Math.PI * 2 - Math.PI / 2) + 1) / 2;
  const top = mixColor([24, 43, 69], [91, 177, 211], daylight);
  const bottom = mixColor([48, 67, 86], [185, 224, 220], daylight);
  const gradient = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  gradient.addColorStop(0, top);
  gradient.addColorStop(1, bottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // Distant hills.
  ctx.fillStyle = daylight > .25 ? "rgba(67,117,104,.28)" : "rgba(12,28,42,.35)";
  for (let i = 0; i < 7; i++) {
    const x = i * 190 - (cameraX * .18 % 190);
    ctx.beginPath();
    ctx.moveTo(x - 90, 340);
    ctx.quadraticCurveTo(x + 55, 210 + (i % 3) * 24, x + 210, 340);
    ctx.lineTo(x + 210, 440);
    ctx.lineTo(x - 90, 440);
    ctx.fill();
  }

  const sunX = 90 + dayTime * (VIEW_W - 180);
  const sunY = 115 + Math.sin(dayTime * Math.PI) * -28;
  ctx.fillStyle = daylight > .2 ? "rgba(255,238,170,.9)" : "rgba(220,230,244,.8)";
  ctx.beginPath();
  ctx.arc(sunX, sunY, 23, 0, Math.PI * 2);
  ctx.fill();
}

function mixColor(a, b, t) {
  return "rgb(" + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",") + ")";
}

function drawWorld() {
  const startX = Math.max(0, Math.floor(cameraX / TILE) - 1);
  const endX = Math.min(WORLD_W, Math.ceil((cameraX + VIEW_W) / TILE) + 1);
  const startY = Math.max(0, Math.floor(cameraY / TILE) - 1);
  const endY = Math.min(WORLD_H, Math.ceil((cameraY + VIEW_H) / TILE) + 1);

  for (let y = startY; y < endY; y++) {
    for (let x = startX; x < endX; x++) {
      const id = world[y][x];
      if (id) drawBlock(id, x * TILE - cameraX, y * TILE - cameraY);
    }
  }
}

function drawPlayer() {
  const x = Math.round(player.x - cameraX);
  const y = Math.round(player.y - cameraY);
  // Shadow
  ctx.fillStyle = "rgba(25,40,35,.2)";
  ctx.fillRect(x - 3, y + player.h - 2, player.w + 6, 5);
  // Legs
  ctx.fillStyle = "#344f8a";
  ctx.fillRect(x + 3, y + 31, 7, 16);
  ctx.fillRect(x + 12, y + 31, 7, 16);
  // Shirt
  ctx.fillStyle = "#d46d42";
  ctx.fillRect(x + 2, y + 16, 18, 17);
  ctx.fillStyle = "#f0a06a";
  ctx.fillRect(x + 8, y + 17, 3, 13);
  // Head
  ctx.fillStyle = "#e8b58a";
  ctx.fillRect(x + 3, y + 2, 16, 15);
  ctx.fillStyle = "#49372c";
  ctx.fillRect(x + 2, y, 18, 5);
  ctx.fillRect(x + 2, y + 5, 3, 5);
  ctx.fillStyle = "#28352f";
  ctx.fillRect(x + (player.facing > 0 ? 14 : 5), y + 8, 3, 3);
}

function updateCamera() {
  cameraX = Math.max(0, Math.min(WORLD_W * TILE - VIEW_W, player.x + player.w / 2 - VIEW_W / 2));
  cameraY = Math.max(0, Math.min(WORLD_H * TILE - VIEW_H, player.y + player.h / 2 - VIEW_H / 2));
}

function render() {
  drawSky();
  drawWorld();
  drawPlayer();
  drawTarget();
  const daylight = (Math.sin(dayTime * Math.PI * 2 - Math.PI / 2) + 1) / 2;
  ctx.fillStyle = "rgba(12,22,18," + (0.03 + (1 - daylight) * .28) + ")";
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function drawTarget() {
  if (!pointer.inside) return;
  const tx = Math.floor((pointer.x + cameraX) / TILE);
  const ty = Math.floor((pointer.y + cameraY) / TILE);
  if (Math.abs(tx * TILE + TILE / 2 - (player.x + player.w / 2)) > TILE * 5 ||
      Math.abs(ty * TILE + TILE / 2 - (player.y + player.h / 2)) > TILE * 5) return;
  ctx.strokeStyle = "rgba(255,255,255,.9)";
  ctx.lineWidth = 2;
  ctx.strokeRect(tx * TILE - cameraX + 2, ty * TILE - cameraY + 2, TILE - 4, TILE - 4);
  ctx.lineWidth = 1;
}

function screenToTile(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.floor(((event.clientX - rect.left) / rect.width * VIEW_W + cameraX) / TILE),
    y: Math.floor(((event.clientY - rect.top) / rect.height * VIEW_H + cameraY) / TILE)
  };
}

function inReach(tx, ty) {
  const dx = tx * TILE + TILE / 2 - (player.x + player.w / 2);
  const dy = ty * TILE + TILE / 2 - (player.y + player.h / 2);
  return Math.hypot(dx, dy) <= TILE * 5;
}

function mineAt(tx, ty) {
  if (!inReach(tx, ty) || !tileAt(tx, ty)) return;
  setTile(tx, ty, 0);
  showToast("Block mined");
}

function placeAt(tx, ty) {
  if (!inReach(tx, ty) || tileAt(tx, ty) !== 0) return;
  const id = HOTBAR[selectedSlot];
  const overlapsPlayer = player.x < (tx + 1) * TILE && player.x + player.w > tx * TILE &&
    player.y < (ty + 1) * TILE && player.y + player.h > ty * TILE;
  if (overlapsPlayer) return;
  const neighbors = [[1,0],[-1,0],[0,1],[0,-1]];
  if (!neighbors.some(([dx,dy]) => tileAt(tx + dx, ty + dy) !== 0)) return;
  setTile(tx, ty, id);
}

function updatePointer(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = (event.clientX - rect.left) / rect.width * VIEW_W;
  pointer.y = (event.clientY - rect.top) / rect.height * VIEW_H;
  pointer.inside = pointer.x >= 0 && pointer.y >= 0 && pointer.x <= VIEW_W && pointer.y <= VIEW_H;
}

canvas.addEventListener("pointermove", updatePointer);
canvas.addEventListener("pointerleave", () => { pointer.inside = false; });
canvas.addEventListener("pointerdown", event => {
  updatePointer(event);
  const tile = screenToTile(event);
  if (event.button === 0) mineAt(tile.x, tile.y);
  if (event.button === 2) placeAt(tile.x, tile.y);
});
canvas.addEventListener("contextmenu", event => event.preventDefault());

// Ask mobile browsers for fullscreen + landscape lock from an explicit user gesture.
// Browsers that do not support orientation locking will still show the rotate-device prompt.
const landscapeButton = document.querySelector("#landscape-button");
const landscapeNote = document.querySelector("#landscape-note");
landscapeButton.addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }
    if (screen.orientation?.lock) {
      await screen.orientation.lock("landscape");
      landscapeNote.textContent = "Landscape mode enabled.";
    } else {
      landscapeNote.textContent = "Please rotate your device sideways to continue.";
    }
  } catch {
    landscapeNote.textContent = "Please rotate your device sideways. Automatic locking isn't supported here.";
  }
});

window.addEventListener("keydown", event => {
  const key = event.key.toLowerCase();
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) event.preventDefault();
  keys.add(key);
  if (["1", "2", "3", "4"].includes(key)) selectSlot(Number(key) - 1);
});
window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));
window.addEventListener("blur", () => keys.clear());

function selectSlot(index) {
  selectedSlot = index;
  document.querySelectorAll(".slot").forEach((slot, i) => slot.classList.toggle("selected", i === index));
  selectedName.textContent = BLOCKS[HOTBAR[index]].name + " block";
}

document.querySelectorAll(".slot").forEach(slot => {
  slot.addEventListener("click", () => selectSlot(Number(slot.dataset.slot)));
});

function bindHoldButton(button, action) {
  const start = event => { event.preventDefault(); touch[action] = true; };
  const stop = event => { event.preventDefault(); touch[action] = false; };
  button.addEventListener("pointerdown", start);
  button.addEventListener("pointerup", stop);
  button.addEventListener("pointercancel", stop);
  button.addEventListener("pointerleave", stop);
}
document.querySelectorAll("[data-hold]").forEach(button => bindHoldButton(button, button.dataset.hold));
document.querySelector("#mobile-mine").addEventListener("click", () => {
  const tx = Math.floor((player.x + player.w / 2 + player.facing * TILE * 1.5) / TILE);
  const ty = Math.floor((player.y + player.h / 2) / TILE);
  mineAt(tx, ty);
});
document.querySelector("#mobile-place").addEventListener("click", () => {
  const tx = Math.floor((player.x + player.w / 2 + player.facing * TILE * 1.5) / TILE);
  const ty = Math.floor((player.y + player.h / 2) / TILE);
  placeAt(tx, ty);
});

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  toastTimer = 1.4;
}

function saveWorld() {
  try {
    const data = {
      world,
      player: { x: player.x, y: player.y },
      dayTime
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    dirty = false;
    saveStatus.textContent = "Saved just now";
    showToast("World saved on this device");
  } catch (error) {
    saveStatus.textContent = "Save unavailable";
    showToast("Could not save this world");
  }
}

function loadWorld() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!Array.isArray(data.world) || data.world.length !== WORLD_H ||
        !data.world.every(row => Array.isArray(row) && row.length === WORLD_W)) return false;
    world = data.world;
    if (data.player) {
      player.x = Number(data.player.x) || 8 * TILE;
      player.y = Number(data.player.y) || 10 * TILE;
    }
    dayTime = Number.isFinite(data.dayTime) ? data.dayTime : .18;
    dirty = false;
    saveStatus.textContent = "World loaded";
    return true;
  } catch {
    return false;
  }
}

document.querySelector("#save-button").addEventListener("click", saveWorld);
document.querySelector("#reset-button").addEventListener("click", () => {
  if (!window.confirm("Start a fresh Pixelwild world? Your current saved world will stay until you save this new one.")) return;
  generateWorld();
  saveStatus.textContent = "New world";
  showToast("A new world awaits!");
});

function update(dt) {
  movePlayer(dt);
  updateCamera();
  // Minecraft-style clock: 20 ticks per real second, 24,000 ticks per full day.
  dayTime = (dayTime + (dt * 20) / 24000) % 1;
  mineCooldown = Math.max(0, mineCooldown - dt);
  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) toast.classList.remove("visible");
  }
  const hour = Math.floor(dayTime * 24);
  timeLabel.textContent = hour < 6 || hour > 19 ? "Night" : hour < 11 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";
}

function frame(timestamp) {
  const dt = Math.min((timestamp - lastFrame) / 1000 || 0, 1 / 30);
  lastFrame = timestamp;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

if (!loadWorld()) generateWorld();
updateCamera();
requestAnimationFrame(frame);
