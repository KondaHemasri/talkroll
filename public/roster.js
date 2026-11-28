import { distance } from "./parser.js";
import {
  $,
  api,
  action,
  btn,
  cancel,
  chooser,
  endpoint,
  esc,
  field,
  form,
  modal,
  note,
  state,
} from "./shared.js";
const norm = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "");
export function studentForm(refresh, existing) {
  modal(
    "<h2>" +
      (existing ? "Edit student" : "Add student") +
      '</h2><form id="studentForm" class="stack">' +
      field("name", "Student name", existing?.name) +
      field("roll", "Roll number", existing?.roll, "number") +
      '<div class="actions">' +
      btn("save", "Save student", "check", "primary", "submit") +
      cancel() +
      "</div></form>",
  );
  $("studentForm").onsubmit = action(async (e) => {
    e.preventDefault();
    const data = form(e.target);
    await api(
      endpoint("/students" + (existing ? "/" + existing.id : "")),
      existing ? "PUT" : "POST",
      existing ? data : { rows: [data] },
    );
    $("dialog").close();
    await refresh();
    note("Student saved.");
  });
}
export function students(refresh) {
  $("main").innerHTML =
    '<div class="heading"><h1>Students</h1><div class="actions">' +
    btn("import", "Import", "upload", "primary") +
    btn("add", "Add student", "plus") +
    "</div></div>" +
    chooser() +
    '<input hidden id="file" type="file" accept=".xlsx,.csv"><section class="panel list"><h2>Class roster</h2><p>' +
    state.roster.length +
    " students</p><table><thead><tr><th>Roll</th><th>Name</th><th>Actions</th></tr></thead><tbody>" +
    state.roster
      .map(
        (s) =>
          "<tr><td>" +
          s.roll +
          "</td><td>" +
          esc(s.name) +
          '</td><td><div class="actions">' +
          btn("edit" + s.id, "Edit", "edit") +
          btn("del" + s.id, "Delete", "trash") +
          "</div></td></tr>",
      )
      .join("") +
    "</tbody></table></section>";
  if (!state.roster.length) {
    const list = $("main").querySelector(".list");
    list.innerHTML =
      "<h2>Class roster</h2><p>No students yet. Import a roster or add your first student.</p>";
  }
  $("import").onclick = () => $("file").click();
  $("add").onclick = () => studentForm(refresh);
  $("file").onchange = action(async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    e.target.value = "";
    if (f.size > 5e6) throw Error("Choose a file under 5 MB.");
    let data;
    try {
      const wb = XLSX.read(await f.arrayBuffer(), {
        type: "array",
        sheetRows: 5002,
      });
      data = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {
        header: 1,
        blankrows: true,
        defval: "",
        raw: false,
      });
    } catch {
      throw Error("Unable to read this file. Try a CSV or Excel workbook.");
    }
    if (data.length > 5001)
      throw Error("Import at most 5,000 students at a time.");
    if (e.target.isConnected) preview(data, refresh);
  });
  for (const s of state.roster) {
    $("edit" + s.id).onclick = () => studentForm(refresh, s);
    $("del" + s.id).onclick = () => {
      modal(
        "<h2>Delete " +
          esc(s.name) +
          '?</h2><p>This removes their attendance and marks from this class.</p><div class="actions">' +
          btn("remove", "Delete student", "trash", "primary") +
          cancel() +
          "</div>",
      );
      $("remove").onclick = action(async () => {
        await api(endpoint("/students/" + s.id), "DELETE");
        $("dialog").close();
        await refresh();
        note("Student removed.");
      });
    };
  }
}
function preview(data, refresh) {
  const headers = (data.shift() || []).map(norm);
  const col = (re) => headers.findIndex((h) => re.test(h));
  const name = col(
    /^(?:name|fullname|nameofthe(?:student|pupil)|nameofstudent|studentname|studentfullname|pupilname)$/,
  );
  const roll = col(
    /^(?:roll(?:no|number|num|id)?|reg(?:istration)?(?:no|number|id)|studentid|admissionno|rno)$/,
  );
  const section = col(/^(?:section|sec|division|classsection)$/);
  if (name < 0 || roll < 0)
    throw Error(
      "Add column headings for student name and roll number, then import again.",
    );
  const group = state.classes.find((c) => c.id === state.id);
  const rows = data.map((r) => ({
    name: String(r[name] || "").trim(),
    roll: String(r[roll] || "").trim(),
    section: r[section] || "",
    blank: r.every((x) => !String(x).trim()),
    skip: false,
    approved: false,
  }));
  function draw() {
    const used = new Set(state.roster.map((s) => s.roll)),
      names = state.roster.map((s) => s.name);
    let issues = 0;
    const body = rows
      .map((r, i) => {
        if (r.skip) return "<p>Row " + (i + 2) + " skipped.</p>";
        let issue = "",
          near = "";
        if (r.blank) issue = "Blank row";
        else if (r.section && norm(r.section) !== norm(group.section))
          issue = "Different section: " + r.section;
        else if (!r.name) issue = "Missing name";
        else if (!Number.isSafeInteger(+r.roll) || +r.roll < 1)
          issue = "Invalid roll number";
        else if (used.has(+r.roll)) issue = "Duplicate roll number";
        else if (!r.approved) {
          near =
            names.find(
              (n) =>
                Math.abs(norm(n).length - norm(r.name).length) < 3 &&
                distance(norm(n), norm(r.name)) <=
                  Math.max(1, Math.floor(norm(n).length * 0.15)),
            ) || "";
          if (near) issue = "Similar name: " + near;
        }
        if (issue) issues++;
        used.add(+r.roll);
        if (r.name) names.push(r.name);
        return (
          '<div class="panel stack"><strong>Row ' +
          (i + 2) +
          " · " +
          esc(r.name || "Unnamed") +
          '</strong><div class="row">' +
          field("roll" + i, "Roll", r.roll) +
          field("name" + i, "Name", r.name) +
          "</div>" +
          (issue ? '<p class="problem">' + esc(issue) + "</p>" : "") +
          '<div class="actions">' +
          btn("skip" + i, "Skip", "close") +
          (near
            ? btn("keep" + i, "Keep both", "check") +
              btn("fix" + i, "Use spelling", "edit")
            : "") +
          (issue && r.section && norm(r.section) !== norm(group.section)
            ? btn("move" + i, "Use this section", "check")
            : "") +
          "</div></div>"
        );
      })
      .join("");
    modal(
      "<h2>Preview import</h2><p>" +
        rows.filter((r) => !r.skip).length +
        " selected · " +
        issues +
        ' issues to review</p><p id="importReason"></p>' +
        body +
        '<div class="actions">' +
        btn("confirmImport", "Confirm import", "check", "primary") +
        cancel() +
        "</div>",
    );
    rows.forEach((r, i) => {
      if (r.skip) return;
      for (const prop of ["name", "roll"])
        document.querySelector('[name="' + prop + i + '"]').onchange = (e) => {
          r[prop] = e.target.value.trim();
          r.blank = false;
          r.approved = false;
          draw();
        };
      $("skip" + i).onclick = () => {
        r.skip = true;
        draw();
      };
      if ($("move" + i))
        $("move" + i).onclick = () => {
          r.section = group.section;
          draw();
        };
      if ($("keep" + i)) {
        const candidate = $("fix" + i)
          .closest(".panel")
          .querySelector(".problem")
          .textContent.slice(14);
        $("keep" + i).onclick = () => {
          r.approved = true;
          draw();
        };
        $("fix" + i).onclick = () => {
          r.name = candidate;
          r.approved = true;
          draw();
        };
      }
    });
    $("confirmImport").disabled = !!issues || rows.every((r) => r.skip);
    $("importReason").textContent = rows.every((r) => r.skip)
      ? "Select a file with at least one student row to import."
      : issues
        ? "Resolve or skip the flagged rows to enable Confirm import."
        : "";
    $("confirmImport").setAttribute("aria-describedby", "importReason");
    $("confirmImport").onclick = action(async () => {
      await api(endpoint("/students"), "POST", {
        rows: rows.filter((r) => !r.skip),
      });
      $("dialog").close();
      await refresh();
      note("Roster imported.");
    });
  }
  draw();
}
