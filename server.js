const path = require("node:path");
const http = require("node:http");
const express = require("express");
const { Server } = require("socket.io");
const { ParticipantStore, ROOMS } = require("./participant-store");

function createServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const io = new Server(httpServer);
  const participants = new ParticipantStore();

  app.use(express.static(path.join(__dirname, "public")));

  function broadcastMembers(room) {
    const message = { room, members: participants.getMembers(room) };
    for (const [socketId, socket] of io.sockets.sockets) {
      const participant = participants.participants.get(socketId);
      if (participant && participant.room === room) {
        socket.emit("room:members", message);
      }
    }
  }

  io.on("connection", (socket) => {
    socket.on("participant:connect", (pseudo, acknowledge) => {
      const result = participants.connect(socket.id, pseudo);
      if (typeof acknowledge === "function") {
        acknowledge(result);
      }
      if (result.ok) {
        socket.emit("rooms", ROOMS);
      }
    });

    socket.on("participant:join-room", (room, acknowledge) => {
      const result = participants.joinRoom(socket.id, room);
      if (typeof acknowledge === "function") {
        acknowledge(result);
      }
      if (!result.ok) {
        return;
      }

      if (result.previousRoom && result.previousRoom !== room) {
        broadcastMembers(result.previousRoom);
      }
      broadcastMembers(room);
    });

    socket.on("disconnect", () => {
      const participant = participants.disconnect(socket.id);
      if (participant && participant.room) {
        broadcastMembers(participant.room);
      }
    });
  });

  return { httpServer, io };
}

if (require.main === module) {
  const { httpServer } = createServer();
  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, () => {
    console.log(`Sondages en direct disponible sur http://localhost:${port}`);
  });
}

module.exports = { createServer };
