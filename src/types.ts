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
  counts?: number[];
  totalVotes?: number;
}

export interface PollResults {
  room: RoomName;
  question: string;
  choices: string[];
  counts: number[];
  totalVotes: number;
}

export interface AnimatorPollStatus {
  room: RoomName;
  poll: Poll | null;
  results?: PollResults;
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
      poll?: Poll;
      results?: PollResults;
      selectedChoice?: number;
    }
  | { ok: false; error: string };

export type AuthenticationResult =
  | { ok: true }
  | { ok: false; error: string };

export type PollOpenResult =
  | { ok: true; poll: Poll }
  | { ok: false; error: string };

export type PollCloseResult =
  | { ok: true; results: PollResults }
  | { ok: false; error: string };

export type PollVoteResult =
  | { ok: true }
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
  "participant:vote": (
    choiceIndex: unknown,
    acknowledge?: (result: PollVoteResult) => void,
  ) => void;
  "animator:authenticate": (
    token: unknown,
    acknowledge?: (result: AuthenticationResult) => void,
  ) => void;
  "animator:open-poll": (
    request: unknown,
    acknowledge?: (result: PollOpenResult) => void,
  ) => void;
  "animator:close-poll": (
    room: unknown,
    acknowledge?: (result: PollCloseResult) => void,
  ) => void;
}

export interface ServerToClientEvents {
  rooms: (rooms: readonly RoomName[]) => void;
  "room:members": (message: RoomMembers) => void;
  "animator:presence": (snapshot: PresenceSnapshot) => void;
  "animator:poll-status": (status: AnimatorPollStatus) => void;
  "poll:opened": (poll: Poll) => void;
  "poll:results": (results: PollResults) => void;
  "poll:closed": (results: PollResults) => void;
}

export interface InterServerEvents {}

export interface SocketData {}
