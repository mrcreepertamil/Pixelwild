import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.161.0/build/three.module.js";

// Pixelwild — first-person 3D voxel sandbox.
const canvas = document.querySelector("#game");
const saveStatus = document.querySelector("#save-status");
const toast = document.querySelector("#toast");
const timeLabel = document.querySelector("#time-label");
const selectedName = document.querySelector("#selected-name");
const playHint = document.querySelector("#play-hint");

const engineConfig = await fetch("./data/game.json").then(r => { if (!r.ok) throw new Error("JSON config unavailable"); return r.json(); }).catch(() => null);
let wasmCore = null;
try { const createCore = (await import("./build/pixelwild_core.js")).default; wasmCore = await createCore(); } catch (error) { console.warn("C++ WebAssembly engine not built yet; using compatibility mode.", error); }
const SAVE_KEY = "pixelwild-3d-world-v1";
const SETTINGS_KEY = "pixelwild-world-settings-v1";
const defaultWorldSettings = { name: "My World", seed: "", renderDistance: 1, treeDensity: 1, dayNight: true };
const CHUNK_SIZE = 16;
const loadedChunks = new Set();
let visibleChunkX = 0, visibleChunkZ = 0;
let worldSeedNumber = 0;
let worldSettings = (() => { try { return { ...defaultWorldSettings, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) }; } catch { return { ...defaultWorldSettings }; } })();
const DAY_TICKS = engineConfig?.time?.ticksPerDay ?? 24000;
const TICKS_PER_SECOND = engineConfig?.time?.ticksPerSecond ?? 20;
const fallbackBlocks = { 0: { name: "Air", solid: false, color: 0x000000 }, 6: { name: "Bedrock", solid: true, color: 0x393b42 }, 1: { name: "Grass", solid: true, color: 0x79b84f }, 2: { name: "Dirt", solid: true, color: 0x93613d }, 3: { name: "Stone", solid: true, color: 0x828d88 }, 4: { name: "Wood", solid: true, color: 0xa87543 }, 5: { name: "Leaves", solid: true, color: 0x4f9149 } };
const BLOCKS = Object.fromEntries(Object.entries(engineConfig?.blocks ?? fallbackBlocks).map(([id, b]) => [id, { ...b, color: typeof b.color === "string" ? Number.parseInt(b.color.replace("#", ""), 16) : b.color }]));
const HOTBAR = engineConfig?.hotbar ?? [1, 2, 3, 4];
const held = new Set();
const touch = { left: false, right: false, forward: false, back: false, jump: false, flyUp: false, flyDown: false };
let flying = false;
const blocks = new Map();
const blockEdits = new Map();
const blockMeshes = new Map();
const blockGeometry = new THREE.BoxGeometry(1, 1, 1);
const raycaster = new THREE.Raycaster();
raycaster.far = 5.2;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x83c6dc);
scene.fog = new THREE.Fog(0x83c6dc, 22, 58);
const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 100);
camera.rotation.order = "YXZ";
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
renderer.setSize(canvas.clientWidth || 960, canvas.clientHeight || 540, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = false;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const hemiLight = new THREE.HemisphereLight(0xc8e8ff, 0x53633d, 1.35);
scene.add(hemiLight);
const sunLight = new THREE.DirectionalLight(0xfff0cf, 2.1);
sunLight.position.set(-18, 28, 15);
sunLight.castShadow = false;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.camera.left = -35;
sunLight.shadow.camera.right = 35;
sunLight.shadow.camera.top = 35;
sunLight.shadow.camera.bottom = -35;
scene.add(sunLight);
const sunBall = new THREE.Mesh(new THREE.SphereGeometry(1.7, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe7a0 }));
scene.add(sunBall);
const moonBall = new THREE.Mesh(new THREE.SphereGeometry(1.25, 12, 8), new THREE.MeshBasicMaterial({ color: 0xdce8f5 }));
scene.add(moonBall);

const materials = {};
for (const [id, data] of Object.entries(BLOCKS)) {
  if (Number(id) && data.solid) materials[id] = new THREE.MeshLambertMaterial({ color: data.color });
}

