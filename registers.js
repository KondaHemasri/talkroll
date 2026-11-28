import { db } from "./db.js";
import { createHash, randomUUID } from "node:crypto";
const fail = (msg, status = 400) => {
  throw Object.assign(new Error(msg), { status });
};
const dateOK = (d) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d;
function scope(c, q) {
  if (!dateOK(q.date) || !["marks", "attendance"].includes(q.mode))
    fail("Choose a valid date and register.");
  const marks = q.mode === "marks";
  const exam = String(q.exam || "").trim();
  if (marks && (!exam || exam.length > 150)) fail("Enter an exam name.");
  return {
    table: marks ? "marks" : "attendance",
    where: "class=? AND date=?" + (marks ? " AND exam=?" : ""),
    args: marks ? [c, q.date, exam] : [c, q.date],
  };
}
const read = (s) =>
  db
    .prepare(
      "SELECT * FROM " + s.table + " WHERE " + s.where + " ORDER BY student",
    )
    .all(...s.args);
const revision = (rows) =>
  createHash("sha256").update(JSON.stringify(rows)).digest("hex");
function replace(s, rows) {
  db.prepare("DELETE FROM " + s.table + " WHERE " + s.where).run(...s.args);
  const marks = s.table === "marks";
  const stmt = db.prepare(
    marks
      ? "INSERT INTO marks(class,date,exam,student,score,maximum) VALUES(?,?,?,?,?,?)"
      : "INSERT INTO attendance(class,date,student,status) VALUES(?,?,?,?)",
  );
  for (const r of rows)
    stmt.run(
      ...s.args,
      r.student,
      ...(marks ? [r.score, r.maximum] : [r.status]),
    );
}
export function registerRoutes(app) {
  const tickets = new Map();
  app.get("/api/classes/:id/register", (req, res) => {
    const s = scope(req.group.id, req.query),
      rows = read(s);
    res.json({ rows, version: revision(rows) });
  });
  app.post("/api/classes/:id/register", (req, res) => {
    const q = req.body,
      s = scope(req.group.id, q);
    if (!Array.isArray(q.rows) || !q.rows.length)
      fail("Add at least one entry.");
    const scoreMode = s.table === "marks";
    if (scoreMode && (!Number.isFinite(q.maximum) || q.maximum <= 0))
      fail("Enter a positive maximum.");
    const before = read(s);
    if (q.version !== revision(before))
      fail("This register changed. Reopen it before saving.", 409);
    const created = [];
    const result = db.transaction(() => {
      const roster = new Set(
        db
          .prepare("SELECT id FROM student WHERE class=?")
          .all(req.group.id)
          .map((r) => r.id),
      );
      const rows = q.rows.map((r) => {
        let id = r.student;
        if (id < 0 && r.newStudent) {
          const { name, roll } = r.newStudent;
          if (
            typeof name !== "string" ||
            !name.trim() ||
            name.length > 150 ||
            !Number.isSafeInteger(roll) ||
            roll < 1
          )
            fail("Check the new student’s name and roll.");
          id = db
            .prepare("INSERT INTO student(class,roll,name) VALUES(?,?,?)")
            .run(req.group.id, roll, name.trim()).lastInsertRowid;
          created.push(id);
          roster.add(id);
        }
        if (!roster.delete(id))
          fail(
            "The roster changed or a student appears twice. Reopen the register.",
          );
        if (scoreMode) {
          if (!Number.isFinite(r.value) || r.value < 0 || r.value > q.maximum)
            fail("Check marks against the maximum.");
          return { student: id, score: r.value, maximum: q.maximum };
        }
        if (!["absent", "late", "present"].includes(r.value))
          fail("Choose a valid attendance status.");
        return { student: id, status: r.value };
      });
      replace(s, rows);
      return revision(read(s));
    })();
    for (const [key, t] of tickets)
      if (t.until < Date.now()) tickets.delete(key);
    const token = randomUUID(),
      until = Date.now() + 10000;
    tickets.set(token, {
      teacher: req.teacher,
      c: req.group.id,
      s,
      before,
      result,
      until,
      created,
    });
    res.json({ token, until });
  });
  app.post("/api/classes/:id/undo", (req, res) => {
    const u = tickets.get(req.body.token);
    if (
      !u ||
      u.until < Date.now() ||
      u.teacher !== req.teacher ||
      u.c !== req.group.id
    )
      fail("The undo window has closed.");
    if (revision(read(u.s)) !== u.result)
      fail("The register changed after this save.", 409);
    db.transaction(() => {
      replace(u.s, u.before);
      for (const id of u.created)
        db.prepare(
          "DELETE FROM student WHERE id=? AND NOT EXISTS (SELECT 1 FROM attendance WHERE student=?) AND NOT EXISTS (SELECT 1 FROM marks WHERE student=?)",
        ).run(id, id, id);
    })();
    tickets.delete(req.body.token);
    res.json({ ok: true });
  });
}
