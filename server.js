const express = require("express");
const WebSocket = require("ws");
const path = require("path");
const http = require("http");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Store active rooms and connections
const rooms = new Map();
const connections = new Map();

// ✅ Serve static files from root folder
app.use(express.static(path.join(__dirname)));
app.use(express.json());

// API Routes
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.get("/room", (req, res) => {
  res.sendFile(path.join(__dirname, "room.html"));
});

// ✅ WebSocket handling
wss.on("connection", (ws, req) => {
  console.log("New WebSocket connection from:", req.socket.remoteAddress);

  // Connection heartbeat
  ws.isAlive = true;
  ws.on("pong", () => (ws.isAlive = true));

  ws.on("message", (message) => {
    try {
      const data = JSON.parse(message.toString());
      handleMessage(ws, data);
    } catch (error) {
      console.error("Invalid JSON message:", error);
      ws.send(
        JSON.stringify({ type: "error", message: "Invalid message format" })
      );
    }
  });

  ws.on("close", () => handleDisconnection(ws));
  ws.on("error", (error) => console.error("WebSocket error:", error));

  // Welcome message
  ws.send(JSON.stringify({ type: "connected", message: "Connected to server" }));
});

// ✅ Main message handler
function handleMessage(ws, data) {
  switch (data.type) {
    case "ping":
      ws.send(JSON.stringify({ type: "pong", timestamp: data.timestamp }));
      break;
    case "join-room":
      handleJoinRoom(ws, data);
      break;
    case "join-response":
      handleJoinResponse(ws, data);
      break;
    case "webrtc-offer":
    case "webrtc-answer":
    case "webrtc-ice":
      relayWebRTCMessage(ws, data);
      break;
    case "chat-message":
      handleChatMessage(ws, data);
      break;
    case "leave-room":
      handleLeaveRoom(ws, data);
      break;
    default:
      console.log("Unknown message type:", data.type);
  }
}

// ✅ Updated join-room handler
function handleJoinRoom(ws, data) {
  const { roomCode, userId, userName, role } = data;

  // Always create room if not present
  if (!rooms.has(roomCode)) {
    rooms.set(roomCode, {
      code: roomCode,
      host: null,
      participants: new Map(),
      chatHistory: [],
      created: new Date(),
    });
    console.log(`Room ${roomCode} created.`);
  }

  const room = rooms.get(roomCode);
  const connection = { ws, userId, userName, role, roomCode };
  connections.set(ws, connection);

  if (role === "host") {
    // Set this user as host
    room.host = connection;
    room.participants.set(userId, connection);

    ws.send(
      JSON.stringify({
        type: "room-joined",
        roomCode,
        role: "host",
        participants: Array.from(room.participants.values())
          .filter((p) => p.userId !== userId)
          .map((p) => ({
            userId: p.userId,
            userName: p.userName,
            role: p.role,
            isHost: p.role === "host",
          })),
        chatHistory: room.chatHistory,
      })
    );

    // Notify all waiting guests that host has joined
    broadcastToRoom(
      room,
      {
        type: "host-joined",
        message: `Host ${userName} has joined the room.`,
      },
      ws
    );

    console.log(`Host ${userName} created/joined room ${roomCode}`);
  } else if (role === "guest") {
    // Add guest even if no host present
    room.participants.set(userId, connection);

    ws.send(
      JSON.stringify({
        type: "room-joined",
        roomCode,
        role: "guest",
        participants: Array.from(room.participants.values())
          .filter((p) => p.userId !== userId)
          .map((p) => ({
            userId: p.userId,
            userName: p.userName,
            role: p.role,
            isHost: p.role === "host",
          })),
        chatHistory: room.chatHistory,
        waitingForHost: !room.host, // let frontend know if host is missing
      })
    );

    // Notify host if present
    if (room.host && room.host.ws.readyState === WebSocket.OPEN) {
      room.host.ws.send(
        JSON.stringify({
          type: "guest-joined",
          userId,
          userName,
          roomCode,
        })
      );
    }

    console.log(
      `Guest ${userName} joined room ${roomCode} ${
        room.host ? "(host present)" : "(waiting for host)"
      }`
    );
  }
}

function handleJoinResponse(ws, data) {
  const { requestId, approved } = data;
  const hostConnection = connections.get(ws);
  if (!hostConnection || hostConnection.role !== "host") return;

  const room = rooms.get(hostConnection.roomCode);
  if (!room) return;

  let guestConnection = null;
  for (let conn of connections.values()) {
    if (conn.requestId === requestId) {
      guestConnection = conn;
      break;
    }
  }
  if (!guestConnection) return;

  if (approved) {
    room.participants.set(guestConnection.userId, guestConnection);
    guestConnection.status = "approved";
    delete guestConnection.requestId;

    guestConnection.ws.send(
      JSON.stringify({
        type: "room-joined",
        roomCode: room.code,
        role: "guest",
        participants: Array.from(room.participants.values())
          .filter((p) => p.userId !== guestConnection.userId)
          .map((p) => ({
            userId: p.userId,
            userName: p.userName,
            role: p.role,
            isHost: p.role === "host",
          })),
        chatHistory: room.chatHistory,
      })
    );

    broadcastToRoom(
      room,
      {
        type: "participant-joined",
        userId: guestConnection.userId,
        userName: guestConnection.userName,
        role: guestConnection.role,
        isHost: false,
      },
      guestConnection.ws
    );

    console.log(
      `Guest ${guestConnection.userName} approved for room ${room.code}`
    );
  } else {
    guestConnection.ws.send(
      JSON.stringify({
        type: "join-declined",
        message: "Host declined your request",
      })
    );
  }
}

function relayWebRTCMessage(ws, data) {
  const sender = connections.get(ws);
  if (!sender) return;

  const room = rooms.get(sender.roomCode);
  if (!room) return;

  const target = room.participants.get(data.targetUserId);
  if (target) {
    const relayData = { ...data, fromUserId: sender.userId };
    delete relayData.targetUserId;
    target.ws.send(JSON.stringify(relayData));
  }
}

function handleChatMessage(ws, data) {
  const sender = connections.get(ws);
  if (!sender) return;

  const room = rooms.get(data.roomCode);
  if (!room) return;

  const chatMessage = {
    type: "chat-message",
    userId: data.userId,
    userName: data.userName,
    message: data.message,
    timestamp: data.timestamp || new Date().toISOString(),
  };

  room.chatHistory.push(chatMessage);
  if (room.chatHistory.length > 50) room.chatHistory.shift();

  broadcastToRoom(room, chatMessage);
}

function handleLeaveRoom(ws) {
  const connection = connections.get(ws);
  if (!connection) return;

  const room = rooms.get(connection.roomCode);
  if (!room) return;

  room.participants.delete(connection.userId);
  if (connection.role === "host") {
    broadcastToRoom(room, {
      type: "room-closed",
      message: "Host left the room",
    });
    rooms.delete(connection.roomCode);
  } else {
    broadcastToRoom(room, {
      type: "participant-left",
      userId: connection.userId,
      userName: connection.userName,
    });
  }

  connections.delete(ws);
}

function handleDisconnection(ws) {
  handleLeaveRoom(ws);
}

function broadcastToRoom(room, message, excludeWs = null) {
  const messageStr = JSON.stringify(message);
  room.participants.forEach((conn) => {
    if (conn.ws !== excludeWs && conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(messageStr);
    }
  });
}

// ✅ Heartbeat for WebSocket stability
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
