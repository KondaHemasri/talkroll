import { reportRoutes } from "./reports.js";
import { registerRoutes } from "./registers.js";
import express from "express";
import {
  randomBytes,
  scrypt as derive,
  timingSafeEqual,
  createHmac,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { db, seed } from "./db.js";
const scrypt = promisify(derive);
export const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
app.use(express.static("public"));
app.get("/vendor/xlsx.js", (_, res) =>
  res.sendFile("xlsx.full.min.js", { root: "node_modules/xlsx/dist" }),
);
const secret = process.env.SESSION_SECRET || "talkroll-local-development";
const sign = (v) => createHmac("sha256", secret).update(v).digest("hex");
const digest = (v) => createHash("sha256").update(v).digest("hex");
const same = (a, b) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const fail = (message, code = 400) => {
  throw Object.assign(new Error(message), { status: code });
};
const clean = (v, label) => {
  if (typeof v !== "string" || !v.trim() || v.trim().length > 150)
    fail("Enter a valid " + label + ".");
  return v.trim();
};
const route = (fn) => (req, res, next) =>
  Promise.resolve()
    .then(() => fn(req, res))
    .catch(next);
function startSession(res, id) {
  const token = randomBytes(32).toString("hex");
  db.prepare("DELETE FROM session WHERE expires < ?").run(Date.now());
  db.prepare("INSERT INTO session VALUES(?,?,?)").run(
    digest(token),
    id,
    Date.now() + 7 * 86400000,
  );
  res.cookie("talkroll", token + "." + sign(token), {
    httpOnly: true,
    sameSite: "strict",
    maxAge: 7 * 86400000,
    path: "/",
  });
  res.json({ ok: true });
}
app.post(
  "/api/auth/:action",
  route(async (req, res) => {
    const { action } = req.params;
    if (action === "demo") {
      const id = db.transaction(() => {
        const id = db
          .prepare("INSERT INTO teacher(login,password,name) VALUES(?,?,?)")
          .run(
            randomBytes(16).toString("hex"),
            "disabled",
            "Meera",
          ).lastInsertRowid;
        seed(id);
        return id;
      })();
      return startSession(res, id);
    }
    const raw = clean(req.body.login, "email or phone").toLowerCase();
    const login = raw.includes("@")
      ? raw
      : raw.replace(/[\s()-]/g, "").replace(/^(?:\+91|91)(\d{10})$/, "$1");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login) && !/^\d{10}$/.test(login))
      fail("Enter an email or 10-digit mobile number.");
    const pass = req.body.password;
    if (typeof pass !== "string" || pass.length > 256 || !pass)
      fail("Enter your password.");
    if (action === "signup") {
      if (pass.length < 8) fail("Use at least 8 characters for your password.");
      const salt = randomBytes(16).toString("hex");
      const hash = (await scrypt(pass, salt, 64)).toString("hex");
      if (db.prepare("SELECT id FROM teacher WHERE login=?").get(login))
        fail("This account already exists. Try logging in.");
      const id = db
        .prepare("INSERT INTO teacher(login,password,name) VALUES(?,?,?)")
        .run(
          login,
          salt + "." + hash,
          clean(req.body.name, "name"),
        ).lastInsertRowid;
      return startSession(res, id);
    }
    const user = db.prepare("SELECT * FROM teacher WHERE login=?").get(login);
    const [salt, hash] = (user?.password || "dummy.").split(".");
    const computed = (await scrypt(pass, salt, 64)).toString("hex");
    if (action !== "login" || !hash || !same(computed, hash))
      fail("Check your login and password.", 401);
    startSession(res, user.id);
  }),
);
app.use("/api", (req, res, next) => {
  const cookie = (req.headers.cookie || "").match(
    /(?:^|;\s*)talkroll=([a-f0-9]{64})\.([a-f0-9]{64})(?:;|$)/,
  );
  if (cookie && same(sign(cookie[1]), cookie[2])) {
    req.token = digest(cookie[1]);
    req.teacher = db
      .prepare("SELECT teacher FROM session WHERE token=? AND expires>?")
      .get(req.token, Date.now())?.teacher;
  }
  if (req.path === "/session" && req.method === "GET")
    return res.json({ signedIn: !!req.teacher });
  if (!req.teacher)
    return res.status(401).json({ error: "Please log in to continue." });
  next();
});
app.get("/api/me", (req, res) =>
  res.json({
    ...db
      .prepare(
        "SELECT name,language,speed,default_present FROM teacher WHERE id=?",
      )
      .get(req.teacher),
    aiKey: !!process.env.GEMINI_API_KEY,
  }),
);
app.post("/api/logout", (req, res) => {
  db.prepare("DELETE FROM session WHERE token=?").run(req.token);
  res.clearCookie("talkroll").json({ ok: true });
});
app.get("/api/classes", (req, res) =>
  res.json(
    db
      .prepare(
        `SELECT c.*,(SELECT COUNT(*) FROM student WHERE class=c.id) AS count,
 (SELECT MAX(date) FROM attendance WHERE class=c.id) AS last FROM class c WHERE teacher=? ORDER BY c.id`,
      )
      .all(req.teacher),
  ),
);
app.post("/api/classes", (req, res) => {
  const { name, section, subject } = req.body;
  const id = db
    .prepare("INSERT INTO class(teacher,name,section,subject) VALUES(?,?,?,?)")
    .run(
      req.teacher,
      clean(name, "class name"),
      clean(section, "section"),
      clean(subject, "subject"),
    ).lastInsertRowid;
  res.json({ id });
});
app.use("/api/classes/:id", (req, res, next) => {
  req.group = db
    .prepare("SELECT * FROM class WHERE id=? AND teacher=?")
    .get(req.params.id, req.teacher);
  if (!req.group) fail("Class was not found.", 404);
  next();
});
app.get("/api/classes/:id/students", (req, res) =>
  res.json(
    db
      .prepare("SELECT id,roll,name FROM student WHERE class=? ORDER BY roll")
      .all(req.group.id),
  ),
);
function student(row) {
  const roll = Number(row.roll);
  if (!Number.isSafeInteger(roll) || roll < 1)
    fail("Roll must be a positive whole number.");
  return [roll, clean(row.name, "student name")];
}
app.post("/api/classes/:id/students", (req, res) => {
  if (
    !Array.isArray(req.body.rows) ||
    !req.body.rows.length ||
    req.body.rows.length > 5000
  )
    fail("Choose between 1 and 5,000 rows.");
  const insert = db.prepare(
    "INSERT INTO student(class,roll,name) VALUES(?,?,?)",
  );
  db.transaction(() =>
    req.body.rows.forEach((row) => insert.run(req.group.id, ...student(row))),
  )();
  res.json({ ok: true });
});
app.put("/api/classes/:id/students/:sid", (req, res) => {
  const result = db
    .prepare("UPDATE student SET roll=?,name=? WHERE id=? AND class=?")
    .run(...student(req.body), req.params.sid, req.group.id);
  if (!result.changes) fail("Student was not found.", 404);
  res.json({ ok: true });
});
app.delete("/api/classes/:id/students/:sid", (req, res) => {
  db.prepare("DELETE FROM student WHERE class=? AND id=?").run(
    req.group.id,
    req.params.sid,
  );
  res.json({ ok: true });
});
/* feature routes */
registerRoutes(app);
reportRoutes(app);
app.put("/api/settings", (req, res) => {
  const { language, speed, default_present } = req.body;
  if (
    !["en-IN", "te-IN", "hi-IN"].includes(language) ||
    ![0.75, 1, 1.25, 1.5].includes(speed) ||
    ![0, 1].includes(default_present)
  )
    fail("Choose valid voice and register settings.");
  db.prepare(
    "UPDATE teacher SET language=?, speed=?, default_present=? WHERE id=?",
  ).run(language, speed, default_present, req.teacher);
  res.json({ ok: true });
});
app.use((err, req, res, next) => {
  const duplicate = err.code === "SQLITE_CONSTRAINT_UNIQUE";
  res.status(duplicate ? 409 : err.status || 500).json({
    error: duplicate
      ? "That roll number is already in this class."
      : err.status
        ? err.message
        : "Something went wrong. Please try again.",
  });
});
const port = process.argv.includes("--port")
  ? process.argv[process.argv.indexOf("--port") + 1]
  : process.env.PORT || 3000;
const listener = app.listen(Number(port), "0.0.0.0", () =>
  console.log("TalkRoll listening on port " + listener.address().port),
);
