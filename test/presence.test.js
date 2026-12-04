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
});
