"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Load shared map geometry and movement/collision config for authoritative open-world sync
global.window = global;
require("./public/js/wirye_map.js");
require("./public/js/movement_config.js");
const WIRYE_MAP = global.WIRYE_MAP;
const MOVEMENT_CONFIG = global.MOVEMENT_CONFIG;

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");
const DIST_WIKI_PATH = path.join(__dirname, "dist", "index.html");
const DEFAULT_HOME_IS_WIKI = process.env.DEFAULT_HOME === "wiki";
const MAX_WS_BUF_BYTES = 131072; // 128KB per-socket frame buffer cap

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

// =============================================================================
// 1. ZERO-DEPENDENCY RFC 6455 WEBSOCKET HELPER
// =============================================================================
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function wsSend(socket, obj) {
  if (!socket || socket.destroyed || !socket.writable) return;
  const payload = Buffer.from(JSON.stringify(obj), "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  try {
    socket.write(Buffer.concat([header, payload]));
  } catch (_) {}
}

function wsSendPing(socket) {
  if (!socket || socket.destroyed || !socket.writable) return;
  try {
    socket.write(Buffer.from([0x89, 0x00]));
  } catch (_) {}
}

function wsSendPong(socket, data) {
  if (!socket || socket.destroyed || !socket.writable) return;
  const header = Buffer.from([0x8a, data.length & 0x7f]);
  try {
    socket.write(Buffer.concat([header, data]));
  } catch (_) {}
}

function parseWsFrames(buffer, onMessage, onPing, onPong, onClose) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let pos = offset + 2;

    if (payloadLen === 126) {
      if (pos + 2 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (payloadLen === 127) {
      if (pos + 8 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(pos));
      pos += 8;
    }

    if (payloadLen > MAX_WS_BUF_BYTES) {
      onClose();
      return Buffer.alloc(0);
    }

    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + payloadLen > buffer.length) break;

    let payload = buffer.subarray(pos + maskLen, pos + maskLen + payloadLen);
    if (masked) {
      const mask = buffer.subarray(pos, pos + 4);
      const unmasked = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) unmasked[i] = payload[i] ^ mask[i & 3];
      payload = unmasked;
    }

    offset = pos + maskLen + payloadLen;

    if (opcode === 0x8) {
      onClose();
      return Buffer.alloc(0);
    } else if (opcode === 0x9) {
      onPing(payload);
    } else if (opcode === 0xa) {
      if (onPong) onPong(payload);
    } else if (opcode === 0x1) {
      try {
        onMessage(JSON.parse(payload.toString("utf8")));
      } catch (_) {}
    }
  }
  return offset > 0 ? buffer.subarray(offset) : buffer;
}

// =============================================================================
// 2. SINGLE OPEN-WORLD STATE (PLAYERS + SHARED MONSTERS + BOSS)
// =============================================================================
const clients = new Map(); // id -> { id, socket, player, lastAlive }
const spawnPoints = WIRYE_MAP.getMonsterSpawnPoints();
let nextMonsterId = 1;
const monsters = new Map();
let bossRespawnAt = 0;

function getInWorldCount() {
  let n = 0;
  for (const c of clients.values()) {
    if (c.player) n++;
  }
  return n;
}

function isTooCloseToMonster(mx, my, minDist = 340) {
  const minSq = minDist * minDist;
  for (const m of monsters.values()) {
    const dx = m.x - mx, dy = m.y - my;
    if (dx * dx + dy * dy < minSq) return true;
  }
  return false;
}

const MONSTER_TYPES = [
  { kind: "slime", name: "변이 슬라임", hp: 155, dmg: 34, spd: 2.3, xp: 30, r: 16 },
  { kind: "wolf", name: "촉수 마견", hp: 230, dmg: 50, spd: 3.1, xp: 50, r: 18 },
  { kind: "golem", name: "균열 골렘", hp: 390, dmg: 72, spd: 1.85, xp: 90, r: 22 },
  { kind: "boss", name: "거대 랍스터 괴수", hp: 1500, dmg: 105, spd: 2.6, xp: 360, r: 34 }
];

function spawnNormalMonsterAt(mx, my) {
  const roll = Math.random();
  const idx = my < 15000 ? (roll < 0.35 ? 1 : 2) : roll < 0.5 ? 0 : 1;
  const t = MONSTER_TYPES[idx];
  const id = "m" + nextMonsterId++;
  monsters.set(id, {
    id, ...t, x: Math.round(mx), y: Math.round(my), maxHp: t.hp,
    stun: 0, slow: 0, vx: 0, vy: 0, phase: Math.random() * 6,
    attackers: new Map()
  });
}

