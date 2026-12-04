const socket = io("http://localhost:3001", { transports: ["websocket"] });

const loginPanel = document.querySelector("#login-panel");
const loginForm = document.querySelector("#login-form");
const tokenInput = document.querySelector("#token");
const loginMessage = document.querySelector("#login-message");
const presencePanel = document.querySelector("#presence-panel");
const roomList = document.querySelector("#room-list");
const pollFormList = document.querySelector("#poll-form-list");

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

socket.on("animator:poll-status", ({ room, poll, results }) => {
  const form = Array.from(pollFormList.querySelectorAll(".poll-form"))
    .find((candidate) => candidate.dataset.room === room);
  if (!form) {
    return;
  }

  const closeButton = form.querySelector(".poll-close");
  const status = form.querySelector(".poll-state");
  const resultsList = form.querySelector(".poll-results");
  form.querySelectorAll('input, button[type="submit"]').forEach((control) => {
    control.disabled = Boolean(poll);
  });
  closeButton.hidden = !poll;
  status.textContent = poll
    ? `Sondage ouvert : ${poll.question}`
    : results
      ? `Sondage clôturé — ${results.totalVotes} ${results.totalVotes === 1 ? "vote" : "votes"}`
      : "";
  resultsList.replaceChildren();

  if (results) {
    results.choices.forEach((choice, index) => {
      const item = document.createElement("li");
      item.textContent = `${choice} : ${results.counts[index]}`;
      resultsList.append(item);
    });
  }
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

pollFormList.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) {
    return;
  }

  const message = form.querySelector(".poll-message");
  const choices = Array.from(form.querySelectorAll('input[name="choice"]'))
    .map((input) => input.value.trim())
    .filter((choice) => choice !== "");

  message.textContent = "";
  socket.emit(
    "animator:open-poll",
    {
      room: form.dataset.room,
      question: form.querySelector('input[name="question"]').value,
      choices,
    },
    (result) => {
      message.textContent = result.ok
        ? "Sondage ouvert."
        : result.error;
      message.classList.toggle("success-message", result.ok);
    },
  );
});

pollFormList.addEventListener("click", (event) => {
  const button = event.target.closest(".poll-close");
  if (!button) {
    return;
  }

  const form = button.closest(".poll-form");
  const message = form.querySelector(".poll-message");
  message.textContent = "";
  socket.emit("animator:close-poll", form.dataset.room, (result) => {
    message.textContent = result.ok ? "Sondage clôturé." : result.error;
    message.classList.toggle("success-message", result.ok);
  });
});

function renderPollForms(rooms) {
  pollFormList.replaceChildren();

  for (const room of rooms) {
    const form = document.createElement("form");
    form.className = "animator-room panel poll-form";
    form.dataset.room = room;

    const title = document.createElement("h3");
    title.textContent = room;

    const questionId = `poll-question-${room.replaceAll(" ", "-")}`;
    const questionLabel = document.createElement("label");
    questionLabel.htmlFor = questionId;
    questionLabel.textContent = "Question";
    const questionInput = document.createElement("input");
    questionInput.id = questionId;
    questionInput.name = "question";
    questionInput.required = true;
    questionInput.autocomplete = "off";

    const choicesLabel = document.createElement("p");
    choicesLabel.className = "poll-choices-label";
    choicesLabel.textContent = "Choix (2 à 4)";
    const choices = document.createElement("div");
    choices.className = "poll-choices";

    for (let index = 0; index < 4; index += 1) {
      const choiceId = `poll-choice-${room.replaceAll(" ", "-")}-${index + 1}`;
      const label = document.createElement("label");
      label.htmlFor = choiceId;
      label.textContent = `Choix ${index + 1}`;
      const input = document.createElement("input");
      input.id = choiceId;
      input.name = "choice";
      input.required = index < 2;
      input.autocomplete = "off";
      choices.append(label, input);
    }

    const submit = document.createElement("button");
    submit.type = "submit";
    submit.textContent = "Ouvrir le sondage";
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "poll-close";
    closeButton.textContent = "Clôturer le sondage";
    closeButton.hidden = true;
    const status = document.createElement("p");
    status.className = "poll-state";
    status.setAttribute("aria-live", "polite");
    const results = document.createElement("ul");
    results.className = "poll-results";
    const message = document.createElement("p");
    message.className = "message poll-message";
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");

    form.append(
      title,
      questionLabel,
      questionInput,
      choicesLabel,
      choices,
      submit,
      closeButton,
      status,
      results,
      message,
    );
    pollFormList.append(form);
  }
}

function renderPresence(snapshot) {
  if (pollFormList.childElementCount === 0) {
    renderPollForms(snapshot.rooms.map(({ room }) => room));
  }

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
