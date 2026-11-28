import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as XLSX from "xlsx";

test("confirm, export, undo and teacher isolation on a fresh database", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "talkroll-test-"));
  const server = spawn(
    process.execPath,
    [fileURLToPath(new URL("../server.js", import.meta.url))],
    {
      cwd,
      env: { ...process.env, PORT: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  t.after(async () => {
    if (server.exitCode === null) {
      const done = once(server, "exit");
      server.kill();
      await done;
    }
    await rm(cwd, { recursive: true, force: true });
  });
  const line = await Promise.race([
    once(server.stdout, "data").then(([v]) => String(v)),
    once(server, "exit").then(() => {
      throw Error("Server exited");
    }),
  ]);
  const root = "http://127.0.0.1:" + line.match(/port (\d+)/)[1] + "/api";
  let cookie = "";
  const request = (path, method = "GET", body) =>
    fetch(root + path, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  async function json(path, method, body) {
    const r = await request(path, method, body);
    assert.equal(r.ok, true, "Unexpected " + r.status + " for " + path);
    if (r.headers.has("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    return r.json();
  }
  await json("/auth/demo", "POST", {});
  const classes = await json("/classes");
  assert.deepEqual(
    classes.map((c) => c.count),
    [90, 60, 60],
  );
  const path = "/classes/" + classes[0].id;
  const students = await json(path + "/students");
  const date = "2040-01-01",
    scope = { date, mode: "attendance" },
    key = path + "/register?" + new URLSearchParams(scope);
  const empty = await json(key);
  assert.deepEqual(empty.rows, []);
  const rows = students.map((s) => ({
    student: s.id,
    value: [2, 3].includes(s.roll)
      ? "absent"
      : s.roll === 14
        ? "late"
        : "present",
  }));
  const ticket = await json(path + "/register", "POST", {
    ...scope,
    rows,
    version: empty.version,
  });
  const saved = await json(key);
  assert.equal(saved.rows.length, 90);
  assert.equal(
    (
      await request(path + "/register", "POST", {
        ...scope,
        rows,
        version: empty.version,
      })
    ).status,
    409,
  );
  const filter = "?from=" + date + "&to=" + date;
  const report = await json(path + "/reports" + filter);
  assert.equal(report.attendance.find((s) => s.Roll === 2).Percentage, 0);
  assert.equal(report.attendance.find((s) => s.Roll === 14).Late, 1);
  const x = await request(path + "/reports" + filter + "&format=xlsx");
  const wb = XLSX.read(Buffer.from(await x.arrayBuffer()));
  assert.deepEqual(wb.SheetNames, [
    "Attendance summary",
    "Daily register",
    "Marks",
  ]);
  const daily = XLSX.utils.sheet_to_json(wb.Sheets["Daily register"]);
  assert.equal(daily.filter((s) => s.Status === "present").length, 87);
  assert.match(
    await (await request(path + "/reports" + filter + "&format=csv")).text(),
    /"2","Sita Sharma","1","0","0","1","0"/,
  );
  await json(path + "/undo", "POST", ticket);
  assert.deepEqual((await json(key)).rows, []);
  const exam = { date, mode: "marks", exam: "Quiz" },
    marksKey = path + "/register?" + new URLSearchParams(exam);
  const version = (await json(marksKey)).version;
  const mark = {
    ...exam,
    version,
    maximum: 20,
    rows: [{ student: students[0].id, value: 180 }],
  };
  assert.equal((await request(path + "/register", "POST", mark)).status, 400);
  mark.rows[0].value = 18;
  mark.rows.push({
    student: -1,
    newStudent: { roll: 91, name: "Pranav Rao" },
    value: 15,
  });
  const undo = await json(path + "/register", "POST", mark);
  assert.equal((await json(path + "/students")).length, 91);
  assert.equal((await json(marksKey)).rows[0].score, 18);
  await json(path + "/undo", "POST", undo);
  assert.equal((await json(path + "/students")).length, 90);
  const badImport = await request(path + "/students", "POST", {
    rows: [
      { roll: 91, name: "Test" },
      { roll: 1, name: "Duplicate" },
    ],
  });
  assert.equal(badImport.status, 409);
  assert.equal((await json(path + "/students")).length, 90);
  await json("/auth/signup", "POST", {
    name: "Test teacher",
    login: "test@example.invalid",
    password: "test-password-local",
  });
  assert.equal((await request(path + "/students")).status, 404);
  await json("/logout", "POST");
  assert.equal((await request("/me")).status, 401);
  await json("/auth/login", "POST", {
    login: "test@example.invalid",
    password: "test-password-local",
  });
  assert.equal((await json("/me")).name, "Test teacher");
});