function ensureMonsters() {
  const living = [];
  for (const c of clients.values()) {
    if (c.player && !c.player.dead) living.push(c.player);
  }
  const nearTarget = living.length <= 1 ? 5 : living.length <= 3 ? 3 : 2;

  if (living.length > 0 && monsters.size > 16) {
    for (const [id, m] of monsters) {
      if (m.kind === "boss") continue;
      let nearestSq = Infinity;
      for (const p of living) {
        const dx = m.x - p.x, dy = m.y - p.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < nearestSq) nearestSq = dSq;
      }
      if (nearestSq > 2900 * 2900) {
        monsters.delete(id);
        if (monsters.size <= 16) break;
      }
    }
  }

  const multiCap = 13 + living.length * nearTarget;
  if (living.length >= 2 && monsters.size > multiCap) {
    for (const [id, m] of monsters) {
      if (m.kind === "boss") continue;
      let nearestSq = Infinity;
      for (const p of living) {
        const dx = m.x - p.x, dy = m.y - p.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < nearestSq) nearestSq = dSq;
      }
      if (nearestSq > 2400 * 2400) {
        monsters.delete(id);
        if (monsters.size <= multiCap) break;
      }
    }
  }

  let normalCount = 0;
  let hasBoss = false;
  for (const m of monsters.values()) {
    if (m.kind === "boss") hasBoss = true;
    else normalCount++;
  }

  let tries = 0;
  while (normalCount < 12 && tries++ < 180) {
    const pt = spawnPoints[Math.floor(Math.random() * spawnPoints.length)];
    if (!pt) break;
    const mx = pt.x + (Math.random() - 0.5) * 40;
    const my = pt.y + (Math.random() - 0.5) * 40;
    if (WIRYE_MAP.isSolid(mx, my, 20) || WIRYE_MAP.isSafeZone(mx, my)) continue;
    if (isTooCloseToMonster(mx, my, 340)) continue;
    spawnNormalMonsterAt(mx, my);
    normalCount++;
  }

  for (const p of living) {
    let nearCount = 0;
    for (const m of monsters.values()) {
      if (m.kind === "boss") continue;
      if (Math.hypot(m.x - p.x, m.y - p.y) <= 2100) nearCount++;
    }
    let playerTries = 0;
    while (nearCount < nearTarget && monsters.size < 28 && playerTries++ < 24) {
      const pt = WIRYE_MAP.findSpawnNear(p.x, p.y, 750, 1950, 22);
      if (!pt || isTooCloseToMonster(pt.x, pt.y, 340)) continue;
      spawnNormalMonsterAt(pt.x, pt.y);
      nearCount++;
    }
  }

  if (!hasBoss && Date.now() >= bossRespawnAt) {
    const b = MONSTER_TYPES[3];
    const id = "boss_" + nextMonsterId++;
    monsters.set(id, {
      id, ...b, x: WIRYE_MAP.BOSS_X, y: WIRYE_MAP.BOSS_Y, maxHp: b.hp,
      stun: 0, slow: 0, vx: 0, vy: 0, phase: 0, slamCd: 70,
      attackers: new Map()
    });
  }
}
ensureMonsters();

function broadcast(obj, excludeId) {
  for (const [id, c] of clients) {
    if (id !== excludeId) wsSend(c.socket, obj);
  }
}

