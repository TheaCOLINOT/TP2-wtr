const test = require("node:test");
const assert = require("node:assert/strict");
const { io: createClient } = require("socket.io-client");
const { ROOMS } = require("../dist/participant-store");
const { createServer } = require("../dist/server");

function openClient(address) {
  return new Promise((resolve, reject) => {
    const client = createClient(address, { transports: ["websocket"] });
    client.once("connect", () => resolve(client));
    client.once("connect_error", reject);
  });
}

function acknowledge(client, event, value) {
  return new Promise((resolve) => {
    client.emit(event, value, resolve);
  });
}

function nextEvent(client, event) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      client.off(event, receive);
      reject(new Error(`Aucun événement ${event} reçu`));
    }, 2000);
    const receive = (message) => {
      clearTimeout(timeout);
      client.off(event, receive);
      resolve(message);
    };
    client.on(event, receive);
  });
}

function didNotReceiveEvent(client, event, duration = 100) {
  return new Promise((resolve) => {
    let received = false;
    const recordEvent = () => {
      received = true;
    };
    client.on(event, recordEvent);
    setTimeout(() => {
      client.off(event, recordEvent);
      resolve(!received);
    }, duration);
  });
}

function nextRoomMembers(client, room) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      client.off("room:members", receive);
      reject(new Error(`Aucune mise à jour reçue pour ${room}`));
    }, 2000);
    const receive = (message) => {
      if (message.room === room) {
        clearTimeout(timeout);
        client.off("room:members", receive);
        resolve(message.members);
      }
    };
    client.on("room:members", receive);
  });
}

test("Socket.IO handles login, room changes, live presence, and disconnects", async (t) => {
  const server = createServer();
  server.httpServer.listen(0);
  await new Promise((resolve) => server.httpServer.once("listening", resolve));
  const address = `http://localhost:${server.httpServer.address().port}`;
  const clients = [];

  t.after(async () => {
    for (const client of clients) {
      client.disconnect();
    }
    await new Promise((resolve) => server.io.close(resolve));
  });

  const first = await openClient(address);
  const second = await openClient(address);
  clients.push(first, second);

  assert.equal((await acknowledge(first, "participant:connect", "Camille")).ok, true);
  assert.match((await acknowledge(second, "participant:connect", "   ")).error, /pseudo/);
  assert.match((await acknowledge(second, "participant:connect", " camille ")).error, /déjà utilisé/);
  assert.equal((await acknowledge(second, "participant:connect", "Alex")).ok, true);

  assert.deepEqual((await acknowledge(first, "participant:join-room", ROOMS[0])).members, ["Camille"]);
  const firstRoomUpdate = nextRoomMembers(first, ROOMS[0]);
  assert.deepEqual((await acknowledge(second, "participant:join-room", ROOMS[0])).members, ["Alex", "Camille"]);
  assert.deepEqual(await firstRoomUpdate, ["Alex", "Camille"]);

  const departureUpdate = nextRoomMembers(first, ROOMS[0]);
  assert.deepEqual((await acknowledge(second, "participant:join-room", ROOMS[1])).members, ["Alex"]);
  assert.deepEqual(await departureUpdate, ["Camille"]);

  const arrivalUpdate = nextRoomMembers(second, ROOMS[1]);
  assert.deepEqual((await acknowledge(first, "participant:join-room", ROOMS[1])).members, ["Alex", "Camille"]);
  assert.deepEqual(await arrivalUpdate, ["Alex", "Camille"]);

  const disconnectUpdate = nextRoomMembers(first, ROOMS[1]);
  second.disconnect();
  assert.deepEqual(await disconnectUpdate, ["Camille"]);

  const reconnect = await openClient(address);
  clients.push(reconnect);
  assert.equal((await acknowledge(reconnect, "participant:connect", "Alex")).ok, true);
});

