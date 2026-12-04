import http from "node:http";
import express from "express";
import { Server } from "socket.io";
import { ParticipantStore } from "./participant-store";
import {
  ROOMS,
  type ClientToServerEvents,
  type InterServerEvents,
  type ServerToClientEvents,
  type SocketData,
} from "./types";

export function createServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(httpServer, { transports: ["websocket"] });
  const participants = new ParticipantStore();
  const animatorSocketIds = new Set<string>();
  const animatorToken = process.env.ANIMATOR_TOKEN;

  function broadcastAnimatorPresence(): void {
    const snapshot = participants.getPresence();
    for (const socketId of animatorSocketIds) {
      io.to(socketId).emit("animator:presence", snapshot);
    }
  }

  io.on("connection", (socket) => {
    socket.on("participant:connect", (pseudo, acknowledge) => {
      const result = participants.connect(socket.id, pseudo);
      acknowledge?.(result);
      if (result.ok) {
        socket.emit("rooms", ROOMS);
      }
    });

    socket.on("participant:join-room", (room, acknowledge) => {
      const result = participants.joinRoom(socket.id, room);
      acknowledge?.(result);
      if (!result.ok) {
        return;
      }

      if (result.previousRoom && result.previousRoom !== result.room) {
        socket.leave(result.previousRoom);
        io.to(result.previousRoom).emit("room:members", {
          room: result.previousRoom,
          members: participants.getMembers(result.previousRoom),
        });
      }

      socket.join(result.room);
      io.to(result.room).emit("room:members", {
        room: result.room,
        members: result.members,
      });
      broadcastAnimatorPresence();
    });

    socket.on("animator:authenticate", (token, acknowledge) => {
      if (!animatorToken) {
        animatorSocketIds.delete(socket.id);
        acknowledge?.({ ok: false, error: "L'espace animateur n'est pas configuré." });
        return;
      }

      if (typeof token !== "string" || token !== animatorToken) {
        animatorSocketIds.delete(socket.id);
        acknowledge?.({ ok: false, error: "Token animateur invalide." });
        return;
      }

      animatorSocketIds.add(socket.id);
      acknowledge?.({ ok: true });
      socket.emit("animator:presence", participants.getPresence());
    });

    socket.on("disconnect", () => {
      animatorSocketIds.delete(socket.id);
      const participant = participants.disconnect(socket.id);
      if (participant?.room) {
        io.to(participant.room).emit("room:members", {
          room: participant.room,
          members: participants.getMembers(participant.room),
        });
        broadcastAnimatorPresence();
      }
    });
  });

  return { httpServer, io };
}

if (require.main === module) {
  const { httpServer } = createServer();
  const port = Number(process.env.PORT) || 3001;
  httpServer.listen(port, () => {
    console.log(`Serveur Socket.IO disponible sur le port ${port}`);
  });
}
