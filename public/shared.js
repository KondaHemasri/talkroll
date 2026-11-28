export const $ = (id) => document.getElementById(id);
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const paths = {
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v4 M8 22h8",
  home: "m3 10 9-7 9 7v10h-6v-6H9v6H3z",
  people:
    "M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21v-2a7 7 0 0 1 14 0v2 M16 5a3 3 0 0 1 0 6 M18 15q4 0 4 5",
  report: "M4 3v17h17 M8 16v-4 M13 16V7 M18 16v-6",
  book: "M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3z M12 6v15",
  plus: "M12 5v14 M5 12h14",
  next: "M4 12h15 M13 5l7 7-7 7",
  check: "m4 12 5 5L20 6",
  edit: "m4 16 12-12 4 4L8 20H4z",
  trash: "M3 6h18 M8 6V3h8v3 M6 6l1 15h10l1-15",
  upload: "M12 16V3 M7 8l5-5 5 5 M4 15v6h16v-6",
  download: "M12 3v13 M7 11l5 5 5-5 M4 16v5h16v-5",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
  back: "m10 5-7 7 7 7 M3 12h13q6 0 4 8",
  close: "m6 6 12 12 M18 6 6 18",
  sound: "m3 9 4 0 5-5v16l-5-5H3z M16 8q4 4 0 8 M19 4q8 8 0 16",
};
export const icon = (k) =>
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' +
  paths[k] +
  '"/></svg>';
export const btn = (id, label, k = "check", cls = "", type = "button") =>
  '<button type="' +
  type +
  '" id="' +
  id +
  '" class="' +
  cls +
  '" aria-label="' +
  esc(label) +
  '">' +
  icon(k) +
  esc(label) +
  "</button>";
export const state = {
  me: null,
  classes: [],
  id: null,
  roster: [],
  tab: "Home",
};
export const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const pretty = (d) =>
  d
    ? new Date(d + "T12:00:00").toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Not taken yet";
let pending = 0;
export async function request(url, method = "GET", body, download = false) {
  pending++;
  $("network").hidden = false;
  try {
    const response = await fetch("/api" + url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      const expired = response.status === 401 && !!state.me;
      if (expired) {
        window.dispatchEvent(new Event("sessionexpired"));
      }
      const detail = await response.json().catch(() => ({}));
      throw Object.assign(
        new Error(
          expired
            ? "Your session expired. Log in again."
            : detail.error || "Request failed. Please retry.",
        ),
        { status: response.status },
      );
    }
    return await (download ? response.blob() : response.json());
  } catch (error) {
    if (error.name === "TimeoutError" || error instanceof TypeError)
      throw Error(
        "Could not reach TalkRoll. Check your connection and try again.",
      );
    throw error;
  } finally {
    if (--pending === 0) $("network").hidden = true;
  }
}
export const api = request;
export function emptyState(message, label, action) {
  return (
    '<section class="panel stack"><p>' +
    esc(message) +
    "</p>" +
    btn("emptyAction", label, action) +
    "</section>"
  );
}
export const endpoint = (tail) => "/classes/" + state.id + tail;
export const form = (f) => Object.fromEntries(new FormData(f));
export const field = (name, label, value = "", type = "text") =>
  "<label>" +
  esc(label) +
  '<input required name="' +
  name +
  '" type="' +
  type +
  '" value="' +
  esc(value) +
  '"></label>';
export function modal(html) {
  $("dialogBody").innerHTML = '<div class="stack">' + html + "</div>";
  $("dialogBody").querySelector("h2").id = "dialogTitle";
  if (!$("dialog").open) $("dialog").showModal();
  $("closeModal")?.addEventListener("click", () => $("dialog").close());
}
export const cancel = () => btn("closeModal", "Cancel", "close");
let timer;
export function note(message, duration = 4800) {
  clearTimeout(timer);
  const el = $("toast");
  el.hidden = false;
  el.textContent = message;
  timer = setTimeout(() => (el.hidden = true), duration);
}
export function action(handler) {
  let pending = false;
  return async (event) => {
    event.preventDefault();
    if (pending) return;
    pending = true;
    $("dialogError")?.remove();
    try {
      await handler(event);
    } catch (error) {
      if ($("dialog").open) {
        const p = document.createElement("p");
        p.id = "dialogError";
        p.setAttribute("role", "alert");
        p.textContent = error.message;
        $("dialogBody").append(p);
      } else note(error.message);
    } finally {
      pending = false;
    }
  };
}
export function chooser() {
  return (
    '<label>Class<select id="classChoice">' +
    state.classes
      .map(
        (c) =>
          '<option value="' +
          c.id +
          '" ' +
          (c.id === state.id ? "selected" : "") +
          ">" +
          esc(c.name + "-" + c.section + " · " + c.subject) +
          "</option>",
      )
      .join("") +
    "</select></label>"
  );
}