test("animators authenticate and receive live room presence", async (t) => {
  const previousAnimatorToken = process.env.ANIMATOR_TOKEN;
  process.env.ANIMATOR_TOKEN = "test-animateur-token";
  const server = createServer();
  server.httpServer.listen(0);
  await new Promise((resolve) => server.httpServer.once("listening", resolve));
  const address = `http://localhost:${server.httpServer.address().port}`;
  const clients = [];

  t.after(async () => {
    for (const client of clients) {
      client.disconnect();
    }
    await new Promise((resolve) => server.io.close(resolve));
    if (previousAnimatorToken === undefined) {
      delete process.env.ANIMATOR_TOKEN;
    } else {
      process.env.ANIMATOR_TOKEN = previousAnimatorToken;
    }
  });

  const animator = await openClient(address);
  clients.push(animator);
  const initialPresence = new Promise((resolve) => {
    animator.once("animator:presence", resolve);
  });
  assert.deepEqual(
    await acknowledge(animator, "animator:authenticate", "wrong-token"),
    { ok: false, error: "Token animateur invalide." },
  );
  assert.deepEqual(
    await acknowledge(animator, "animator:authenticate", "test-animateur-token"),
    { ok: true },
  );
  assert.deepEqual(await initialPresence, {
    rooms: [
      { room: ROOMS[0], members: [] },
      { room: ROOMS[1], members: [] },
      { room: ROOMS[2], members: [] },
    ],
  });

  const participant = await openClient(address);
  clients.push(participant);
  await acknowledge(participant, "participant:connect", "Camille");
  const nextPresence = new Promise((resolve) => {
    animator.once("animator:presence", resolve);
  });
  await acknowledge(participant, "participant:join-room", ROOMS[0]);
  assert.deepEqual((await nextPresence).rooms[0].members, ["Camille"]);

  let receivedPresenceAfterFailure = false;
  const recordPresence = () => {
    receivedPresenceAfterFailure = true;
  };
  animator.on("animator:presence", recordPresence);
  assert.deepEqual(
    await acknowledge(animator, "animator:authenticate", "wrong-token"),
    { ok: false, error: "Token animateur invalide." },
  );
  await acknowledge(participant, "participant:join-room", ROOMS[1]);
  await new Promise((resolve) => setTimeout(resolve, 25));
  animator.off("animator:presence", recordPresence);
  assert.equal(receivedPresenceAfterFailure, false);
});

test("authenticated animators open one valid poll per room", async (t) => {
  const previousAnimatorToken = process.env.ANIMATOR_TOKEN;
  process.env.ANIMATOR_TOKEN = "test-animateur-token";
  const server = createServer();
  server.httpServer.listen(0);
  await new Promise((resolve) => server.httpServer.once("listening", resolve));
  const address = `http://localhost:${server.httpServer.address().port}`;
  const animator = await openClient(address);
  const participant = await openClient(address);

  t.after(async () => {
    animator.disconnect();
    participant.disconnect();
    await new Promise((resolve) => server.io.close(resolve));
    if (previousAnimatorToken === undefined) {
      delete process.env.ANIMATOR_TOKEN;
    } else {
      process.env.ANIMATOR_TOKEN = previousAnimatorToken;
    }
  });

  assert.deepEqual(
    await acknowledge(animator, "animator:open-poll", {
      room: ROOMS[0],
      question: "Question ?",
      choices: ["Oui", "Non"],
    }),
    {
      ok: false,
      error: "Authentifiez-vous comme animateur avant d'ouvrir un sondage.",
    },
  );
  await acknowledge(animator, "animator:authenticate", "test-animateur-token");

  assert.match(
    (await acknowledge(animator, "animator:open-poll", {
      room: ROOMS[0],
      question: "  ",
      choices: ["Oui", "Non"],
    })).error,
    /question/,
  );
  assert.match(
    (await acknowledge(animator, "animator:open-poll", {
      room: ROOMS[0],
      question: "Question ?",
      choices: ["Oui"],
    })).error,
    /2 à 4 choix/,
  );
  assert.match(
    (await acknowledge(animator, "animator:open-poll", {
      room: ROOMS[0],
      question: "Question ?",
      choices: ["Oui", " ", "Peut-être"],
    })).error,
    /2 à 4 choix/,
  );
  assert.match(
    (await acknowledge(animator, "animator:open-poll", {
      room: ROOMS[0],
      question: "Question ?",
      choices: ["A", "B", "C", "D", "E"],
    })).error,
    /2 à 4 choix/,
  );

  await acknowledge(participant, "participant:connect", "Camille");
  await acknowledge(participant, "participant:join-room", ROOMS[0]);
  const pollOpened = new Promise((resolve) => {
    participant.once("poll:opened", resolve);
  });
  assert.deepEqual(
    await acknowledge(animator, "animator:open-poll", {
      room: ROOMS[0],
      question: "  Question ?  ",
      choices: [" Oui ", "Non"],
    }),
    {
      ok: true,
      poll: { room: ROOMS[0], question: "Question ?", choices: ["Oui", "Non"] },
    },
  );
  assert.deepEqual(await pollOpened, {
    room: ROOMS[0],
    question: "Question ?",
    choices: ["Oui", "Non"],
  });

  assert.deepEqual(
    await acknowledge(animator, "animator:open-poll", {
      room: ROOMS[0],
      question: "Deuxième question ?",
      choices: ["Oui", "Non"],
    }),
    {
      ok: false,
      error: "Un sondage est déjà ouvert dans cette salle.",
    },
  );
  assert.equal(
    (await acknowledge(animator, "animator:open-poll", {
      room: ROOMS[1],
      question: "Question avec quatre choix ?",
      choices: ["A", "B", "C", "D"],
    })).ok,
    true,
  );
});

