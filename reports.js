import * as XLSX from "xlsx";
import { db } from "./db.js";
function report(id, from, to) {
  const attendance = db
    .prepare(
      `SELECT s.roll AS Roll,s.name AS Name,
 count(a.student) AS Recorded,
 sum(CASE WHEN status='present' THEN 1 ELSE 0 END) AS Present,
 sum(CASE WHEN status='late' THEN 1 ELSE 0 END) AS Late,
 sum(CASE WHEN status='absent' THEN 1 ELSE 0 END) AS Absent,
 round(100.0*sum(CASE WHEN status IN ('present','late') THEN 1 ELSE 0 END)/nullif(count(a.student),0),1) AS Percentage
 FROM student s LEFT JOIN attendance a ON a.student=s.id AND a.date BETWEEN ? AND ?
 WHERE s.class=? GROUP BY s.id ORDER BY s.roll`,
    )
    .all(from, to, id);
  const marks = db
    .prepare(
      `SELECT m.date AS Date,m.exam AS Exam,s.roll AS Roll,s.name AS Name,m.score AS Marks,m.maximum AS Maximum
 FROM marks m JOIN student s ON s.id=m.student WHERE m.class=? AND m.date BETWEEN ? AND ? ORDER BY m.date DESC,m.exam,s.roll`,
    )
    .all(id, from, to);
  const daily = db
    .prepare(
      `SELECT a.date AS Date,s.roll AS Roll,s.name AS Name,a.status AS Status FROM attendance a
 JOIN student s ON s.id=a.student WHERE a.class=? AND a.date BETWEEN ? AND ? ORDER BY a.date DESC,s.roll`,
    )
    .all(id, from, to);
  return { attendance, marks, daily };
}
const columns = {
  attendance: [
    "Roll",
    "Name",
    "Recorded",
    "Present",
    "Late",
    "Absent",
    "Percentage",
  ],
  marks: ["Date", "Exam", "Roll", "Name", "Marks", "Maximum"],
  daily: ["Date", "Roll", "Name", "Status"],
};
function csvCell(v) {
  const value =
    typeof v === "string" && /^[\s]*[=+@-]/.test(v) ? "'" + v : String(v ?? "");
  return '"' + value.replaceAll('"', '""') + '"';
}
export function reportRoutes(app) {
  app.get("/api/classes/:id/reports", (req, res) => {
    const {
      from = "0001-01-01",
      to = "9999-12-31",
      format,
      view = "attendance",
      exam,
    } = req.query;
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
      from > to
    )
      return res
        .status(400)
        .json({ error: "Choose a start date on or before the end date." });
    const result = report(req.group.id, from, to);
    if (exam) result.marks = result.marks.filter((m) => m.Exam === exam);
    if (!format)
      return res.json({ attendance: result.attendance, marks: result.marks });
    if (format === "xlsx") {
      const book = XLSX.utils.book_new();
      for (const [key, title] of [
        ["attendance", "Attendance summary"],
        ["daily", "Daily register"],
        ["marks", "Marks"],
      ]) {
        const sheet = XLSX.utils.json_to_sheet(result[key], {
          header: columns[key],
        });
        sheet["!cols"] = columns[key].map((k) => ({
          wch: k === "Name" || k === "Exam" ? 28 : 14,
        }));
        XLSX.utils.book_append_sheet(book, sheet, title);
      }
      return res
        .attachment("TalkRoll-class-" + req.group.id + ".xlsx")
        .send(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
    }
    if (format !== "csv" || !Object.hasOwn(columns, view))
      return res.status(400).json({ error: "Choose Excel or CSV." });
    const keys = columns[view],
      lines = [keys, ...result[view].map((r) => keys.map((k) => r[k]))];
    res
      .attachment("TalkRoll-" + view + ".csv")
      .type("text/csv")
      .send("\uFEFF" + lines.map((r) => r.map(csvCell).join(",")).join("\r\n"));
  });
}
