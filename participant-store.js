const ROOMS = ["Salle 1", "Salle 2", "Salle 3"];

class ParticipantStore {
  constructor() {
    this.participants = new Map();
    this.pseudoOwners = new Map();
  }

  connect(socketId, rawPseudo) {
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

    const participant = { pseudo, room: null };
    this.participants.set(socketId, participant);
    this.pseudoOwners.set(pseudoKey, socketId);
    return { ok: true, participant: { ...participant } };
  }

  joinRoom(socketId, room) {
    const participant = this.participants.get(socketId);
    if (!participant) {
      return { ok: false, error: "Connectez-vous avant de choisir une salle." };
    }

    if (!ROOMS.includes(room)) {
      return { ok: false, error: "Cette salle n'existe pas." };
    }

    const previousRoom = participant.room;
    participant.room = room;
    return {
      ok: true,
      previousRoom,
      room,
      participant: { ...participant },
      members: this.getMembers(room),
    };
  }

  disconnect(socketId) {
    const participant = this.participants.get(socketId);
    if (!participant) {
      return null;
    }

    this.participants.delete(socketId);
    this.pseudoOwners.delete(participant.pseudo.toLocaleLowerCase("fr"));
    return { ...participant };
  }

  getMembers(room) {
    return Array.from(this.participants.values())
      .filter((participant) => participant.room === room)
      .map((participant) => participant.pseudo)
      .sort((left, right) => left.localeCompare(right, "fr"));
  }
}

module.exports = { ParticipantStore, ROOMS };
