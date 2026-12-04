import {
  ROOMS,
  type ConnectResult,
  type JoinRoomResult,
  type Participant,
  type PresenceSnapshot,
  type RoomName,
} from "./types";

export { ROOMS };

export class ParticipantStore {
  private readonly participants = new Map<string, Participant>();
  private readonly pseudoOwners = new Map<string, string>();

  connect(socketId: string, rawPseudo: unknown): ConnectResult {
    if (typeof rawPseudo !== "string" || rawPseudo.trim() === "") {
      return { ok: false, error: "Veuillez saisir un pseudo." };
    }

    if (this.participants.has(socketId)) {
      return { ok: false, error: "Vous êtes déjà connecté." };
    }

    const pseudo = rawPseudo.trim();
    const pseudoKey = pseudo.toLocaleLowerCase("fr");
    if (this.pseudoOwners.has(pseudoKey)) {
      return { ok: false, error: "Ce pseudo est déjà utilisé." };
    }

    const participant: Participant = { pseudo, room: null };
    this.participants.set(socketId, participant);
    this.pseudoOwners.set(pseudoKey, socketId);
    return { ok: true, participant: { ...participant } };
  }

  joinRoom(socketId: string, rawRoom: unknown): JoinRoomResult {
    const participant = this.participants.get(socketId);
    if (!participant) {
      return { ok: false, error: "Connectez-vous avant de choisir une salle." };
    }

    if (!this.isRoomName(rawRoom)) {
      return { ok: false, error: "Cette salle n'existe pas." };
    }

    const previousRoom = participant.room;
    participant.room = rawRoom;
    return {
      ok: true,
      previousRoom,
      room: rawRoom,
      participant: { ...participant },
      members: this.getMembers(rawRoom),
    };
  }

  disconnect(socketId: string): Participant | null {
    const participant = this.participants.get(socketId);
    if (!participant) {
      return null;
    }

    this.participants.delete(socketId);
    this.pseudoOwners.delete(participant.pseudo.toLocaleLowerCase("fr"));
    return { ...participant };
  }

  getMembers(room: RoomName): string[] {
    return Array.from(this.participants.values())
      .filter((participant) => participant.room === room)
      .map((participant) => participant.pseudo)
      .sort((left, right) => left.localeCompare(right, "fr"));
  }

  getRoom(socketId: string): RoomName | null {
    return this.participants.get(socketId)?.room ?? null;
  }

  getPseudo(socketId: string): string | null {
    return this.participants.get(socketId)?.pseudo ?? null;
  }

  getPresence(): PresenceSnapshot {
    return {
      rooms: ROOMS.map((room) => ({ room, members: this.getMembers(room) })),
    };
  }

  private isRoomName(room: unknown): room is RoomName {
    return typeof room === "string" && ROOMS.some((candidate) => candidate === room);
  }
}