test("late participants receive an open poll and its current results", async (t) => {
  const previousAnimatorToken = process.env.ANIMATOR_TOKEN;
  process.env.ANIMATOR_TOKEN = "test-animateur-token";
  const server = createServer();
  server.httpServer.listen(0);
  await new Promise((resolve) => server.httpServer.once("listening", resolve));
  const address = `http://localhost:${server.httpServer.address().port}`;
  const animator = await openClient(address);
  const firstParticipant = await openClient(address);
  const lateParticipant = await openClient(address);

  t.after(async () => {
    animator.disconnect();
    firstParticipant.disconnect();
    lateParticipant.disconnect();
    await new Promise((resolve) => server.io.close(resolve));
    if (previousAnimatorToken === undefined) {
      delete process.env.ANIMATOR_TOKEN;
    } else {
      process.env.ANIMATOR_TOKEN = previousAnimatorToken;
    }
  });

  await acknowledge(animator, "animator:authenticate", "test-animateur-token");
  await acknowledge(firstParticipant, "participant:connect", "Camille");
  await acknowledge(firstParticipant, "participant:join-room", ROOMS[0]);

  await acknowledge(animator, "animator:open-poll", {
    room: ROOMS[0],
    question: "Question ?",
    choices: ["Oui", "Non"],
  });
  assert.deepEqual(await acknowledge(firstParticipant, "participant:vote", 2), {
    ok: false,
    error: "Choix inconnu.",
  });
  assert.deepEqual(await acknowledge(firstParticipant, "participant:vote", 0), { ok: true });

  const opened = nextEvent(lateParticipant, "poll:opened");
  const liveResults = nextEvent(lateParticipant, "poll:results");
  await acknowledge(lateParticipant, "participant:connect", "Alex");
  await acknowledge(lateParticipant, "participant:join-room", ROOMS[0]);

  assert.deepEqual(await opened, {
    room: ROOMS[0],
    question: "Question ?",
    choices: ["Oui", "Non"],
    counts: [1, 0],
    totalVotes: 1,
  });
  assert.deepEqual(await liveResults, {
    room: ROOMS[0],
    question: "Question ?",
    choices: ["Oui", "Non"],
    counts: [1, 0],
    totalVotes: 1,
  });
});

test("accepted votes update only their room members and authenticated animators", async (t) => {
  const previousAnimatorToken = process.env.ANIMATOR_TOKEN;
  process.env.ANIMATOR_TOKEN = "test-animateur-token";
  const server = createServer();
  server.httpServer.listen(0);
  await new Promise((resolve) => server.httpServer.once("listening", resolve));
  const address = `http://localhost:${server.httpServer.address().port}`;
  const animator = await openClient(address);
  const voter = await openClient(address);
  const roomMember = await openClient(address);
  const otherRoomParticipant = await openClient(address);
  const unjoinedParticipant = await openClient(address);
  const clients = [animator, voter, roomMember, otherRoomParticipant, unjoinedParticipant];

  t.after(async () => {
    for (const client of clients) {
      client.disconnect();
    }
    await new Promise((resolve) => server.io.close(resolve));
    if (previousAnimatorToken === undefined) {
      delete process.env.ANIMATOR_TOKEN;
    } else {
      process.env.ANIMATOR_TOKEN = previousAnimatorToken;
    }
  });

  await acknowledge(animator, "animator:authenticate", "test-animateur-token");
  await acknowledge(voter, "participant:connect", "Camille");
  await acknowledge(roomMember, "participant:connect", "Alex");
  await acknowledge(otherRoomParticipant, "participant:connect", "Sam");
  await acknowledge(unjoinedParticipant, "participant:connect", "Lou");
  await acknowledge(voter, "participant:join-room", ROOMS[0]);
  await acknowledge(roomMember, "participant:join-room", ROOMS[0]);
  await acknowledge(otherRoomParticipant, "participant:join-room", ROOMS[1]);
  await acknowledge(animator, "animator:open-poll", {
    room: ROOMS[0],
    question: "Question ?",
    choices: ["Oui", "Non"],
  });

  const resultsForVoter = nextEvent(voter, "poll:results");
  const resultsForRoomMember = nextEvent(roomMember, "poll:results");
  const statusForAnimator = nextEvent(animator, "animator:poll-status");
  const noResultsForOtherRoom = didNotReceiveEvent(otherRoomParticipant, "poll:results");
  const noResultsForUnjoinedParticipant = didNotReceiveEvent(unjoinedParticipant, "poll:results");

  assert.deepEqual(await acknowledge(voter, "participant:vote", 1), { ok: true });

  const expectedResults = {
    room: ROOMS[0],
    question: "Question ?",
    choices: ["Oui", "Non"],
    counts: [0, 1],
    totalVotes: 1,
  };
  assert.deepEqual(await resultsForVoter, expectedResults);
  assert.deepEqual(await resultsForRoomMember, expectedResults);
  assert.deepEqual(await statusForAnimator, {
    room: ROOMS[0],
    poll: {
      room: ROOMS[0],
      question: "Question ?",
      choices: ["Oui", "Non"],
    },
    results: expectedResults,
  });
  assert.equal(await noResultsForOtherRoom, true);
  assert.equal(await noResultsForUnjoinedParticipant, true);

  const noResultsForDuplicateVote = didNotReceiveEvent(roomMember, "poll:results");
  const noStatusForDuplicateVote = didNotReceiveEvent(animator, "animator:poll-status");
  assert.deepEqual(await acknowledge(voter, "participant:vote", 0), {
    ok: false,
    error: "Vote déjà fait.",
  });
  assert.equal(await noResultsForDuplicateVote, true);
  assert.equal(await noStatusForDuplicateVote, true);
});

