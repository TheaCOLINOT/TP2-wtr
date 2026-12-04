export const ROOMS = ["Salle 1", "Salle 2", "Salle 3"] as const;

export type RoomName = (typeof ROOMS)[number];

export interface Participant {
  pseudo: string;
  room: RoomName | null;
}

export interface RoomMembers {
  room: RoomName;
  members: string[];
}

export interface PresenceSnapshot {
  rooms: RoomMembers[];
}

export interface Poll {
  room: RoomName;
  question: string;
  choices: string[];
}

export type ConnectResult =
  | { ok: true; participant: Participant }
  | { ok: false; error: string };

export type JoinRoomResult =
  | {
      ok: true;
      previousRoom: RoomName | null;
      room: RoomName;
      participant: Participant;
      members: string[];
    }
  | { ok: false; error: string };

export type AuthenticationResult =
  | { ok: true }
  | { ok: false; error: string };

export type PollOpenResult =
  | { ok: true; poll: Poll }
  | { ok: false; error: string };

export interface ClientToServerEvents {
  "participant:connect": (
    pseudo: unknown,
    acknowledge?: (result: ConnectResult) => void,
  ) => void;
  "participant:join-room": (
    room: unknown,
    acknowledge?: (result: JoinRoomResult) => void,
  ) => void;
  "animator:authenticate": (
    token: unknown,
    acknowledge?: (result: AuthenticationResult) => void,
  ) => void;
  "animator:open-poll": (
    request: unknown,
    acknowledge?: (result: PollOpenResult) => void,
  ) => void;
}

export interface ServerToClientEvents {
  rooms: (rooms: readonly RoomName[]) => void;
  "room:members": (message: RoomMembers) => void;
  "animator:presence": (snapshot: PresenceSnapshot) => void;
  "poll:opened": (poll: Poll) => void;
}

export interface InterServerEvents {}

export interface SocketData {}
