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
const pollPanel = document.querySelector("#poll-panel");
const pollQuestion = document.querySelector("#poll-question");
const pollVoteForm = document.querySelector("#poll-vote-form");
const pollChoices = document.querySelector("#poll-choices");
const pollMessage = document.querySelector("#poll-message");
const pollResultsPanel = document.querySelector("#poll-results-panel");
const pollResultsCount = document.querySelector("#poll-results-count");
const pollResultsList = document.querySelector("#poll-results-list");

let pseudo = "";
let activeRoom = null;
let connected = false;
let selectedChoiceIndex = null;

const PSEUDO_STORAGE_KEY = "tp2wtr.pseudo";
const ROOM_STORAGE_KEY = "tp2wtr.room";

socket.on("connect", () => {
  connected = true;
  connectionMessage.textContent = pseudo
    ? `Connecté en tant que ${pseudo}.`
    : "Connexion au serveur établie.";

  const savedPseudo = sessionStorage.getItem(PSEUDO_STORAGE_KEY);
  const savedRoom = sessionStorage.getItem(ROOM_STORAGE_KEY);
  if (savedPseudo) {
    socket.emit("participant:connect", savedPseudo, (result) => {
      if (!result.ok) {
        loginPanel.hidden = false;
        participantPanel.hidden = true;
        loginMessage.textContent = result.error;
        return;
      }

      pseudo = result.participant.pseudo;
      loginPanel.hidden = true;
      participantPanel.hidden = false;
      connectionMessage.textContent = `Connecté en tant que ${pseudo}.`;

      if (savedRoom) {
        joinRoom(savedRoom);
      }
    });
  }
});

socket.on("disconnect", () => {
  connected = false;
  connectionMessage.textContent = "Connexion interrompue. Reconnexion en cours...";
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

socket.on("poll:opened", (poll) => {
  if (poll.room === activeRoom) {
    renderPoll(poll);
  }
});

socket.on("poll:closed", (results) => {
  if (results.room === activeRoom) {
    renderPollResults(results);
  }
});

socket.on("poll:results", (results) => {
  if (results.room === activeRoom) {
    renderLivePollResults(results);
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
    sessionStorage.setItem(PSEUDO_STORAGE_KEY, pseudo);
    connectionMessage.textContent = `Connecté en tant que ${pseudo}.`;
    loginPanel.hidden = true;
    participantPanel.hidden = false;
  });
});

function joinRoom(room) {
  roomMessage.textContent = "";
  pollPanel.hidden = true;
  socket.emit("participant:join-room", room, (result) => {
    if (!result.ok) {
      roomMessage.textContent = result.error;
      return;
    }
    activeRoom = result.room;
    sessionStorage.setItem(ROOM_STORAGE_KEY, activeRoom);
    renderMembers(result.room, result.members);
    if (result.poll) {
      renderPoll(result.poll, result.selectedChoice);
      if (result.results) {
        renderLivePollResults(result.results);
      }
    }
  });
}

pollVoteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const selectedChoice = pollChoices.querySelector('input[name="poll-choice"]:checked');
  if (!selectedChoice) {
    pollMessage.textContent = "Sélectionnez un choix pour voter.";
    return;
  }

  pollMessage.textContent = "";
  socket.emit("participant:vote", Number(selectedChoice.value), (result) => {
    pollMessage.textContent = result.ok ? "Vote accepté." : `Vote refusé : ${result.error}`;
    pollMessage.classList.toggle("success-message", result.ok);
    if (result.ok) {
      selectedChoiceIndex = Number(selectedChoice.value);
      pollVoteForm.querySelectorAll("input, button").forEach((input) => {
        input.disabled = true;
      });
      pollMessage.textContent = `Votre choix : ${pollChoices.querySelector(
        `input[value="${selectedChoiceIndex}"]`,
      ).parentElement.textContent.trim()}`;
    }
  });
});

function renderPoll(poll, selectedChoice) {
  pollPanel.hidden = false;
  pollQuestion.textContent = poll.question;
  pollChoices.replaceChildren();
  pollResultsPanel.hidden = true;
  pollVoteForm.hidden = false;
  pollMessage.textContent = "";
  pollMessage.classList.remove("success-message");

  poll.choices.forEach((choice, index) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "poll-choice";
    input.value = String(index);
    input.required = index === 0;
    if (selectedChoice !== undefined) {
      input.checked = index === selectedChoice;
      input.disabled = true;
    }
    label.append(input, document.createTextNode(choice));
    pollChoices.append(label);
  });

  if (selectedChoice !== undefined) {
    selectedChoiceIndex = selectedChoice;
    pollVoteForm.querySelectorAll("button").forEach((button) => {
      button.disabled = true;
    });
    pollMessage.textContent = `Votre choix : ${poll.choices[selectedChoice]}`;
    pollMessage.classList.add("success-message");
  } else {
    selectedChoiceIndex = null;
  }

  if (poll.counts && poll.totalVotes !== undefined) {
    renderLivePollResults({
      room: poll.room,
      question: poll.question,
      choices: poll.choices,
      counts: poll.counts,
      totalVotes: poll.totalVotes,
    });
  }
}

function renderLivePollResults(results) {
  pollResultsPanel.hidden = false;
  pollResultsCount.textContent = `${results.totalVotes} ${results.totalVotes === 1 ? "vote" : "votes"} au total`;
  pollResultsList.replaceChildren();

  results.choices.forEach((choice, index) => {
    const item = document.createElement("li");
    item.textContent = `${choice} : ${results.counts[index]} ${results.counts[index] === 1 ? "vote" : "votes"}`;
    pollResultsList.append(item);
  });
}

function renderPollResults(results) {
  pollPanel.hidden = false;
  pollQuestion.textContent = `${results.question} — sondage clôturé`;
  pollVoteForm.hidden = true;
  pollResultsPanel.hidden = false;
  pollResultsCount.textContent = `${results.totalVotes} ${results.totalVotes === 1 ? "vote" : "votes"} au total`;
  pollResultsList.replaceChildren();

  results.choices.forEach((choice, index) => {
    const item = document.createElement("li");
    item.textContent = `${choice} : ${results.counts[index]} ${results.counts[index] === 1 ? "vote" : "votes"}`;
    pollResultsList.append(item);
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
