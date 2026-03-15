const express = require("express");
const http = require("http");
const os = require("os");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8787;
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

// Map<roomId, { sender: Set<WebSocket>, receiver: Set<WebSocket> }>
const rooms = new Map();

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

function safeSend(ws, message) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function getRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, { sender: new Set(), receiver: new Set() });
  }
  return rooms.get(roomId);
}

function cleanupRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  if (room.sender.size === 0 && room.receiver.size === 0) {
    rooms.delete(roomId);
  }
}

function otherRole(role) {
  return role === "sender" ? "receiver" : "sender";
}

function broadcastToRole(roomId, role, payload) {
  const room = rooms.get(roomId);
  if (!room) return;
  for (const client of room[role]) {
    safeSend(client, payload);
  }
}

wss.on("connection", (ws) => {
  ws.roomId = null;
  ws.role = null;

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (_err) {
      safeSend(ws, { type: "error", message: "Invalid JSON" });
      return;
    }

    if (msg.type === "join") {
      const roomId = String(msg.room || "").trim();
      const role = msg.role === "sender" || msg.role === "receiver" ? msg.role : null;

      if (!roomId || !role) {
        safeSend(ws, { type: "error", message: "join requires room and role" });
        return;
      }

      ws.roomId = roomId;
      ws.role = role;

      const room = getRoom(roomId);
      room[role].add(ws);

      const hasPeer = room[otherRole(role)].size > 0;
      safeSend(ws, { type: "joined", room: roomId, role, hasPeer });
      broadcastToRole(roomId, otherRole(role), { type: "peer-joined", role });
      return;
    }

    if (!ws.roomId || !ws.role) {
      safeSend(ws, { type: "error", message: "Join a room first" });
      return;
    }

    if (msg.type === "offer" || msg.type === "answer" || msg.type === "candidate") {
      broadcastToRole(ws.roomId, otherRole(ws.role), {
        type: msg.type,
        sdp: msg.sdp,
        candidate: msg.candidate
      });
      return;
    }

    if (msg.type === "leave") {
      ws.close();
      return;
    }

    safeSend(ws, { type: "error", message: "Unsupported message type" });
  });

  ws.on("close", () => {
    if (!ws.roomId || !ws.role) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;

    room[ws.role].delete(ws);
    broadcastToRole(ws.roomId, otherRole(ws.role), { type: "peer-left", role: ws.role });
    cleanupRoom(ws.roomId);
  });
});

function getLocalIPv4() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name] || []) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return "127.0.0.1";
}

server.listen(PORT, "0.0.0.0", () => {
  const ip = getLocalIPv4();
  console.log(`Signaling server listening on http://0.0.0.0:${PORT}`);
  console.log(`Receiver page (Fire TV): http://${ip}:${PORT}/receiver.html?room=demo`);
  console.log(`WebSocket URL (extension): ws://${ip}:${PORT}/ws`);
});
