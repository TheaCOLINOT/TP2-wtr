const socket = io("http://localhost:3001", { transports: ["websocket"] });

const loginPanel = document.querySelector("#login-panel");
const loginForm = document.querySelector("#login-form");
const pseudoInput = document.querySelector("#pseudo");
const loginMessage = document.querySelector("#login-message");
const participantPanel = document.querySelector("#participant-panel");
const connectionMessage = document.querySelector("#connection-message");
const roomList = document.querySelector("#room-list");
const roomMessage = document.querySelector("#room-message");
const membersPanel = document.querySelector("#members-panel");
const membersTitle = document.querySelector("#members-title");
const membersCount = document.querySelector("#members-count");
const membersList = document.querySelector("#members-list");

let pseudo = "";
let activeRoom = null;
let connected = false;

socket.on("connect", () => {
  connected = true;
});

socket.on("disconnect", () => {
  connected = false;
  activeRoom = null;
  participantPanel.hidden = true;
  membersPanel.hidden = true;
  loginPanel.hidden = false;
  loginMessage.textContent = "Connexion interrompue. Reconnectez-vous pour rejoindre une salle.";
});

socket.on("rooms", (rooms) => {
  roomList.replaceChildren();
  for (const room of rooms) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "room-button";
    button.textContent = room;
    button.addEventListener("click", () => joinRoom(room));
    roomList.append(button);
  }
});

socket.on("room:members", ({ room, members }) => {
  if (room === activeRoom) {
    renderMembers(room, members);
  }
});

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  loginMessage.textContent = "";
  if (!connected) {
    loginMessage.textContent = "Connexion au serveur en cours. Réessayez dans un instant.";
    return;
  }

  socket.emit("participant:connect", pseudoInput.value, (result) => {
    if (!result.ok) {
      loginMessage.textContent = result.error;
      return;
    }

    pseudo = result.participant.pseudo;
    connectionMessage.textContent = `Connecté en tant que ${pseudo}.`;
    loginPanel.hidden = true;
    participantPanel.hidden = false;
  });
});

function joinRoom(room) {
  roomMessage.textContent = "";
  socket.emit("participant:join-room", room, (result) => {
    if (!result.ok) {
      roomMessage.textContent = result.error;
      return;
    }
    activeRoom = result.room;
    renderMembers(result.room, result.members);
  });
}

function renderMembers(room, members) {
  membersTitle.textContent = `Présents dans ${room}`;
  membersCount.textContent = `${members.length} ${members.length === 1 ? "participant" : "participants"}`;
  membersList.replaceChildren();

  for (const member of members) {
    const item = document.createElement("li");
    item.textContent = member;
    membersList.append(item);
  }

  membersPanel.hidden = false;
}
