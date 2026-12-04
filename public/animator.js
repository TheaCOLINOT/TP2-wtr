const socket = io("http://localhost:3001", { transports: ["websocket"] });

const loginPanel = document.querySelector("#login-panel");
const loginForm = document.querySelector("#login-form");
const tokenInput = document.querySelector("#token");
const loginMessage = document.querySelector("#login-message");
const presencePanel = document.querySelector("#presence-panel");
const roomList = document.querySelector("#room-list");

let authenticated = false;

socket.on("connect", () => {
  if (tokenInput.value && authenticated) {
    authenticate(tokenInput.value);
  }
});

socket.on("disconnect", () => {
  authenticated = false;
  presencePanel.hidden = true;
  loginPanel.hidden = false;
  loginMessage.textContent = "Connexion interrompue. Reconnectez-vous.";
});

socket.on("animator:presence", (snapshot) => {
  renderPresence(snapshot);
});

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!socket.connected) {
    loginMessage.textContent = "Connexion au serveur en cours. Réessayez dans un instant.";
    return;
  }

  authenticate(tokenInput.value);
});

function authenticate(token) {
  loginMessage.textContent = "";
  socket.emit("animator:authenticate", token, (result) => {
    if (!result.ok) {
      authenticated = false;
      presencePanel.hidden = true;
      loginPanel.hidden = false;
      loginMessage.textContent = result.error;
      return;
    }

    authenticated = true;
    loginPanel.hidden = true;
    presencePanel.hidden = false;
  });
}

function renderPresence(snapshot) {
  roomList.replaceChildren();

  for (const { room, members } of snapshot.rooms) {
    const section = document.createElement("section");
    section.className = "animator-room panel";

    const title = document.createElement("h3");
    title.textContent = room;
    const count = document.createElement("p");
    count.className = "members-count";
    count.textContent = `${members.length} ${members.length === 1 ? "participant" : "participants"}`;
    const list = document.createElement("ul");

    for (const member of members) {
      const item = document.createElement("li");
      item.textContent = member;
      list.append(item);
    }

    if (members.length === 0) {
      const empty = document.createElement("li");
      empty.className = "empty-room";
      empty.textContent = "Aucun participant";
      list.append(empty);
    }

    section.append(title, count, list);
    roomList.append(section);
  }
}
