import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
mkdirSync("data", { recursive: true });
export const db = new Database("data/talkroll.sqlite");
db.pragma("foreign_keys = ON");
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS teacher (
 id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, password TEXT NOT NULL, name TEXT NOT NULL,
 language TEXT DEFAULT 'en-IN', speed REAL DEFAULT 1, default_present INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS class (
 id INTEGER PRIMARY KEY, teacher INTEGER NOT NULL REFERENCES teacher(id), name TEXT NOT NULL,
 section TEXT NOT NULL, subject TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS student (
 id INTEGER PRIMARY KEY, class INTEGER NOT NULL REFERENCES class(id), roll INTEGER NOT NULL,
 name TEXT NOT NULL, UNIQUE(class,roll), UNIQUE(class,id)
);
CREATE TABLE IF NOT EXISTS attendance (
 class INTEGER NOT NULL, date TEXT NOT NULL, student INTEGER NOT NULL, status TEXT NOT NULL,
 FOREIGN KEY(class,student) REFERENCES student(class,id) ON DELETE CASCADE, PRIMARY KEY(class,date,student)
);
CREATE TABLE IF NOT EXISTS marks (
 class INTEGER NOT NULL, date TEXT NOT NULL, exam TEXT NOT NULL, maximum REAL NOT NULL, student INTEGER NOT NULL,
 score REAL NOT NULL, FOREIGN KEY(class,student) REFERENCES student(class,id) ON DELETE CASCADE,
 PRIMARY KEY(class,date,exam,student)
);
CREATE TABLE IF NOT EXISTS session (token TEXT PRIMARY KEY, teacher INTEGER REFERENCES teacher(id), expires INTEGER NOT NULL);
`);
const first =
  "Anil Sita Rahul Aditi Arjun Kavya Nikhil Meera Varun Ananya Ishan Ravi Divya Nisha Sanjay Harini Aditya Pooja Surya Bhavana Kiran Neha Rohan Anusha Naveen Shruti Vivek Madhavi Akhil Tanvi Manish Padma Vijay Swathi Harsha Deepa Gopal Radha Suresh Vidya Ajay Sneha Siddharth Lakshmi Ravi".split(
    " ",
  );
const last = "Reddy Sharma Nair Patel Rao Iyer Joshi Naidu Shah Verma".split(
  " ",
);
export const seed = db.transaction((teacher) => {
  const addClass = db.prepare(
    "INSERT INTO class(teacher,name,section,subject) VALUES(?,?,?,?)",
  );
  const addStudent = db.prepare(
    "INSERT INTO student(class,roll,name) VALUES(?,?,?)",
  );
  const attend = db.prepare("INSERT INTO attendance VALUES(?,?,?,?)");
  const mark = db.prepare("INSERT INTO marks VALUES(?,?,?,?,?,?)");
  for (const [name, section, subject, count] of [
    ["CSE", "A", "Data Structures", 90],
    ["CSE", "B", "Data Structures", 60],
    ["ECE", "A", "Maths", 60],
  ]) {
    const c = addClass.run(teacher, name, section, subject).lastInsertRowid;
    for (let roll = 1; roll <= count; roll++) {
      const given =
        roll <= 45
          ? first[roll - 1]
          : [
              "Sai",
              "Ashwin",
              "Charan",
              "Geetha",
              "Prakash",
              "Sahana",
              "Vamsi",
              "Keerthi",
              "Tarun",
            ][Math.floor((roll - 46) / 5)];
      const full =
        roll === 12
          ? "Ravi Kumar"
          : roll === 45
            ? "Ravi Teja"
            : given + " " + last[(roll - 1) % 10];
      const s = addStudent.run(c, roll, full).lastInsertRowid;
      for (let offset = 1; offset <= 3; offset++) {
        const date = new Date(
          Date.now() - offset * 86400000,
        ).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        attend.run(
          c,
          date,
          s,
          (roll + offset) % 8 === 0
            ? "absent"
            : roll % 17 === 0
              ? "late"
              : "present",
        );
        if (offset !== 2)
          mark.run(
            c,
            date,
            "Quiz " + (offset === 3 ? "1" : "2"),
            20,
            s,
            11 + ((roll + offset) % 10),
          );
      }
    }
  }
});