// 20Hz Authoritative World Tick (monsters AI + boss slam + state snapshot)
let serverTick = 0;
const worldInterval = setInterval(() => {
  serverTick++;
  if (clients.size === 0) return;

  if (serverTick % 60 === 0) ensureMonsters();

  const activePlayers = [];
  for (const c of clients.values()) {
    if (c.player && !c.player.dead) activePlayers.push(c.player);
  }

  for (const m of monsters.values()) {
    if (m.stun > 0) m.stun--;
    if (m.slow > 0) m.slow--;

    if (Math.abs(m.vx) > 0.1 || Math.abs(m.vy) > 0.1) {
      MOVEMENT_CONFIG.moveWithSlide(m, m.vx, m.vy, WIRYE_MAP.isSolid, m.r * 0.65);
      m.vx *= 0.72;
      m.vy *= 0.72;
    }

    if (m.stun === 0) {
      let nearest = null, bestD = m.kind === "boss" ? 460 : 340;
      for (const p of activePlayers) {
        if (WIRYE_MAP.isSafeZone(p.x, p.y)) continue;
        const d = Math.hypot(p.x - m.x, p.y - m.y);
        if (d < bestD) { bestD = d; nearest = p; }
      }
      const stepSpd = m.spd * 2.7 * (m.slow > 0 ? 0.5 : 1);
      if (nearest && bestD > m.r + 16) {
        const nx = (nearest.x - m.x) / bestD;
        const ny = (nearest.y - m.y) / bestD;
        MOVEMENT_CONFIG.moveWithSlide(m, nx * stepSpd, ny * stepSpd, WIRYE_MAP.isSolid, m.r * 0.65);
      } else {
        const wx = Math.cos(serverTick * 0.05 + m.phase) * stepSpd * 0.35;
        const wy = Math.sin(serverTick * 0.06 + m.phase) * stepSpd * 0.35;
        MOVEMENT_CONFIG.moveWithSlide(m, wx, wy, WIRYE_MAP.isSolid, m.r * 0.65);
      }

      if (m.kind === "boss") {
        if (typeof m.slamCd !== "number") m.slamCd = 70;
        if (m.slamCd > 0) m.slamCd--;
        if (m.slamCd <= 0 && nearest && bestD <= 230) {
          m.slamCd = 76;
          broadcast({
            type: "boss_slam",
            mid: m.id,
            x: Math.round(m.x),
            y: Math.round(m.y),
            r: 135,
            dmg: 95
          });
        }
      }
    }
  }

  // Compact snapshot broadcast (includes lastFlipX for crisp 8-frame facing sync)
  const playerSnap = [];
  for (const c of clients.values()) {
    if (!c.player) continue;
    const p = c.player;
    playerSnap.push({
      id: c.id, charId: p.charId, nick: p.nick,
      x: Math.round(p.x), y: Math.round(p.y), dir: p.dir,
      lastFlipX: !!p.lastFlipX, moving: !!p.moving,
      hp: Math.round(p.hp), maxHp: Math.round(p.maxHp), lvl: p.lvl || 1,
      giraffe: !!p.giraffe, berserk: !!p.berserk, dodge: !!p.dodge, dashing: !!p.dashing, dead: !!p.dead
    });
  }
  const monsterSnap = [];
  for (const m of monsters.values()) {
    monsterSnap.push({
      id: m.id, kind: m.kind, name: m.name,
      x: Math.round(m.x), y: Math.round(m.y),
      hp: Math.round(m.hp), maxHp: m.maxHp, r: m.r, dmg: m.dmg, xp: m.xp,
      stun: m.stun > 0 ? 1 : 0, slow: m.slow > 0 ? 1 : 0
    });
  }

  broadcast({ type: "world", players: playerSnap, monsters: monsterSnap });
}, 50);

// Heartbeat interval (20s WS ping + prune stale sockets > 50s silent)
const heartbeatInterval = setInterval(() => {
  const now = Date.now();
  for (const c of clients.values()) {
    if (now - c.lastAlive > 50000) {
      if (c._cleanup) c._cleanup();
    } else {
      wsSendPing(c.socket);
    }
  }
}, 20000);

// =============================================================================
// 3. HTTP SERVER + WEBSOCKET UPGRADE
// =============================================================================
const server = http.createServer((req, res) => {
  setCorsHeaders(res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const urlPath = (req.url || "/").split("?")[0];
  if (urlPath === "/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({
      ok: true,
      service: "novel-game-wirye",
      version: 2,
      players: getInWorldCount(),
      connections: clients.size,
      monsters: monsters.size,
      uptimeSec: Math.floor(process.uptime())
    }));
    return;
  }

  if (urlPath === "/wiki" || urlPath === "/wiki/") {
    fs.readFile(DIST_WIKI_PATH, "utf8", (err, html) => {
      if (err) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Wiki bundle not built yet");
        return;
      }
      const injected = html.replace(
        "<head>",
        "<head>\n  <script>window.DEFAULT_GAME_SERVER_URL = location.origin;</script>"
      );
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(injected);
    });
    return;
  }

  if (urlPath === "/" && DEFAULT_HOME_IS_WIKI && fs.existsSync(DIST_WIKI_PATH)) {
    fs.readFile(DIST_WIKI_PATH, "utf8", (err, html) => {
      if (err) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Error loading wiki bundle");
        return;
      }
      const injected = html.replace(
        "<head>",
        "<head>\n  <script>window.DEFAULT_GAME_SERVER_URL = location.origin;</script>"
      );
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(injected);
    });
    return;
  }

  let filePath = path.join(PUBLIC_DIR, urlPath === "/" ? "index.html" : urlPath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); res.end("Forbidden"); return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(data);
  });
});