test("a participant cannot vote again after reconnecting with the same pseudo", async (t) => {
  const previousAnimatorToken = process.env.ANIMATOR_TOKEN;
  process.env.ANIMATOR_TOKEN = "test-animateur-token";
  const server = createServer();
  server.httpServer.listen(0);
  await new Promise((resolve) => server.httpServer.once("listening", resolve));
  const address = `http://localhost:${server.httpServer.address().port}`;
  const animator = await openClient(address);
  const participant = await openClient(address);
  const roomMember = await openClient(address);
  const clients = [animator, participant, roomMember];

  t.after(async () => {
    for (const client of clients) {
      client.disconnect();
    }
    await new Promise((resolve) => server.io.close(resolve));
    if (previousAnimatorToken === undefined) {
      delete process.env.ANIMATOR_TOKEN;
    } else {
      process.env.ANIMATOR_TOKEN = previousAnimatorToken;
    }
  });

  await acknowledge(animator, "animator:authenticate", "test-animateur-token");
  await acknowledge(participant, "participant:connect", "Camille");
  await acknowledge(participant, "participant:join-room", ROOMS[0]);
  await acknowledge(roomMember, "participant:connect", "Alex");
  await acknowledge(roomMember, "participant:join-room", ROOMS[0]);
  await acknowledge(animator, "animator:open-poll", {
    room: ROOMS[0],
    question: "Question ?",
    choices: ["Oui", "Non"],
  });
  assert.deepEqual(await acknowledge(participant, "participant:vote", 0), { ok: true });

  const roomAfterDisconnect = nextRoomMembers(roomMember, ROOMS[0]);
  participant.disconnect();
  assert.deepEqual(await roomAfterDisconnect, ["Alex"]);

  const reconnectedParticipant = await openClient(address);
  clients.push(reconnectedParticipant);
  await acknowledge(reconnectedParticipant, "participant:connect", "  camille  ");
  const reopenedPoll = nextEvent(reconnectedParticipant, "poll:opened");
  const currentResults = nextEvent(reconnectedParticipant, "poll:results");
  const restoredJoin = await acknowledge(reconnectedParticipant, "participant:join-room", ROOMS[0]);

  const expectedPoll = {
    room: ROOMS[0],
    question: "Question ?",
    choices: ["Oui", "Non"],
    counts: [1, 0],
    totalVotes: 1,
  };
  assert.deepEqual(await reopenedPoll, expectedPoll);
  assert.deepEqual(await currentResults, expectedPoll);
  assert.equal(restoredJoin.selectedChoice, 0);
  assert.deepEqual(restoredJoin.results, expectedPoll);
  assert.deepEqual(await acknowledge(reconnectedParticipant, "participant:vote", 1), {
    ok: false,
    error: "Vote déjà fait.",
  });
});

