const test = require("node:test");
const assert = require("node:assert/strict");
const { ParticipantStore, ROOMS } = require("../dist/participant-store");

test("refuses a missing or blank pseudo", () => {
  const store = new ParticipantStore();

  assert.equal(store.connect("socket-1", "").ok, false);
  assert.equal(store.connect("socket-1", "   ").ok, false);
  assert.equal(store.connect("socket-1", null).ok, false);
});

test("refuses a pseudo already used by a connected participant", () => {
  const store = new ParticipantStore();

  assert.equal(store.connect("socket-1", "Camille").ok, true);
  const duplicate = store.connect("socket-2", "  CAMILLE ");

  assert.equal(duplicate.ok, false);
  assert.match(duplicate.error, /déjà utilisé/);
});

test("moves a participant between rooms and keeps each room's presence current", () => {
  const store = new ParticipantStore();
  store.connect("socket-1", "Camille");
  store.connect("socket-2", "Alex");
  store.joinRoom("socket-1", ROOMS[0]);
  store.joinRoom("socket-2", ROOMS[0]);

  const move = store.joinRoom("socket-1", ROOMS[1]);

  assert.equal(move.previousRoom, ROOMS[0]);
  assert.deepEqual(store.getMembers(ROOMS[0]), ["Alex"]);
  assert.deepEqual(store.getMembers(ROOMS[1]), ["Camille"]);
  assert.equal(store.getMembers(ROOMS[2]).length, 0);
});

test("frees a pseudo on disconnect and removes its room presence", () => {
  const store = new ParticipantStore();
  store.connect("socket-1", "Camille");
  store.joinRoom("socket-1", ROOMS[0]);

  assert.deepEqual(store.disconnect("socket-1"), { pseudo: "Camille", room: ROOMS[0] });
  assert.deepEqual(store.getMembers(ROOMS[0]), []);
  assert.equal(store.connect("socket-2", "Camille").ok, true);
});

test("rejects unknown rooms and room changes before connection", () => {
  const store = new ParticipantStore();

  assert.equal(store.joinRoom("socket-1", ROOMS[0]).ok, false);
  store.connect("socket-1", "Camille");
  assert.equal(store.joinRoom("socket-1", "Salle inconnue").ok, false);
});
