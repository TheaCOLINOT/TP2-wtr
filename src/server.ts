import http from "node:http";
import express from "express";
import { Server } from "socket.io";
import { ParticipantStore } from "./participant-store";
import {
  ROOMS,
  type ClientToServerEvents,
  type InterServerEvents,
  type PollResults,
  type Poll,
  type RoomName,
  type ServerToClientEvents,
  type SocketData,
} from "./types";

function isRoomName(room: unknown): room is RoomName {
  return typeof room === "string" && ROOMS.some((candidate) => candidate === room);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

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
  const activePolls = new Map<RoomName, { poll: Poll; votes: Map<string, number> }>();
  const closedPollRooms = new Set<RoomName>();
  const animatorToken = process.env.ANIMATOR_TOKEN;

  function getPollResults(room: RoomName, activePoll: { poll: Poll; votes: Map<string, number> }): PollResults {
    const counts = activePoll.poll.choices.map(() => 0);
    for (const choiceIndex of activePoll.votes.values()) {
      counts[choiceIndex] += 1;
    }
    return {
      room,
      question: activePoll.poll.question,
      choices: [...activePoll.poll.choices],
      counts,
      totalVotes: activePoll.votes.size,
    };
  }

  function broadcastPollResults(room: RoomName, activePoll: { poll: Poll; votes: Map<string, number> }): PollResults {
    const results = getPollResults(room, activePoll);
    io.to(room).emit("poll:results", results);
    broadcastPollStatus(room, activePoll.poll, results);
    return results;
  }

  function broadcastPollStatus(
    room: RoomName,
    poll: Poll | null,
    results?: PollResults,
  ): void {
    for (const socketId of animatorSocketIds) {
      io.to(socketId).emit("animator:poll-status", { room, poll, results });
    }
  }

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
      if (!result.ok) {
        acknowledge?.(result);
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
      const activePoll = activePolls.get(result.room);
      let restoredPoll: Poll | undefined;
      let restoredResults: PollResults | undefined;
      let selectedChoice: number | undefined;
      if (activePoll) {
        const results = getPollResults(result.room, activePoll);
        const participantPseudo = participants.getPseudo(socket.id);
        const voterKey = participantPseudo?.toLocaleLowerCase("fr");
        selectedChoice = voterKey ? activePoll.votes.get(voterKey) : undefined;
        restoredPoll = {
          ...activePoll.poll,
          choices: [...activePoll.poll.choices],
        };
        restoredResults = results;
        socket.emit("poll:opened", {
          ...activePoll.poll,
          choices: [...activePoll.poll.choices],
          counts: [...results.counts],
          totalVotes: results.totalVotes,
        });
        socket.emit("poll:results", results);
      }
      acknowledge?.({
        ...result,
        poll: restoredPoll,
        results: restoredResults,
        selectedChoice,
      });
      broadcastAnimatorPresence();
    });

    socket.on("participant:vote", (choiceIndex, acknowledge) => {
      const room = participants.getRoom(socket.id);
      if (!room) {
        acknowledge?.({ ok: false, error: "Participant hors de la salle." });
        return;
      }

      const activePoll = activePolls.get(room);
      if (!activePoll) {
        acknowledge?.({
          ok: false,
          error: closedPollRooms.has(room)
            ? "Sondage clos."
            : "Aucun sondage ouvert dans cette salle.",
        });
        return;
      }

      if (
        typeof choiceIndex !== "number" ||
        !Number.isInteger(choiceIndex) ||
        choiceIndex < 0 ||
        choiceIndex >= activePoll.poll.choices.length
      ) {
        acknowledge?.({ ok: false, error: "Choix inconnu." });
        return;
      }

      const pseudo = participants.getPseudo(socket.id);
      if (!pseudo) {
        acknowledge?.({ ok: false, error: "Participant hors de la salle." });
        return;
      }

      const voterKey = pseudo.toLocaleLowerCase("fr");
      if (activePoll.votes.has(voterKey)) {
        acknowledge?.({ ok: false, error: "Vote déjà fait." });
        return;
      }

      activePoll.votes.set(voterKey, choiceIndex);
      broadcastPollResults(room, activePoll);
      acknowledge?.({ ok: true });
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
      for (const room of ROOMS) {
        const activePoll = activePolls.get(room);
        socket.emit("animator:poll-status", {
          room,
          poll: activePoll?.poll ?? null,
          results: activePoll ? getPollResults(room, activePoll) : undefined,
        });
      }
    });

    socket.on("animator:open-poll", (request, acknowledge) => {
      if (!animatorSocketIds.has(socket.id)) {
        acknowledge?.({
          ok: false,
          error: "Authentifiez-vous comme animateur avant d'ouvrir un sondage.",
        });
        return;
      }

      if (!isRecord(request)) {
        acknowledge?.({ ok: false, error: "Les données du sondage sont invalides." });
        return;
      }

      const { room, question, choices } = request;
      if (!isRoomName(room)) {
        acknowledge?.({ ok: false, error: "Cette salle n'existe pas." });
        return;
      }

      if (typeof question !== "string" || question.trim() === "") {
        acknowledge?.({
          ok: false,
          error: "La question du sondage ne peut pas être vide.",
        });
        return;
      }

      if (
        !Array.isArray(choices) ||
        choices.length < 2 ||
        choices.length > 4 ||
        !choices.every((choice) => typeof choice === "string" && choice.trim() !== "")
      ) {
        acknowledge?.({
          ok: false,
          error: "Un sondage doit contenir 2 à 4 choix non vides.",
        });
        return;
      }

      if (activePolls.has(room)) {
        acknowledge?.({
          ok: false,
          error: "Un sondage est déjà ouvert dans cette salle.",
        });
        return;
      }

      const poll: Poll = {
        room,
        question: question.trim(),
        choices: choices.map((choice) => choice.trim()),
      };
      const activePoll = { poll, votes: new Map<string, number>() };
      activePolls.set(room, activePoll);
      closedPollRooms.delete(room);
      io.to(room).emit("poll:opened", poll);
      broadcastPollStatus(room, poll, getPollResults(room, activePoll));
      acknowledge?.({ ok: true, poll: { ...poll, choices: [...poll.choices] } });
    });

    socket.on("animator:close-poll", (rawRoom, acknowledge) => {
      if (!animatorSocketIds.has(socket.id)) {
        acknowledge?.({
          ok: false,
          error: "Authentifiez-vous comme animateur avant de clôturer un sondage.",
        });
        return;
      }

      if (!isRoomName(rawRoom)) {
        acknowledge?.({ ok: false, error: "Cette salle n'existe pas." });
        return;
      }

      const activePoll = activePolls.get(rawRoom);
      if (!activePoll) {
        acknowledge?.({
          ok: false,
          error: "Aucun sondage ouvert dans cette salle.",
        });
        return;
      }

      const counts = activePoll.poll.choices.map(() => 0);
      for (const choiceIndex of activePoll.votes.values()) {
        counts[choiceIndex] += 1;
      }
      const results: PollResults = {
        ...activePoll.poll,
        choices: [...activePoll.poll.choices],
        counts,
        totalVotes: activePoll.votes.size,
      };

      activePolls.delete(rawRoom);
      closedPollRooms.add(rawRoom);
      io.to(rawRoom).emit("poll:closed", results);
      broadcastPollStatus(rawRoom, null, results);
      acknowledge?.({ ok: true, results });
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
