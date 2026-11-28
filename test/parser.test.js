import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "../public/parser.js";
const roster = Array.from({ length: 20 }, (_, i) => ({
  id: i + 1,
  roll: i + 1,
  name:
    ["Anil Rao", "Sita Reddy", "Rahul Nair", "Ravi Kumar", "Ravi Teja"][i] ||
    "Student " + (i + 1),
}));
for (const [words, value, roll] of [
  ["Sita absent", "absent", 2],
  ["Sita ab", "absent", 2],
  ["Sita nahi aaya", "absent", 2],
  ["Sita ledu", "absent", 2],
  ["Sita anupasthit", "absent", 2],
  ["सीता नहीं आई", "absent", 2],
  ["సీత లేదు", "absent", 2],
  ["राहुल present", "present", 3],
  ["రాహుల్ देर से", "late", 3],
  ["roll 14 late", "late", 14],
  ["change Rahul to present", "present", 3],
  ["roll fourteen late", "late", 14],
  ["roll ७ late", "late", 7],
  ["రోల్ ౧౪ late", "late", 14],
  ["Anil roll 2 late", "late", 2],
  ...[
    "ek do teen char paanch chhe saat aath nau das",
    "okati rendu moodu naalugu aidu aaru edu enimidi tommidi padi",
    "one two three four five six seven eight nine ten",
  ].flatMap((line) =>
    line.split(" ").map((n, i) => ["roll " + n + " absent", "absent", i + 1]),
  ),
])
  test(words, () => {
    const p = parse(words, roster);
    assert.deepEqual(p.errors, []);
    assert.equal(p.entries[0].value, value);
    assert.deepEqual(
      p.entries[0].choices.map((s) => s.roll),
      [roll],
    );
  });
test("mixed sentence and punctuation-free recognition", () => {
  for (const text of [
    "Sita absent, roll 14 late, Rahul absent",
    "సీత ledu रोल १४ late Rahul नहीं आया",
  ]) {
    const p = parse(text, roster);
    assert.deepEqual(
      p.entries.map((x) => [x.choices[0].roll, x.value]),
      [
        [2, "absent"],
        [14, "late"],
        [3, "absent"],
      ],
    );
  }
});
test("duplicate name offers both rolls", () =>
  assert.deepEqual(
    parse("Ravi absent", roster).entries[0].choices.map((x) => x.roll),
    [4, 5],
  ));
test("unknown name", () =>
  assert.deepEqual(parse("Pranav absent", roster).entries[0].choices, []));
test("marks list and maximum", () => {
  const p = parse("Anil 18, Sita 15, Ravi 20 out of 20", roster, "marks");
  assert.deepEqual(
    p.entries.map((x) => x.value),
    [18, 15, 20],
  );
  assert.equal(p.entries[2].choices.length, 2);
  assert.equal(p.maximum, 20);
});
test("roll 7 got 12", () => {
  const [x] = parse("roll 7 got 12", roster, "marks").entries;
  assert.equal(x.choices[0].roll, 7);
  assert.equal(x.value, 12);
});
test("preserve excessive marks for review", () =>
  assert.equal(parse("Anil 180", roster, "marks").entries[0].value, 180));
test("empty input", () => assert.ok(parse(" ", roster).errors.length));
test("rest default", () =>
  assert.ok(parse("everyone else present", roster).rest));
for (const s of ["yes", "haan", "avunu", "हाँ", "అవును"])
  test(s, () => assert.ok(parse(s, roster).confirm));

const matchingRoster = [
  "Prakash Rao", "Geetha Reddy", "Ravi Kumar", "Ravi Teja", "Sita Reddy", "Anil Rao",
].map((name, i) => ({ name, id: i + 1, roll: i + 1 }));

for (const [spoken, expected] of [
  ["Pranav", []],
  ["Zorro", []],
  ["Ravi", ["Ravi Kumar", "Ravi Teja"]],
  ["Seetha", ["Sita Reddy"]],
  ["Aneel", ["Anil Rao"]],
]) {
  test("spoken first name: " + spoken, () => {
    const [entry] = parse(spoken + " absent", matchingRoster).entries;
    assert.deepEqual(entry.choices.map(student => student.name), expected);
    if (!expected.length) assert.equal(entry.confidence, 0);
  });
}

test("first-name edit limit uses the spoken first name, even with a shared surname", () => {
  for (const [spoken, name, matches] of [
    ["Kiran", "Kirat", true],
    ["Kiran Rao", "Kipal Rao", false],
    ["Kirana", "Kipala", true],
    ["Kirana Rao", "Kipalu Rao", false],
  ]) {
    const [entry] = parse(spoken + " absent", [{ id: 1, roll: 1, name }]).entries;
    assert.equal(entry.choices.length, Number(matches), spoken + " / " + name);
  }
});
