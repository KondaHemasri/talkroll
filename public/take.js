import {
  $,
  api,
  btn,
  cancel,
  chooser,
  endpoint,
  esc,
  field,
  form,
  icon,
  modal,
  note,
  state,
  today,
} from "./shared.js";
import { parse } from "./parser.js";
export const languages = {
  "en-IN": "English · India",
  "te-IN": "తెలుగు",
  "hi-IN": "हिन्दी",
};
export const languageOptions = (value) =>
  Object.entries(languages)
    .map(
      ([k, v]) =>
        '<option value="' +
        k +
        '" ' +
        (k === value ? "selected" : "") +
        ">" +
        v +
        "</option>",
    )
    .join("");
let generation = 0,
  recognition;
export function leaveTake() {
  generation++;
  if (recognition) {
    recognition.onend = null;
    recognition.onresult = null;
    recognition.abort();
    recognition = null;
  }
  window.speechSynthesis?.cancel();
}
export async function take(refresh) {
  const initial = ++generation;
  let mode = "attendance",
    base = "",
    values = new Map(),
    issues = [],
    rest = !!state.me.default_present,
    ready = false,
    dirty = false,
    busy = false,
    sequence = 0,
    nextTemp = -1;
  let roster = [...state.roster],
    limit = 20;
  const interim = new Map();
  const Recognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  $("main").innerHTML =
    '<div class="heading"><h1>Take register</h1></div><div class="stack"><div class="row">' +
    chooser() +
    field("date", "Date", today(), "date") +
    '</div><div class="segment" id="mode">' +
    btn("attendance", "Attendance", "people", "active") +
    btn("marks", "Marks", "report") +
    '</div><div id="examFields" class="row" hidden>' +
    field("exam", "Exam name", "Class test") +
    field("maximum", "Out of", 20, "number") +
    '</div><section class="panel recorder stack"><div class="cardhead"><h2>Voice register</h2><select id="lang" aria-label="Voice language">' +
    languageOptions(state.me.language) +
    "</select></div>" +
    btn("mic", "Start listening", "mic", "mic") +
    '<p id="micMessage" aria-live="polite"></p><p id="heard" aria-live="polite"></p><form id="command" class="entry"><label>Type instead<input id="words" autocomplete="off"></label>' +
    btn("apply", "Apply", "next", "primary", "submit") +
    '</form></section><section class="panel stack"><div class="cardhead"><h2>Review register</h2><span id="draftState"></span></div><p id="summary" aria-live="polite"></p><div id="issues" class="stack"></div><div class="actions">' +
    btn("read", "Read back", "sound") +
    btn("confirm", "Confirm", "check", "primary") +
    '</div><div class="list"><table><thead><tr><th>Roll</th><th>Student</th><th id="valueTitle">Attendance</th></tr></thead><tbody id="live"></tbody></table></div></section></div>';
  const input = (name) => document.querySelector('[name="' + name + '"]');
  const path = endpoint("/register"),
    undoPath = endpoint("/undo");
  const scope = () => ({
    date: input("date").value,
    mode,
    exam: input("exam").value.trim(),
  });
  function active() {
    return generation === initial;
  }
  function val(s) {
    return (
      interim.get(s.id) ??
      values.get(s.id) ??
      (mode === "attendance" && rest ? "present" : null)
    );
  }
  function setStatus() {
    dirty = true;
    render();
  }
  function summary() {
    if (mode === "marks") {
      const marked = roster.filter((s) => val(s) !== null);
      return (
        marked.length +
        " marks entered out of " +
        limit +
        ". " +
        marked
          .slice(0, 5)
          .map((s) => s.name + " " + val(s))
          .join(", ") +
        (marked.length > 5 ? " and " + (marked.length - 5) + " more" : "") +
        ". Correct?"
      );
    }
    return (
      ["absent", "late", "present"]
        .map((status) => {
          const group = roster.filter((s) => val(s) === status);
          const details =
            status === "present" || !group.length
              ? ""
              : ": " +
                group
                  .slice(0, 6)
                  .map((s) =>
                    status === "late" ? "roll " + s.roll : s.name.split(" ")[0],
                  )
                  .join(" and ") +
                (group.length > 6 ? " and others" : "");
          return group.length + " " + status + details + ".";
        })
        .join(" ") + " Correct?"
    );
  }
  function speak() {
    if (!window.speechSynthesis) {
      note("Read-back audio is unavailable. Review the summary on screen.");
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(summary());
    u.lang = "en-IN";
    u.rate = state.me.speed;
    window.speechSynthesis.speak(u);
  }
  async function load() {
    const serial = ++sequence;
    interim.clear();
    ready = false;
    dirty = false;
    issues = [];
    values.clear();
    rest = !!state.me.default_present;
    roster = [...state.roster];
    const q = scope();
    render();
    if (!q.date || (mode === "marks" && !q.exam)) return;
    const data = await api(path + "?" + new URLSearchParams(q));
    if (!active() || serial !== sequence) return;
    base = data.version;
    values = new Map(data.rows.map((r) => [r.student, r.status ?? r.score]));
    if (data.rows.length) {
      rest = false;
      if (mode === "marks")
        input("maximum").value = limit = data.rows[0].maximum;
    }
    ready = true;
    render();
  }
  function render() {
    $("valueTitle").textContent = mode === "marks" ? "Marks" : "Attendance";
    $("summary").textContent = summary();
    $("draftState").textContent = dirty
      ? "Unsaved draft"
      : ready
        ? "Ready"
        : "Loading…";
    const invalid = roster.filter(
      (s) =>
        mode === "marks" && val(s) !== null && (val(s) < 0 || val(s) > limit),
    );
    $("confirm").disabled =
      busy ||
      interim.size > 0 ||
      !ready ||
      !dirty ||
      !!issues.length ||
      !!invalid.length ||
      !roster.some((s) => val(s) !== null) ||
      (mode === "marks" && limit <= 0);
    $("apply").disabled = !ready || busy;
    $("live").innerHTML = roster
      .map((s) => {
        const v = val(s);
        const uncertain = issues.some((x) =>
          x.choices?.some((c) => c.id === s.id),
        );
        return (
          '<tr class="' +
          (uncertain ? "warning" : "") +
          '"><td>' +
          s.roll +
          "</td><td>" +
          esc(s.name) +
          '</td><td><button class="' +
          (invalid.includes(s) ? "bad" : mode === "attendance" ? esc(v) : "") +
          '" data-edit="' +
          s.id +
          '">' +
          icon("edit") +
          esc(v ?? "Unmarked") +
          "</button></td></tr>"
        );
      })
      .join("");
    $("live").onclick = (e) => {
      const id = e.target.closest("[data-edit]")?.dataset.edit;
      if (id) edit(roster.find((s) => s.id === +id));
    };
    $("issues").innerHTML =
      issues
        .map((x, i) => {
          const choices = x.choices || [],
            buttons = choices
              .map(
                (s) =>
                  '<button data-choice="' +
                  s.id +
                  '" data-i="' +
                  i +
                  '">' +
                  icon("check") +
                  esc(s.name + " (roll " + s.roll + ")") +
                  "</button>",
              )
              .join("");
          const msg =
            x.message ||
            (choices.length > 1
              ? choices
                  .map((s) => s.name + " (roll " + s.roll + ")")
                  .join(" or ") + "?"
              : choices.length
                ? "Did you mean " + choices[0].name + "?"
                : "I didn’t find " + x.target + ". Add or skip?");
          return (
            '<div class="warning panel stack"><strong>' +
            esc(msg) +
            '</strong><div class="actions">' +
            buttons +
            (!x.message && !choices.length
              ? btn("new" + i, "Add student", "plus")
              : "") +
            btn("skip" + i, "Skip", "close") +
            "</div></div>"
          );
        })
        .join("") +
      invalid
        .map((s) => {
          const v = val(s),
            guess = v / 10;
          return (
            '<div class="panel bad stack"><strong>' +
            esc(
              s.name.split(" ")[0] +
                " " +
                v +
                "? " +
                (guess >= 0 && guess <= limit
                  ? "Did you mean " + guess + "?"
                  : "Check this mark."),
            ) +
            '</strong><div class="actions">' +
            (guess >= 0 && guess <= limit
              ? btn("guess" + s.id, "Use " + guess, "check")
              : "") +
            btn("adjust" + s.id, "Edit mark", "edit") +
            "</div></div>"
          );
        })
        .join("");
    issues.forEach((x, i) => {
      $("skip" + i).onclick = () => {
        issues.splice(i, 1);
        setStatus();
      };
      if ($("new" + i)) $("new" + i).onclick = () => addUnknown(i);
    });
    $("issues")
      .querySelectorAll("[data-choice]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            const [x] = issues.splice(+b.dataset.i, 1);
            values.set(+b.dataset.choice, x.value);
            setStatus();
          }),
      );
    invalid.forEach((s) => {
      if ($("guess" + s.id))
        $("guess" + s.id).onclick = () => {
          values.set(s.id, val(s) / 10);
          setStatus();
        };
      $("adjust" + s.id).onclick = () => edit(s);
    });
  }
  function edit(s) {
    const options = ["present", "absent", "late"];
    modal(
      "<h2>" +
        esc(s.name) +
        '</h2><form id="editEntry" class="stack">' +
        (mode === "marks"
          ? field("score", "Marks", val(s) ?? "", "number")
          : '<label>Attendance<select name="status">' +
            options
              .map(
                (v) =>
                  "<option " +
                  (val(s) === v ? "selected" : "") +
                  ">" +
                  v +
                  "</option>",
              )
              .join("") +
            "</select></label>") +
        '<div class="actions">' +
        btn("setValue", "Apply", "check", "primary", "submit") +
        cancel() +
        "</div></form>",
    );
    if (mode === "marks") $("editEntry").elements.score.step = "any";
    $("editEntry").onsubmit = (e) => {
      e.preventDefault();
      const d = form(e.target);
      values.set(s.id, mode === "marks" ? Number(d.score) : d.status);
      $("dialog").close();
      setStatus();
    };
  }
  function addUnknown(i) {
    const x = issues[i],
      n = x.target.match(/^roll (\d+)$/);
    modal(
      '<h2>Add to draft</h2><form id="unknown" class="stack">' +
        field("name", "Student name", n ? "" : x.target) +
        field(
          "roll",
          "Roll number",
          n ? n[1] : Math.max(0, ...roster.map((s) => s.roll)) + 1,
          "number",
        ) +
        '<div class="actions">' +
        btn("addDraft", "Add to draft", "plus", "primary", "submit") +
        cancel() +
        "</div></form>",
    );
    $("unknown").onsubmit = (e) => {
      e.preventDefault();
      const d = form(e.target),
        roll = Number(d.roll);
      if (
        !Number.isSafeInteger(roll) ||
        roll < 1 ||
        roster.some((s) => s.roll === roll)
      ) {
        input("roll").setCustomValidity("Use an unused positive roll.");
        input("roll").reportValidity();
        input("roll").oninput = () => input("roll").setCustomValidity("");
        return;
      }
      const s = { id: nextTemp--, roll, name: d.name.trim() };
      roster.push(s);
      values.set(s.id, x.value);
      issues.splice(i, 1);
      $("dialog").close();
      setStatus();
    };
  }
  async function confirm() {
    if ($("confirm").disabled) {
      note("Review the draft and resolve any highlighted entries first.");
      return;
    }
    busy = true;
    render();
    const rows = roster
      .filter((s) => val(s) !== null)
      .map((s) => ({
        student: s.id,
        value: val(s),
        newStudent: s.id < 0 ? { roll: s.roll, name: s.name } : undefined,
      }));
    try {
      const result = await api(path, "POST", {
        ...scope(),
        maximum: limit,
        version: base,
        rows,
      });
      if (!active()) return;
      state.roster = await api(endpoint("/students"));
      await load();
      note("Register saved.", 10000);
      const toast = $("toast");
      toast.innerHTML = "Register saved. " + btn("undo", "Undo", "back");
      const undo = $("undo");
      toast.hidden = false;
      undo.onclick = async () => {
        await api(undoPath, "POST", { token: result.token });
        note("Save undone.");
        if (active()) {
          state.roster = await api(endpoint("/students"));
          await load();
        }
      };
      setTimeout(() => {
        if (undo.isConnected) toast.hidden = true;
      }, 10000);
    } finally {
      busy = false;
      if (active()) render();
    }
  }
  function process(text) {
    if (!ready || busy) return;
    $("heard").textContent = "Heard: " + (text || "…");
    const p = parse(text, roster, mode, limit);
    if (p.confirm) {
      confirm();
      return;
    }
    if (!text.trim()) {
      note(p.errors[0]);
      return;
    }
    if (mode === "marks") {
      limit = p.maximum;
      input("maximum").value = limit;
    }
    if (p.rest) rest = true;
    for (const x of p.entries) {
      if (x.choices.length === 1 && x.confidence >= 0.8)
        values.set(x.choices[0].id, x.value);
      else issues.push(x);
    }
    issues.push(...p.errors.map((message) => ({ message })));
    setStatus();
    if (!issues.length && !$("confirm").disabled) speak();
  }
  $("command").onsubmit = (e) => {
    e.preventDefault();
    process($("words").value);
    $("words").value = "";
  };
  $("micMessage").textContent = Recognition
    ? "Tap the mic and speak names or roll numbers."
    : "Speech recognition is unavailable here. Use Type instead.";
  $("mic").disabled = !Recognition;
  $("mic").onclick = () => {
    if (recognition) {
      recognition.stop();
      return;
    }
    window.speechSynthesis?.cancel();
    const rec = new Recognition();
    recognition = rec;
    rec.lang = $("lang").value;
    rec.interimResults = true;
    rec.continuous = false;
    let heard = false,
      failed = false;
    rec.onstart = () => {
      $("mic").innerHTML = icon("mic") + "Stop listening";
      $("micMessage").textContent = "Listening…";
    };
    rec.onresult = (e) => {
      if (!active() || busy) return;
      interim.clear();
      for (let i = e.resultIndex; i < e.results.length; i++) {
        heard = true;
        const text = e.results[i][0].transcript;
        $("heard").textContent = "Heard: " + text;
        if (e.results[i].isFinal) {
          process(text);
          continue;
        }
        const partial = parse(text, roster, mode, limit);
        for (const entry of partial.entries) {
          if (entry.confidence >= 0.8 && entry.choices.length === 1)
            interim.set(entry.choices[0].id, entry.value);
        }
        render();
      }
    };
    rec.onerror = (e) => {
      failed = true;
      $("micMessage").textContent =
        e.error === "not-allowed"
          ? "Microphone permission was denied. Use Type instead or allow the microphone."
          : "No clear speech received. Try again or type your command.";
    };
    rec.onend = () => {
      recognition = null;
      if (!active()) return;
      interim.clear();
      render();
      $("mic").innerHTML = icon("mic") + "Start listening";
      if (!failed)
        $("micMessage").textContent = heard
          ? "Tap the mic to correct an entry or say yes."
          : "I didn’t hear anything. Try again or type below.";
    };
    try {
      rec.start();
    } catch {
      rec.onend();
      $("micMessage").textContent = "Microphone unavailable. Use Type instead.";
    }
  };
  for (const m of ["marks", "attendance"])
    $(m).onclick = () => {
      if (mode === m) return;
      mode = m;
      $("examFields").hidden = m !== "marks";
      for (const k of ["marks", "attendance"])
        $(k).classList.toggle("active", k === m);
      return load();
    };
  input("date").onchange = load;
  input("exam").onchange = load;
  input("maximum").oninput = (e) => {
    limit = Number(e.target.value);
    setStatus();
  };
  $("read").onclick = speak;
  $("confirm").onclick = confirm;
  await load();
}
