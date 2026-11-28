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
  emptyState,
  request,
  modal,
  today,
} from "./shared.js";
export function reports(openRegister) {
  const date = today(),
    start = new Date(Date.parse(date) - 29 * 86400000)
      .toISOString()
      .slice(0, 10),
    path = endpoint("/reports");
  let current = "attendance",
    data = { attendance: [], marks: [] },
    serial = 0,
    params,
    valid = false;
  $("main").innerHTML =
    '<div class="heading"><h1>Reports</h1>' +
    btn("export", "Export", "download", "primary") +
    '</div><section class="stack"><div class="row">' +
    chooser() +
    field("from", "From", start, "date") +
    field("to", "To", date, "date") +
    '</div><div class="segment">' +
    btn("attendanceView", "Attendance", "people", "active") +
    btn("marksView", "Marks", "report") +
    '</div><div id="reportBody" class="panel stack"></div></section>';
  const body = $("reportBody");
  function draw() {
    if (
      (current === "attendance" && !data.attendance.some((r) => r.Recorded)) ||
      (current === "marks" && !data.marks.length)
    ) {
      body.innerHTML = emptyState(
        "No " + current + " recorded in this date range.",
        "Open register",
        "book",
      );
      $("emptyAction").onclick = () => openRegister(current);
      if (current === "marks" || !data.attendance.length) return;
    }
    if (current === "attendance") {
      if (data.attendance.some((r) => r.Recorded)) body.replaceChildren();
      body.insertAdjacentHTML(
        "beforeend",
        '<h2>Attendance by student</h2><p>Late counts as attended. Students below 75% are highlighted.</p><div class="list"><table><thead><tr><th>Roll</th><th>Student</th><th>Attended</th><th>Recorded</th><th>Attendance</th></tr></thead><tbody>' +
          data.attendance
            .map(
              (r) =>
                "<tr><td>" +
                r.Roll +
                "</td><td>" +
                esc(r.Name) +
                "</td><td>" +
                (r.Present + r.Late) +
                "</td><td>" +
                r.Recorded +
                '</td><td><span class="pill ' +
                (r.Percentage !== null && r.Percentage < 75 ? "absent" : "") +
                '">' +
                (r.Percentage === null ? "—" : r.Percentage + "%") +
                "</span></td></tr>",
            )
            .join("") +
          "</tbody></table></div>",
      );
    } else {
      body.innerHTML =
        '<h2>Exam marks</h2><label>Exam<select id="examFilter"><option value="">All exams</option>' +
        [...new Set(data.marks.map((r) => r.Exam))]
          .map((n) => "<option>" + esc(n) + "</option>")
          .join("") +
        '</select></label><div class="list" id="examTable"></div>';
      const filter = () => {
        const rows = data.marks.filter(
          (r) => !$("examFilter").value || r.Exam === $("examFilter").value,
        );
        $("examTable").innerHTML = rows.length
          ? "<table><thead><tr><th>Date</th><th>Exam</th><th>Roll</th><th>Student</th><th>Marks</th></tr></thead><tbody>" +
            rows
              .map(
                (r) =>
                  "<tr><td>" +
                  esc(r.Date) +
                  "</td><td>" +
                  esc(r.Exam) +
                  "</td><td>" +
                  r.Roll +
                  "</td><td>" +
                  esc(r.Name) +
                  "</td><td>" +
                  r.Marks +
                  " / " +
                  r.Maximum +
                  "</td></tr>",
              )
              .join("") +
            "</tbody></table>"
          : "<p>No marks in this date range.</p>";
      };
      $("examFilter").onchange = filter;
      filter();
    }
  }
  async function load() {
    const i = ++serial,
      from = document.querySelector("[name=from]").value,
      to = document.querySelector("[name=to]").value;
    valid = false;
    $("export").disabled = true;
    $("export").setAttribute("aria-describedby", "reportBody");
    params = new URLSearchParams({ from, to });
    if (!from || !to || from > to) {
      body.textContent = "Choose a start date on or before the end date.";
      return;
    }
    body.textContent = "Loading report…";
    let result;
    try {
      result = await api(path + "?" + params);
    } catch (error) {
      if (i !== serial || !body.isConnected) return;
      body.innerHTML = emptyState(error.message, "Retry report", "back");
      $("emptyAction").onclick = load;
      return;
    }
    if (i !== serial || !body.isConnected) return;
    data = result;
    valid = true;
    $("export").disabled = false;
    draw();
  }
  for (const mode of ["attendance", "marks"])
    $(mode + "View").onclick = () => {
      current = mode;
      for (const k of ["attendance", "marks"])
        $(k + "View").classList.toggle("active", k === mode);
      if (valid) draw();
    };
  for (const k of ["from", "to"])
    document.querySelector("[name=" + k + "]").onchange = load;
  $("export").onclick = () => {
    const query = new URLSearchParams(params);
    query.set("view", current);
    if ($("examFilter")?.value) query.set("exam", $("examFilter").value);
    modal(
      '<h2>Export report</h2><p>Excel includes attendance totals, daily entries and marks. CSV contains the selected report.</p><div class="actions">' +
        btn("excel", "Excel (.xlsx)", "download", "primary") +
        btn("csv", "CSV", "download") +
        cancel() +
        "</div>",
    );
    for (const [id, format] of [
      ["excel", "xlsx"],
      ["csv", "csv"],
    ])
      $(id).onclick = action(async () => {
        query.set("format", format);
        const a = document.createElement("a");
        const blob = await request(path + "?" + query, "GET", undefined, true);
        a.href = URL.createObjectURL(blob);
        a.download = "TalkRoll-" + current + "." + format;
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        document.body.append(a);
        a.click();
        a.remove();
        $("dialog").close();
      });
  };
  return load();
}
