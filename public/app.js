import { reports } from "./reports.js";
import { take, leaveTake, languageOptions } from "./take.js";
import {
  $,
  api,
  btn,
  cancel,
  endpoint,
  esc,
  field,
  form,
  icon,
  modal,
  note,
  pretty,
  state,
  today,
} from "./shared.js";
import { students } from "./roster.js";
const tabs = {
  Home: "home",
  Take: "mic",
  Students: "people",
  Reports: "report",
};
function auth(signup = false) {
  state.me = null;
  $("tabs").hidden = true;
  $("profile").innerHTML = "";
  const heights = [
    9, 12, 21, 16, 32, 51, 24, 36, 62, 42, 25, 18, 33, 56, 70, 46, 28, 18, 12,
    25, 37, 54, 32, 20, 13, 9, 18, 24, 15, 8,
  ];
  $("main").innerHTML =
    '<div class="auth"><section class="authintro"><div><h1>Attendance<br>&amp; marks.</h1><p>Take attendance and record marks for your classes in English, తెలుగు or हिन्दी.</p></div><div aria-hidden="true" class="wave">' +
    heights.map((n) => '<i style="height:' + n + 'px"></i>').join("") +
    '</div></section><section class="authform"><div class="segment">' +
    btn("loginTab", "Log in", "user", signup ? "" : "active") +
    btn("signupTab", "Sign up", "plus", signup ? "active" : "") +
    '</div><form id="authForm" class="stack"><h2>' +
    (signup ? "Create your account" : "Welcome back") +
    "</h2>" +
    (signup ? field("name", "Your name") : "") +
    field("login", "Email or phone") +
    field("password", "Password", "", "password") +
    btn(
      "submitAuth",
      signup ? "Create account" : "Log in",
      "next",
      "primary",
      "submit",
    ) +
    btn("demo", "Try demo teacher", "people") +
    "</form></section></div>";
  $("loginTab").onclick = () => auth();
  $("signupTab").onclick = () => auth(true);
  async function enter(action, data) {
    await api("/auth/" + action, "POST", data);
    state.me = await api("/me");
    state.id = null;
    await go("Home");
  }
  $("authForm").onsubmit = (e) => {
    e.preventDefault();
    return enter(signup ? "signup" : "login", form(e.target));
  };
  $("demo").onclick = async () => {
    $("demo").disabled = true;
    try {
      await enter("demo", {});
    } finally {
      if ($("demo")) $("demo").disabled = false;
    }
  };
}
function addClass() {
  modal(
    '<h2>Add a class</h2><form class="stack" id="classForm">' +
      field("name", "Class name (e.g. CSE)") +
      field("section", "Section") +
      field("subject", "Subject") +
      '<div class="actions">' +
      btn("saveClass", "Add class", "plus", "primary", "submit") +
      cancel() +
      "</div></form>",
  );
  $("classForm").onsubmit = async (e) => {
    e.preventDefault();
    const c = await api("/classes", "POST", form(e.target));
    state.id = c.id;
    $("dialog").close();
    await go("Students");
  };
}
function home() {
  const hour = Number(
    new Date().toLocaleString("en-GB", {
      hour: "2-digit",
      timeZone: "Asia/Kolkata",
    }),
  );
  $("main").innerHTML =
    '<div class="heading"><div><p>' +
    esc(
      new Date(today() + "T12:00:00").toLocaleDateString("en-IN", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
    ) +
    "</p><h1>Good " +
    (hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening") +
    ", " +
    esc(state.me.name) +
    '.</h1></div></div><section class="hero"><div><h2>Take attendance</h2><p>Speak names or roll numbers to fill your register.</p></div>' +
    btn("takeNow", "Start register", "mic", "primary") +
    '</section><h2>Your classes</h2><div class="grid">' +
    state.classes
      .map(
        (c) =>
          '<button class="classcard" id="c' +
          c.id +
          '"><span class="cardhead"><span class="tileicon">' +
          icon("book") +
          "</span>" +
          icon("next") +
          "</span><span><strong>" +
          esc(c.name + "-" + c.section) +
          "</strong><br>" +
          esc(c.subject) +
          "</span><small>" +
          c.count +
          " students<br>Last taken · " +
          pretty(c.last) +
          "</small></button>",
      )
      .join("") +
    '<button class="addcard" id="addClass">' +
    icon("plus") +
    "Add class</button></div>";
  $("addClass").onclick = addClass;
  $("takeNow").onclick = () => (state.classes.length ? go("Take") : addClass());
  state.classes.forEach(
    (c) =>
      ($("c" + c.id).onclick = () => {
        state.id = c.id;
        return go("Take");
      }),
  );
}
async function go(tab) {
  leaveTake();
  state.tab = tab;
  state.classes = await api("/classes");
  state.id =
    state.classes.find((c) => c.id === state.id)?.id || state.classes[0]?.id;
  state.roster = state.id ? await api(endpoint("/students")) : [];
  $("profile").innerHTML = btn("settings", "Profile", "user");
  $("settings").onclick = settings;
  $("tabs").hidden = false;
  $("tabs").innerHTML = Object.entries(tabs)
    .map(([s, k]) => btn("tab" + s, s, k, s === tab ? "selected" : ""))
    .join("");
  Object.keys(tabs).forEach((t) => ($("tab" + t).onclick = () => go(t)));
  if (tab === "Home") home();
  else if (!state.id) {
    $("main").innerHTML =
      "<h1>" +
      tab +
      '</h1><section class="hero"><h2>Add your first class</h2>' +
      btn("addClass", "Add class", "plus", "primary") +
      "</section>";
    $("addClass").onclick = addClass;
  } else if (tab === "Students") students(() => go("Students"));
  else if (tab === "Take") await take(() => go("Take"));
  else if (tab === "Reports") await reports();
  if ($("classChoice"))
    $("classChoice").onchange = (e) => {
      state.id = Number(e.target.value);
      return go(tab);
    };
}
function settings() {
  const me = state.me;
  modal(
    "<h2>Settings</h2><p>" +
      esc(me.name) +
      '</p><form id="prefs" class="stack"><label>Voice language<select name="language">' +
      languageOptions(me.language) +
      '</select></label><label>Read-back speed<select name="speed">' +
      [0.75, 1, 1.25, 1.5]
        .map(
          (speed) =>
            "<option " +
            (speed === me.speed ? "selected" : "") +
            ' value="' +
            speed +
            '">' +
            speed +
            "×</option>",
        )
        .join("") +
      '</select></label><label class="switch"><input type="checkbox" name="default_present" ' +
      (me.default_present ? "checked" : "") +
      ">Unmentioned students are present</label><p>AI assist: " +
      (me.aiKey ? "key set · off" : "key not set") +
      '</p><div class="actions">' +
      btn("savePrefs", "Save settings", "check", "primary", "submit") +
      cancel() +
      "</div></form>" +
      btn("logout", "Log out", "next"),
  );
  $("prefs").onsubmit = async (e) => {
    e.preventDefault();
    const d = form(e.target);
    await api("/settings", "PUT", {
      ...d,
      speed: Number(d.speed),
      default_present: d.default_present ? 1 : 0,
    });
    state.me = await api("/me");
    $("dialog").close();
    note("Settings saved.");
  };
  $("logout").onclick = async () => {
    await api("/logout", "POST");
    $("dialog").close();
    auth();
  };
}
try {
  state.me = await api("/me");
  await go("Home");
} catch (e) {
  auth();
  if (e.status !== 401) note(e.message);
}
setTimeout(() => $("splash").remove(), 1000);