const player = { x: .5, y: 12, z: .5, vy: 0, yaw: 0, pitch: 0, grounded: false };
let selectedSlot = 0;
let dayTime = 0.35;
let lastFrame = 0;
let toastTimer = 0;
let lookPointer = null;
let lastTouchLook = null;
let hasLooked = false;

function key(x, y, z) { return x + "," + y + "," + z; }
function parseKey(k) { return k.split(",").map(Number); }
function seedToNumber(seed) {
  let h = 2166136261;
  for (let i = 0; i < String(seed).length; i++) {
    h ^= String(seed).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}
function hash(x, z) {
  if (wasmCore && wasmCore._pw_seed_hash) return wasmCore._pw_seed_hash(x, z, worldSeedNumber);
  const n = Math.sin(x * 127.1 + z * 311.7 + worldSeedNumber * .017453292519943295) * 43758.5453;
  return n - Math.floor(n);
}
function terrainHeight(x, z) {
  if (wasmCore && wasmCore._pw_seeded_terrain_height) return wasmCore._pw_seeded_terrain_height(x, z, worldSeedNumber);
  return Math.max(4, Math.min(14, Math.floor(8 + Math.sin((x + worldSeedNumber % 97) * .075) * 2.2 + Math.cos((z - worldSeedNumber % 89) * .071) * 2 + (hash(x, z) - .5) * 2)));
}
function setBlock(x, y, z, id, trackEdit = true) {
  const k = key(x, y, z);
  if (id === 0) blocks.delete(k);
  else blocks.set(k, id);
  if (trackEdit) blockEdits.set(k, id);
}
function getBlock(x, y, z) {
  if (y <= 0) return 6;
  return blocks.get(key(x, y, z)) || 0;
}
function generatedBlockAt(x, y, z, gen) {
  if (y <= 0) return 6;
  const ground = terrainHeight(x, z);
  if (y < ground) return y === ground - 1 ? 1 : (y >= ground - 4 ? 2 : 3);
  for (let tx = x - 2; tx <= x + 2; tx++) {
    for (let tz = z - 2; tz <= z + 2; tz++) {
      if (hash(tx * 7, tz * 11) <= 1 - gen.treeChance) continue;
      const treeGround = terrainHeight(tx, tz);
      if (tx === x && tz === z && y >= treeGround && y < treeGround + gen.treeTrunkHeight) return 4;
      const dy = y - treeGround, dx = x - tx, dz = z - tz;
      if (dy >= gen.leafMin && dy <= gen.leafMax && Math.abs(dx) + Math.abs(dz) + Math.max(0, dy - 3) < 5) return 5;
    }
  }
  return 0;
}
function generationSettings() {
  return { treeChance: [0, 0.008, 0.015, 0.03][worldSettings.treeDensity] ?? 0.015, treeTrunkHeight: 4, leafMin: 2, leafMax: 5 };
}
function generateChunk(cx, cz) {
  const gen = generationSettings();
  const startX = cx * CHUNK_SIZE, startZ = cz * CHUNK_SIZE;
  const wasmGenerate = wasmCore && wasmCore._pw_seeded_generated_block;
  for (let x = startX; x < startX + CHUNK_SIZE; x++) {
    for (let z = startZ; z < startZ + CHUNK_SIZE; z++) {
      const top = terrainHeight(x, z) + gen.leafMax;
      for (let y = 0; y <= top; y++) {
        const id = wasmGenerate
          ? wasmCore._pw_seeded_generated_block(x, y, z, worldSeedNumber, gen.treeChance, gen.treeTrunkHeight, gen.leafMin, gen.leafMax)
          : generatedBlockAt(x, y, z, gen);
        if (id !== 0) setBlock(x, y, z, id, false);
      }
    }
  }
  for (const [editKey, id] of blockEdits) {
    const [ex, ey, ez] = parseKey(editKey);
    if (Math.floor(ex / CHUNK_SIZE) !== cx || Math.floor(ez / CHUNK_SIZE) !== cz) continue;
    if (id === 0) blocks.delete(editKey);
    else blocks.set(editKey, id);
  }
  loadedChunks.add(cx + "," + cz);
}
function ensureChunksAroundPlayer(px = player.x, pz = player.z) {
  const centerX = Math.floor(px / CHUNK_SIZE), centerZ = Math.floor(pz / CHUNK_SIZE);
  const radius = Math.max(1, Math.min(3, Number(worldSettings.renderDistance) || 1));
  const centerChanged = centerX !== visibleChunkX || centerZ !== visibleChunkZ;
  visibleChunkX = centerX; visibleChunkZ = centerZ;
  let changed = false;
  for (let cx = centerX - radius; cx <= centerX + radius; cx++) {
    for (let cz = centerZ - radius; cz <= centerZ + radius; cz++) {
      const chunkKey = cx + "," + cz;
      if (!loadedChunks.has(chunkKey)) { generateChunk(cx, cz); changed = true; }
    }
  }
  const chunksToUnload = [...loadedChunks].filter(chunkKey => {
    const [cx, cz] = chunkKey.split(",").map(Number);
    return Math.abs(cx - centerX) > radius || Math.abs(cz - centerZ) > radius;
  });
  if (chunksToUnload.length) {
    const unloadSet = new Set(chunksToUnload);
    for (const chunkKey of chunksToUnload) loadedChunks.delete(chunkKey);
    for (const blockKey of [...blocks.keys()]) {
      const [x, y, z] = parseKey(blockKey);
      if (unloadSet.has(Math.floor(x / CHUNK_SIZE) + "," + Math.floor(z / CHUNK_SIZE))) blocks.delete(blockKey);
    }
    changed = true;
  }
  if (changed || centerChanged) rebuildWorld();
}
function generateWorld() {
  blocks.clear();
  blockEdits.clear();
  loadedChunks.clear();
  worldSettings.seed = String(worldSettings.seed || "").trim() || Math.random().toString(36).slice(2, 10).toUpperCase();
  worldSeedNumber = seedToNumber(worldSettings.seed);
  player.x = .5;
  player.z = .5;
  player.y = terrainHeight(0, 0) + .02;
  player.vy = 0;
  ensureChunksAroundPlayer();
}
function rebuildWorld() {
  for (const mesh of blockMeshes.values()) {
    scene.remove(mesh);
    mesh.dispose?.();
  }
  blockMeshes.clear();
  const grouped = new Map();
  const radius = Math.max(1, Math.min(3, Number(worldSettings.renderDistance) || 1));
  for (const [k, id] of blocks) {
    const position = parseKey(k);
    const cx = Math.floor(position[0] / CHUNK_SIZE), cz = Math.floor(position[2] / CHUNK_SIZE);
    if (Math.abs(cx - visibleChunkX) > radius || Math.abs(cz - visibleChunkZ) > radius) continue;
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id).push(position);
  }
  const dummy = new THREE.Object3D();
  for (const [id, positions] of grouped) {
    const mesh = new THREE.InstancedMesh(blockGeometry, materials[id], positions.length);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    positions.forEach(([x, y, z], i) => {
      dummy.position.set(x + .5, y + .5, z + .5);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData.blockPositions = positions;
    mesh.userData.blockId = id;
    scene.add(mesh);
    blockMeshes.set(id, mesh);
  }
}
function resize() {
  const w = Math.max(1, canvas.clientWidth);
  const h = Math.max(1, canvas.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);

function collidesAt(x, feetY, z) {
  const radius = .29, height = 1.75;
  const minX = Math.floor(x - radius), maxX = Math.floor(x + radius);
  const minZ = Math.floor(z - radius), maxZ = Math.floor(z + radius);
  const minY = Math.floor(feetY + .04), maxY = Math.floor(feetY + height - .04);
  for (let bx = minX; bx <= maxX; bx++) for (let bz = minZ; bz <= maxZ; bz++) for (let by = minY; by <= maxY; by++) {
    if (BLOCKS[getBlock(bx, by, bz)]?.solid) return true;
  }
  return false;
}
function updatePlayer(dt) {
  const forward = (held.has("w") || held.has("arrowup") || touch.forward ? 1 : 0) - (held.has("s") || held.has("arrowdown") || touch.back ? 1 : 0);
  const strafe = (held.has("d") || held.has("arrowright") || touch.right ? 1 : 0) - (held.has("a") || held.has("arrowleft") || touch.left ? 1 : 0);
  const speed = held.has("shift") ? 7.2 : 5.2;
  const dx = wasmCore ? wasmCore._pw_move_x(player.yaw, forward, strafe, speed, dt) : (-Math.sin(player.yaw) * forward + Math.cos(player.yaw) * strafe) * speed * dt / (Math.hypot(forward, strafe) || 1);
  const dz = wasmCore ? wasmCore._pw_move_z(player.yaw, forward, strafe, speed, dt) : (-Math.cos(player.yaw) * forward - Math.sin(player.yaw) * strafe) * speed * dt / (Math.hypot(forward, strafe) || 1);
  ensureChunksAroundPlayer(player.x + dx, player.z + dz);
  if (!collidesAt(player.x + dx, player.y, player.z)) player.x += dx;
  if (!collidesAt(player.x, player.y, player.z + dz)) player.z += dz;

  if (flying) {
    const rise = (held.has(" ") || touch.jump || touch.flyUp ? 1 : 0) - (held.has("control") || touch.flyDown ? 1 : 0);
    player.vy = wasmCore ? wasmCore._pw_vertical_velocity(player.vy, 0, 0, 1, rise, dt) : rise * 5.2;
    player.y += player.vy * dt;
    player.grounded = false;
  } else {
    const jump = (held.has(" ") || touch.jump) ? 1 : 0;
    if (wasmCore) player.vy = wasmCore._pw_vertical_velocity(player.vy, player.grounded ? 1 : 0, jump, 0, 0, dt);
    else {
      if (jump && player.grounded) player.vy = 8.2;
      player.vy -= 22 * dt;
    }
    if (jump && player.grounded) player.grounded = false;
    const nextY = player.y + player.vy * dt;
  if (!collidesAt(player.x, nextY, player.z)) {
    player.y = nextY;
    player.grounded = false;
  } else {
    if (player.vy < 0) player.grounded = true;
    player.vy = 0;
    }
  }
  if (player.y < -10) {
    player.x = .5;
    player.z = .5;
    ensureChunksAroundPlayer();
    player.y = terrainHeight(0, 0) + .1;
    player.vy = 0;
  }
  camera.position.set(player.x, player.y + 1.62, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0, "YXZ");
}
function updateDayNight(dt) {
  if (worldSettings.dayNight) dayTime = wasmCore ? wasmCore._pw_tick_day(dayTime, dt) : (dayTime + dt * TICKS_PER_SECOND / DAY_TICKS) % 1;
  const sunAngle = (dayTime - 0.25) * Math.PI * 2;
  const daylight = Math.max(0, Math.sin(sunAngle));
  const skyDay = new THREE.Color(0x83c6dc), skyNight = new THREE.Color(0x101b31);
  const sky = skyNight.clone().lerp(skyDay, Math.pow(daylight, .55));
  scene.background.copy(sky);
  scene.fog.color.copy(sky);
  hemiLight.intensity = .18 + daylight * 1.25;
  sunLight.intensity = .08 + daylight * 2.1;
  sunLight.position.set(Math.cos(sunAngle) * 35, Math.sin(sunAngle) * 35, 12);
  sunBall.visible = daylight > .02;
  moonBall.visible = daylight < .08;
  sunBall.position.copy(sunLight.position).normalize().multiplyScalar(42);
  moonBall.position.copy(sunLight.position).normalize().multiplyScalar(-42);
  const hour = Math.floor(dayTime * 24);
  timeLabel.textContent = hour < 5 || hour >= 20 ? "Night" : hour < 11 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";
}
function getTarget() {
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hits = raycaster.intersectObjects([...blockMeshes.values()], false);
  return hits.find(hit => hit.distance <= 5.2) || null;
}
function mineBlock() {
  const hit = getTarget();
  if (!hit) return;
  const [x, y, z] = hit.object.userData.blockPositions[hit.instanceId];
  if (getBlock(x, y, z) === 6) { showToast("Bedrock cannot be mined"); return; }
  setBlock(x, y, z, 0);
  rebuildWorld();
  showToast("Block mined");
}
function placeBlock() {
  const hit = getTarget();
  if (!hit) return;
  const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
  const x = Math.floor(hit.point.x + normal.x * .51);
  const y = Math.floor(hit.point.y + normal.y * .51);
  const z = Math.floor(hit.point.z + normal.z * .51);
  if (getBlock(x, y, z) !== 0) return;
  const overlaps = player.x + .29 > x && player.x - .29 < x + 1 && player.z + .29 > z && player.z - .29 < z + 1 && player.y < y + 1 && player.y + 1.75 > y;
  if (overlaps) return;
  setBlock(x, y, z, HOTBAR[selectedSlot]);
  rebuildWorld();
}
function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  toastTimer = 1.4;
}
function selectSlot(index) {
  selectedSlot = index;
  document.querySelectorAll(".slot").forEach((slot, i) => slot.classList.toggle("selected", i === index));
  selectedName.textContent = BLOCKS[HOTBAR[index]].name + " block";
}
function saveWorld() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      blockEdits: [...blockEdits.entries()],
      player: { x: player.x, y: player.y, z: player.z, yaw: player.yaw, pitch: player.pitch },
      dayTime,
      settings: worldSettings
    }));
    saveStatus.textContent = "Saved just now";
    showToast("World saved on this device");
  } catch {
    saveStatus.textContent = "Save unavailable";
    showToast("Could not save this world");
  }
}
function loadWorld() {
  try {
    const data = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!Array.isArray(data?.blockEdits) && !Array.isArray(data?.blocks)) return false;
    worldSettings = { ...defaultWorldSettings, ...(data.settings ?? {}) };
    worldSettings.seed = String(worldSettings.seed || "PIXELWILD");
    worldSeedNumber = seedToNumber(worldSettings.seed);
    blocks.clear();
    blockEdits.clear();
    loadedChunks.clear();
    if (data.player) Object.assign(player, data.player);
    dayTime = Number.isFinite(data.dayTime) ? data.dayTime : .35;

    if (Array.isArray(data.blockEdits)) {
      for (const [k, id] of data.blockEdits) blockEdits.set(k, id);
      ensureChunksAroundPlayer();
    } else {
      // Migrate older saves, which stored every generated block instead of only edits.
      if (Array.isArray(data.generatedChunks)) data.generatedChunks.forEach(k => loadedChunks.add(k));
      else if (data.worldSize) {
        const maxChunk = Math.ceil(Number(data.worldSize) / CHUNK_SIZE);
        for (let cx = 0; cx < maxChunk; cx++) for (let cz = 0; cz < maxChunk; cz++) loadedChunks.add(cx + "," + cz);
      }
      for (const [k, id] of data.blocks) {
        if (!BLOCKS[id]?.solid) continue;
        blocks.set(k, id);
        blockEdits.set(k, id);
      }
      const legacyColumns = new Set();
      for (const [k] of data.blocks) {
        const [x, y, z] = parseKey(k);
        legacyColumns.add(x + "," + z);
      }
      for (const column of legacyColumns) {
        const [x, z] = column.split(",").map(Number);
        setBlock(x, 0, z, 6, false);
      }
      ensureChunksAroundPlayer();
    }
    rebuildWorld();
    saveStatus.textContent = "World loaded";
    return true;
  } catch { return false; }
}
function requestLook() {
  if (matchMedia("(pointer: fine)").matches && canvas.requestPointerLock) canvas.requestPointerLock();
  hasLooked = true;
  playHint.style.display = "none";
}
canvas.addEventListener("click", () => {
  if (matchMedia("(pointer: fine)").matches) requestLook();
});
document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement === canvas) playHint.style.display = "none";
  else if (matchMedia("(pointer: fine)").matches) playHint.style.display = "block";
});
document.addEventListener("mousemove", event => {
  if (document.pointerLockElement !== canvas) return;
  player.yaw -= event.movementX * .0022;
  player.pitch = THREE.MathUtils.clamp(player.pitch - event.movementY * .0022, -1.48, 1.48);
});
canvas.addEventListener("pointerdown", event => {
  if (event.pointerType !== "touch") return;
  lastTouchLook = { id: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener("pointermove", event => {
  if (!lastTouchLook || event.pointerId !== lastTouchLook.id) return;
  const dx = event.clientX - lastTouchLook.x, dy = event.clientY - lastTouchLook.y;
  player.yaw -= dx * .006;
  player.pitch = THREE.MathUtils.clamp(player.pitch - dy * .006, -1.48, 1.48);
  lastTouchLook.x = event.clientX;
  lastTouchLook.y = event.clientY;
});
canvas.addEventListener("pointerup", event => { if (lastTouchLook?.id === event.pointerId) lastTouchLook = null; });
canvas.addEventListener("pointercancel", () => { lastTouchLook = null; });
canvas.addEventListener("contextmenu", event => event.preventDefault());
canvas.addEventListener("mousedown", event => {
  if (event.button === 0 && document.pointerLockElement === canvas) mineBlock();
  if (event.button === 2) placeBlock();
});
window.addEventListener("keydown", event => {
  const k = event.key.toLowerCase();
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) event.preventDefault();
  held.add(k);
  if (["1", "2", "3", "4"].includes(k)) selectSlot(Number(k) - 1);
  if (k === "f" && !event.repeat) toggleFlight();
  if (k === "escape" && !gamePaused) {
    if (document.pointerLockElement) document.exitPointerLock();
    showMenu("pause-menu");
  }
});
window.addEventListener("keyup", event => held.delete(event.key.toLowerCase()));
window.addEventListener("blur", () => held.clear());
document.querySelectorAll(".slot").forEach(slot => slot.addEventListener("click", () => selectSlot(Number(slot.dataset.slot))));
function toggleFlight() {
  flying = !flying;
  player.vy = 0;
  const button = document.querySelector("#mobile-fly");
  button.textContent = flying ? "FLY ON" : "FLY";
  button.setAttribute("aria-pressed", String(flying));
  showToast(flying ? "Flying enabled" : "Flying disabled");
}
function bindHold(button, action) {
  const start = event => { event.preventDefault(); touch[action] = true; };
  const stop = event => { event.preventDefault(); touch[action] = false; };
  button.addEventListener("pointerdown", start);
  button.addEventListener("pointerup", stop);
  button.addEventListener("pointercancel", stop);
  button.addEventListener("pointerleave", stop);
}
document.querySelectorAll("[data-hold]").forEach(button => bindHold(button, button.dataset.hold));
document.querySelector("#mobile-mine").addEventListener("click", mineBlock);
document.querySelector("#mobile-fly").addEventListener("click", toggleFlight);
document.querySelector("#mobile-place").addEventListener("click", placeBlock);
document.querySelector("#save-button").addEventListener("click", saveWorld);
document.querySelector("#reset-button").addEventListener("click", () => {
  if (!confirm("Start a fresh Pixelwild world? Your current saved world will stay until you save this new one.")) return;
  generateWorld();
  saveStatus.textContent = "New world";
  showToast("A new world awaits!");
});

const menuScreens = [...document.querySelectorAll(".menu-screen")];
let hasLoadedWorld = false;
function showMenu(id) {
  const wasPlaying = !gamePaused;
  gamePaused = true;
  held.clear();
  for (const action of Object.keys(touch)) touch[action] = false;
  if (wasPlaying && ["pause-menu", "world-menu", "main-menu"].includes(id)) saveWorld();
  if (document.pointerLockElement) document.exitPointerLock();
  menuScreens.forEach(screen => screen.classList.toggle("active", screen.id === id));
  if (id === "world-menu") refreshWorldMenu();
  if (id === "main-menu") {
    const hasSave = !!localStorage.getItem(SAVE_KEY);
    document.querySelector("#menu-continue").disabled = !hasSave;
    document.querySelector("#menu-continue").textContent = hasSave ? "Continue" : "No Saved World Yet";
    document.querySelector("#main-menu-status").textContent = hasSave ? "A world is saved on this device." : "Create your first world to get started.";
  }
}
function enterGame() {
  gamePaused = false;
  menuScreens.forEach(screen => screen.classList.remove("active"));
  hasLoadedWorld = true;
  resize();
  updatePlayer(0);
}
let optionsReturnMenu = "world-menu";
function readWorldOptions() {
  const density = Number(document.querySelector("#option-tree-density").value);
  return {
    name: document.querySelector("#option-world-name").value.trim().slice(0, 32) || "My World",
    seed: document.querySelector("#option-world-seed").value.trim().slice(0, 48),
    renderDistance: Number(document.querySelector("#option-render-distance").value),
    treeDensity: density,
    dayNight: document.querySelector("#option-day-night").checked
  };
}
function writeWorldOptions(settings = worldSettings) {
  document.querySelector("#option-world-name").value = settings.name ?? "My World";
  document.querySelector("#option-world-seed").value = settings.seed ?? "";
  document.querySelector("#option-render-distance").value = String(settings.renderDistance ?? 1);
  document.querySelector("#option-tree-density").value = String(settings.treeDensity ?? 1);
  document.querySelector("#option-day-night").checked = settings.dayNight !== false;
  updateDensityLabel();
}
function updateDensityLabel() {
  document.querySelector("#tree-density-value").textContent = ["None", "Sparse", "Normal", "Dense"][Number(document.querySelector("#option-tree-density").value)] ?? "Normal";
}
function openWorldOptions(returnTo) {
  optionsReturnMenu = returnTo || document.querySelector(".menu-screen.active")?.id || "world-menu";
  let settings = worldSettings;
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (saved?.settings) settings = { ...defaultWorldSettings, ...saved.settings };
  } catch {}
  writeWorldOptions(settings);
  showMenu("world-options");
}
function refreshWorldMenu() {
  const list = document.querySelector("#world-list");
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch {}
  if (!Array.isArray(saved?.blockEdits) && !Array.isArray(saved?.blocks)) {
    list.innerHTML = '<div class="empty-worlds">No worlds yet. Create a world to begin your adventure.</div>';
    return;
  }
  const settings = { ...defaultWorldSettings, ...(saved.settings ?? {}) };
  const card = document.createElement("article");
  card.className = "world-card";
  const info = document.createElement("div");
  const name = document.createElement("h3");
  name.textContent = settings.name;
  const detail = document.createElement("p");
  detail.textContent = "Seed: " + (settings.seed || "PIXELWILD") + " · Infinite world · Saved on this device";
  info.append(name, detail);
  const actions = document.createElement("div");
  actions.className = "world-card-actions";
  const play = document.createElement("button");
  play.className = "menu-button primary";
  play.textContent = "Play";
  play.addEventListener("click", () => { if (loadWorld()) enterGame(); });
  const options = document.createElement("button");
  options.className = "menu-button";
  options.textContent = "Options";
  options.addEventListener("click", openWorldOptions);
  const remove = document.createElement("button");
  remove.className = "menu-button";
  remove.textContent = "Delete";
  remove.addEventListener("click", () => {
    if (!confirm("Delete this saved world from this device? This cannot be undone.")) return;
    localStorage.removeItem(SAVE_KEY);
    refreshWorldMenu();
    showToast("Saved world deleted");
  });
  actions.append(play, options, remove);
  card.append(info, actions);
  list.replaceChildren(card);
}
function createWorldFromOptions() {
  worldSettings = readWorldOptions();
  worldSettings.seed = worldSettings.seed || Math.random().toString(36).slice(2, 10).toUpperCase();
  dayTime = .35;
  generateWorld();
  saveWorld();
  saveStatus.textContent = "New world";
  showToast("World created!");
  enterGame();
}
document.querySelector("#game-menu").addEventListener("click", () => showMenu("pause-menu"));
document.querySelector("#pause-resume").addEventListener("click", enterGame);
document.querySelector("#pause-save").addEventListener("click", saveWorld);
document.querySelector("#pause-options").addEventListener("click", () => openWorldOptions("pause-menu"));
document.querySelector("#pause-main-menu").addEventListener("click", () => showMenu("main-menu"));
document.querySelector("#menu-continue").addEventListener("click", () => {
  if (loadWorld()) enterGame();
  else showMenu("world-options");
});
document.querySelector("#menu-worlds").addEventListener("click", () => showMenu("world-menu"));
document.querySelector("#menu-new-world").addEventListener("click", openWorldOptions);
document.querySelector("#world-create").addEventListener("click", openWorldOptions);
document.querySelector("#world-back").addEventListener("click", () => showMenu("main-menu"));
document.querySelector("#options-back").addEventListener("click", () => showMenu(optionsReturnMenu));
document.querySelector("#option-tree-density").addEventListener("input", updateDensityLabel);
document.querySelector("#options-create").addEventListener("click", () => {
  if (localStorage.getItem(SAVE_KEY) && !confirm("Creating a new world will replace your one saved world on this device. Continue?")) return;
  createWorldFromOptions();
});
document.querySelector("#options-save").addEventListener("click", () => {
  const nextSettings = readWorldOptions();
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    if (Array.isArray(saved?.blockEdits) || Array.isArray(saved?.blocks)) nextSettings.seed = worldSettings.seed || "PIXELWILD";
  } catch {}
  worldSettings = nextSettings;
  ensureChunksAroundPlayer();
  rebuildWorld();
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(worldSettings));
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    if (saved) {
      saved.settings = worldSettings;
      localStorage.setItem(SAVE_KEY, JSON.stringify(saved));
    }
  } catch {}
  if (localStorage.getItem(SAVE_KEY)) saveWorld();
  showToast("World options saved");
  showMenu(optionsReturnMenu);
});