server.on("upgrade", (req, socket) => {
  const key = req.headers["sec-websocket-key"];
  if (!key) { socket.destroy(); return; }

  const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\n" +
    "Connection: Upgrade\r\n" +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const id = "u_" + crypto.randomBytes(4).toString("hex");
  const client = { id, socket, player: null, lastAlive: Date.now(), _cleanup: null };
  clients.set(id, client);

  // Send immediate welcome with live in-world player count for select screen
  wsSend(socket, { type: "welcome", id, online: getInWorldCount() });

  let buf = Buffer.alloc(0);

  const cleanup = () => {
    if (!clients.has(id)) return;
    const nick = client.player ? client.player.nick : null;
    clients.delete(id);
    if (nick) {
      broadcast({ type: "system", text: `${nick}님이 퇴장했습니다.` });
      broadcast({ type: "online_count", count: getInWorldCount() });
    }
    try { socket.destroy(); } catch (_) {}
  };
  client._cleanup = cleanup;

  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    if (buf.length > MAX_WS_BUF_BYTES) {
      cleanup();
      return;
    }
    buf = parseWsFrames(
      buf,
      (msg) => {
        if (!msg || typeof msg.type !== "string") return;
        client.lastAlive = Date.now();

        if (msg.type === "ping") {
          wsSend(socket, { type: "pong", t: msg.t || Date.now(), online: getInWorldCount() });
        } else if (msg.type === "join") {
          const nick = String(msg.nick || "플레이어").slice(0, 12);
          const dir = String(msg.dir || "down");
          client.player = {
            id,
            charId: String(msg.charId || "choi_yul"),
            nick,
            x: Number(msg.x) || WIRYE_MAP.SPAWN_X,
            y: Number(msg.y) || WIRYE_MAP.SPAWN_Y,
            dir,
            lastFlipX: typeof msg.lastFlipX === "boolean" ? msg.lastFlipX : dir === "left",
            moving: false,
            hp: Number(msg.hp) || 1000, maxHp: Number(msg.maxHp) || 1000,
            lvl: Math.max(1, Number(msg.lvl) || 1),
            giraffe: false, berserk: false, dodge: false, dashing: false, dead: false
          };
          ensureMonsters();
          const count = getInWorldCount();
          wsSend(socket, { type: "welcome", id, online: count });
          broadcast({ type: "online_count", count });
          broadcast({ type: "system", text: `[입장] ${nick}님이 위례솔중학교에 도착했습니다.` });
        } else if (msg.type === "leave") {
          if (client.player) {
            const nick = client.player.nick;
            client.player = null;
            broadcast({ type: "online_count", count: getInWorldCount() });
            broadcast({ type: "system", text: `${nick}님이 캐릭터 선택으로 이동했습니다.` }, id);
          }
        } else if (msg.type === "state" && client.player) {
          const p = client.player;
          p.x = Math.max(20, Math.min(WIRYE_MAP.WORLD_W - 20, Number(msg.x) || p.x));
          p.y = Math.max(20, Math.min(WIRYE_MAP.WORLD_H - 20, Number(msg.y) || p.y));
          p.dir = msg.dir || p.dir;
          if (typeof msg.lastFlipX === "boolean") p.lastFlipX = msg.lastFlipX;
          p.moving = !!msg.moving;
          p.hp = Number(msg.hp) ?? p.hp;
          p.maxHp = Number(msg.maxHp) || p.maxHp;
          p.lvl = Number(msg.lvl) || 1;
          p.giraffe = !!msg.giraffe;
          p.berserk = !!msg.berserk;
          p.dodge = !!msg.dodge;
          p.dashing = !!msg.dashing;
          p.dead = !!msg.dead;
        } else if (msg.type === "skill" && client.player) {
          broadcast({
            type: "skill", from: id, charId: msg.charId, isUlt: !!msg.isUlt,
            x: msg.x, y: msg.y, dx: msg.dx, dy: msg.dy, mag: msg.mag
          }, id);
        } else if (msg.type === "trail_spawn" && client.player) {
          broadcast({
            type: "trail_spawn",
            from: id,
            nick: client.player.nick,
            kind: msg.kind === "obstacle" ? "obstacle" : "clone",
            charId: String(msg.charId || client.player.charId),
            dir: msg.dir || "down",
            lastFlipX: typeof msg.lastFlipX === "boolean" ? msg.lastFlipX : msg.dir === "left",
            x: Math.round(Number(msg.x) || client.player.x),
            y: Math.round(Number(msg.y) || client.player.y)
          }, id);
        } else if (msg.type === "hit_monster" && client.player) {
          const m = monsters.get(msg.mid);
          if (!m) return;
          const dmg = Math.max(1, Math.min(800, Number(msg.dmg) || 0));
          m.hp -= dmg;
          if (!m.attackers) m.attackers = new Map();
          const now = Date.now();
          m.attackers.set(id, now);
          if (msg.stun) m.stun = Math.max(m.stun, Math.round(Number(msg.stun) / 3));
          if (msg.slow) m.slow = Math.max(m.slow, Math.round(Number(msg.slow) / 3));
          if (msg.kx) m.vx += Number(msg.kx) * 1.4;
          if (msg.ky) m.vy += Number(msg.ky) * 1.4;
          if (m.hp <= 0) {
            const rewardedIds = new Set([id]);
            for (const [aid, ts] of m.attackers) {
              if (now - ts <= 12000) rewardedIds.add(aid);
            }
            if (m.kind === "boss") {
              for (const [cid, c] of clients) {
                if (c.player && !c.player.dead && Math.hypot(c.player.x - m.x, c.player.y - m.y) <= 700) {
                  rewardedIds.add(cid);
                }
              }
              bossRespawnAt = now + 20000;
              broadcast({ type: "system", text: `[보스 처치] ${client.player.nick}님이 위례 중앙광장 [거대 랍스터 괴수]를 처치했습니다!` });
            }
            monsters.delete(m.id);
            const killedPayload = {
              type: "monster_killed",
              mid: m.id,
              kind: m.kind,
              name: m.name,
              x: Math.round(m.x),
              y: Math.round(m.y),
              xp: m.xp,
              killerId: id,
              killerNick: client.player.nick
            };
            const fxPayload = {
              type: "monster_fx",
              mid: m.id,
              kind: m.kind,
              x: Math.round(m.x),
              y: Math.round(m.y)
            };
            for (const [cid, c] of clients) {
              if (rewardedIds.has(cid)) wsSend(c.socket, killedPayload);
              else if (c.player) wsSend(c.socket, fxPayload);
            }
          }
        } else if (msg.type === "hit_player" && client.player) {
          const target = clients.get(msg.tid);
          if (!target || !target.player || target.player.dead) return;
          if (WIRYE_MAP.isSafeZone(target.player.x, target.player.y)) return; // Safe zone protects!
          wsSend(target.socket, {
            type: "pvp_hit",
            fromNick: client.player.nick,
            dmg: Math.max(1, Math.min(500, Number(msg.dmg) || 0)),
            stun: Number(msg.stun) || 0,
            slow: Number(msg.slow) || 0,
            kx: Number(msg.kx) || 0,
            ky: Number(msg.ky) || 0
          });
        } else if (msg.type === "heal_ally" && client.player) {
          broadcast({
            type: "ally_heal", fromNick: client.player.nick,
            x: msg.x, y: msg.y, r: Number(msg.r) || 165, amt: Number(msg.amt) || 260
          }, id);
        } else if (msg.type === "chat" && client.player) {
          const text = String(msg.text || "").trim().slice(0, 80);
          if (text) broadcast({ type: "chat", nick: client.player.nick, text });
        }
      },
      (pingData) => {
        client.lastAlive = Date.now();
        wsSendPong(socket, pingData);
      },
      () => {
        client.lastAlive = Date.now();
      },
      cleanup
    );
  });

  socket.on("close", cleanup);
  socket.on("error", cleanup);
});

function gracefulShutdown() {
  clearInterval(worldInterval);
  clearInterval(heartbeatInterval);
  for (const c of clients.values()) {
    try { c.socket.destroy(); } catch (_) {}
  }
  clients.clear();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on("SIGTERM", gracefulShutdown);
process.on("SIGINT", gracefulShutdown);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[소설게임] 실시간 오픈월드 서버 실행 중 (port=${PORT}, home=${DEFAULT_HOME_IS_WIKI ? "wiki" : "game"})`);
});