test("animators close polls, reject later votes, and broadcast final results", async (t) => {
  const previousAnimatorToken = process.env.ANIMATOR_TOKEN;
  process.env.ANIMATOR_TOKEN = "test-animateur-token";
  const server = createServer();
  server.httpServer.listen(0);
  await new Promise((resolve) => server.httpServer.once("listening", resolve));
  const address = `http://localhost:${server.httpServer.address().port}`;
  const animator = await openClient(address);
  const firstParticipant = await openClient(address);
  const secondParticipant = await openClient(address);

  t.after(async () => {
    animator.disconnect();
    firstParticipant.disconnect();
    secondParticipant.disconnect();
    await new Promise((resolve) => server.io.close(resolve));
    if (previousAnimatorToken === undefined) {
      delete process.env.ANIMATOR_TOKEN;
    } else {
      process.env.ANIMATOR_TOKEN = previousAnimatorToken;
    }
  });

  assert.deepEqual(await acknowledge(firstParticipant, "participant:vote", 0), {
    ok: false,
    error: "Participant hors de la salle.",
  });

  assert.deepEqual(
    await acknowledge(animator, "animator:close-poll", ROOMS[0]),
    {
      ok: false,
      error: "Authentifiez-vous comme animateur avant de clôturer un sondage.",
    },
  );
  await acknowledge(animator, "animator:authenticate", "test-animateur-token");
  await acknowledge(firstParticipant, "participant:connect", "Camille");
  await acknowledge(secondParticipant, "participant:connect", "Alex");
  await acknowledge(firstParticipant, "participant:join-room", ROOMS[0]);
  await acknowledge(secondParticipant, "participant:join-room", ROOMS[0]);

  const firstPollOpened = nextEvent(firstParticipant, "poll:opened");
  const secondPollOpened = nextEvent(secondParticipant, "poll:opened");
  assert.equal(
    (await acknowledge(animator, "animator:open-poll", {
      room: ROOMS[0],
      question: "Question ?",
      choices: ["Oui", "Non"],
    })).ok,
    true,
  );
  await Promise.all([firstPollOpened, secondPollOpened]);

  assert.deepEqual(await acknowledge(firstParticipant, "participant:vote", 0), { ok: true });
  assert.deepEqual(await acknowledge(secondParticipant, "participant:vote", 1), { ok: true });
  assert.deepEqual(await acknowledge(firstParticipant, "participant:vote", 1), {
    ok: false,
    error: "Vote déjà fait.",
  });

  const firstResults = nextEvent(firstParticipant, "poll:closed");
  const secondResults = nextEvent(secondParticipant, "poll:closed");
  const closeResult = await acknowledge(animator, "animator:close-poll", ROOMS[0]);
  const expectedResults = {
    room: ROOMS[0],
    question: "Question ?",
    choices: ["Oui", "Non"],
    counts: [1, 1],
    totalVotes: 2,
  };
  assert.deepEqual(closeResult, { ok: true, results: expectedResults });
  assert.deepEqual(await firstResults, expectedResults);
  assert.deepEqual(await secondResults, expectedResults);
  assert.deepEqual(await acknowledge(firstParticipant, "participant:vote", 0), {
    ok: false,
    error: "Sondage clos.",
  });
  assert.deepEqual(await acknowledge(animator, "animator:close-poll", ROOMS[0]), {
    ok: false,
    error: "Aucun sondage ouvert dans cette salle.",
  });

  await acknowledge(animator, "animator:open-poll", {
    room: ROOMS[0],
    question: "Sans votes ?",
    choices: ["A", "B"],
  });
  assert.deepEqual(await acknowledge(animator, "animator:close-poll", ROOMS[0]), {
    ok: true,
    results: {
      room: ROOMS[0],
      question: "Sans votes ?",
      choices: ["A", "B"],
      counts: [0, 0],
      totalVotes: 0,
    },
  });
});

test("animator authentication is refused when ANIMATOR_TOKEN is missing", async (t) => {
  const previousAnimatorToken = process.env.ANIMATOR_TOKEN;
  delete process.env.ANIMATOR_TOKEN;
  const server = createServer();
  server.httpServer.listen(0);
  await new Promise((resolve) => server.httpServer.once("listening", resolve));
  const address = `http://localhost:${server.httpServer.address().port}`;
  const client = await openClient(address);

  t.after(async () => {
    client.disconnect();
    await new Promise((resolve) => server.io.close(resolve));
    if (previousAnimatorToken === undefined) {
      delete process.env.ANIMATOR_TOKEN;
    } else {
      process.env.ANIMATOR_TOKEN = previousAnimatorToken;
    }
  });

  assert.deepEqual(
    await acknowledge(client, "animator:authenticate", "test-animateur-token"),
    { ok: false, error: "L'espace animateur n'est pas configuré." },
  );
});