async function enterGameFullscreen() {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }
    if (screen.orientation?.lock) await screen.orientation.lock("landscape");
    return true;
  } catch {
    return false;
  }
}
const fullscreenButton = document.querySelector("#game-fullscreen");
fullscreenButton.addEventListener("click", async () => {
  if (document.fullscreenElement) {
    try { await document.exitFullscreen(); } catch {}
  } else {
    const entered = await enterGameFullscreen();
    if (!entered) showToast("Rotate your device and use browser fullscreen if available");
  }
});
document.addEventListener("fullscreenchange", () => {
  fullscreenButton.textContent = document.fullscreenElement ? "×" : "⛶";
  fullscreenButton.setAttribute("aria-label", document.fullscreenElement ? "Exit fullscreen" : "Enter fullscreen");
  requestAnimationFrame(resize);
});
document.querySelector("#landscape-button").addEventListener("click", async () => {
  const note = document.querySelector("#landscape-note");
  try {
    if (await enterGameFullscreen()) {
      if (screen.orientation?.lock) {
      note.textContent = "Landscape mode enabled.";
      } else note.textContent = "Please rotate your device sideways to continue.";
    } else note.textContent = "Please rotate your device sideways. Fullscreen is not supported here.";
  } catch {
    note.textContent = "Please rotate your device sideways. Automatic locking isn't supported here.";
  }
});
function frame(timestamp) {
  const dt = Math.min((timestamp - lastFrame) / 1000 || 0, .05);
  lastFrame = timestamp;
  if (!gamePaused) {
    updatePlayer(dt);
    updateDayNight(dt);
  }
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) toast.classList.remove("visible");
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
showMenu("main-menu");
resize();
requestAnimationFrame(frame);
