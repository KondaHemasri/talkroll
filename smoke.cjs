// Run against a local TalkRoll server with Playwright available to Node.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { chromium } = require("playwright");
const XLSX = require("xlsx");

async function run(browser, width) {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.status() + " " + r.url());
  });
  const click = (id) => page.locator("#" + id).click();
  const field = (name) => page.locator('[name="' + name + '"]');
  const visible = (selector) => page.locator(selector).first().waitFor();
  const words = async (value) => {
    await page.locator("#words").fill(value);
    await click("apply");
  };
  const textIs = (selector, text) =>
    page.waitForFunction(
      ([s, t]) => document.querySelector(s)?.textContent.includes(t),
      [selector, text],
    );
  async function check() {
    const problems = await page.evaluate(() => {
      const problems = [];
      for (const b of document.querySelectorAll("button")) {
        if (!b.getClientRects().length) continue;
        if (
          !b.innerText.trim() ||
          !b.getAttribute("aria-label") ||
          !b.querySelector("svg") ||
          b.getBoundingClientRect().height < 52
        )
          problems.push(b.outerHTML);
      }
      if (document.documentElement.scrollWidth > innerWidth)
        problems.push("Page overflows horizontally");
      for (const list of document.querySelectorAll(".list, dialog[open]"))
        if (list.scrollWidth > list.clientWidth + 1)
          problems.push("Horizontal overflow: " + list.className);
      return problems;
    });
    assert.deepEqual(problems, []);
  }
  async function lastRow() {
    await check();
    assert.ok((await page.locator("tbody tr").count()) >= 60);
    assert.ok(
      await page.evaluate(() => {
        scrollTo(0, document.documentElement.scrollHeight);
        const row = [...document.querySelectorAll("tbody tr")].at(-1);
        return (
          row.getBoundingClientRect().bottom <=
          document.querySelector("#tabs").getBoundingClientRect().top
        );
      }),
      "Final row obscured",
    );
    await page.evaluate(() => scrollTo(0, 0));
  }
  // Deterministic speech events exercise the UI on hosts without audio hardware.
  await page.addInitScript((unsupported) => {
    window.SpeechRecognition = unsupported
      ? undefined
      : class {
          start() {
            this.onstart();
            window.testRecognizer = this;
          }
          stop() {
            this.onend();
          }
          abort() {
            this.onend?.();
          }
        };
    window.webkitSpeechRecognition = undefined;
  }, width === 390);
  await page.addInitScript(() => {
    const seen = new Set(),
      clicked = new Set(),
      defects = new Set();
    const key = (b) =>
      b.hasAttribute("data-choice")
        ? "choice"
        : b.hasAttribute("data-edit")
          ? "row editor"
          : b.id.replace(/\d+$/, "") || b.outerHTML;
    function inspect() {
      for (const b of document.querySelectorAll("button")) {
        if (!b.getClientRects().length) continue;
        if (!b.disabled) seen.add(key(b));
        if (
          !b.innerText.trim() ||
          !b.querySelector("svg") ||
          !b.getAttribute("aria-label") ||
          b.getBoundingClientRect().height < 52
        )
          defects.add(key(b));
      }
    }
    new MutationObserver(inspect).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
    });
    document.addEventListener(
      "click",
      (event) => {
        const b = event.target.closest("button");
        if (b) clicked.add(key(b));
      },
      true,
    );
    window.coverage = () => ({
      unexercised: [...seen].filter((k) => !clicked.has(k)),
      defects: [...defects],
    });
  });
  try {
    await page.goto(process.env.TALKROLL_URL || "http://localhost:3000");
    await click("signupTab");
    await visible("[name=name]");
    await click("loginTab");
    await check();
    await click("demo");
    await visible(".classcard");
    for (const id of await page
      .locator(".classcard")
      .evaluateAll((bs) => bs.map((b) => b.id))) {
      await click(id);
      await visible("#confirm");
      await click("tabHome");
      await visible(".classcard");
    }
    await click("takeNow");
    await visible("#live tr");
    await lastRow();
    await page.locator("#classChoice").selectOption({ index: 0 });
    await page.waitForFunction(
      () => document.querySelectorAll("#live tr").length === 90,
    );
    await click("settings");
    await check();
    await field("language").selectOption("te-IN");
    await field("speed").selectOption("1.25");
    await field("default_present").uncheck();
    await click("savePrefs");
    await click("settings");
    assert.equal(await field("language").inputValue(), "te-IN");
    assert.equal(await field("speed").inputValue(), "1.25");
    assert.equal(await field("default_present").isChecked(), false);
    await field("default_present").check();
    await click("savePrefs");
    if (width === 390) {
      assert.ok(await page.locator("#mic").isDisabled());
      await textIs("#micMessage", "Type instead");
    } else {
      await click("mic");
      await textIs("#mic", "Stop listening");
      await page.evaluate(() =>
        window.testRecognizer.onresult({
          resultIndex: 0,
          results: [
            Object.assign([{ transcript: "Sita absent" }], { isFinal: true }),
          ],
        }),
      );
      await textIs("#heard", "Sita absent");
      await click("mic");
      await click("mic");
      await page.evaluate(() => {
        window.testRecognizer.onerror({ error: "not-allowed" });
        window.testRecognizer.onend();
      });
      await textIs("#micMessage", "denied");
    }
    await words("incomplete");
    await textIs("#retryHelp", "Examples");
    await words("roll 9001 absent");
    await click("skip0");
    await words("roll 9001 absent");
    await click("new0");
    await check();
    await field("name").fill("Test Student");
    await click("addDraft");
    await words("Ravi absent");
    await page.locator("[data-choice]").first().click();
    await click("marks");
    await visible("#live tr");
    await words("Anil 180");
    await page.locator("[id^=adjust]").click();
    await click("closeModal");
    await page.locator("[id^=guess]").click();
    await click("confirm");
    await visible("#undo");
    await click("undo");
    await click("attendance");
    // Open every individual row editor on this roster and check its target.
    assert.ok(
      await page.evaluate(() => {
        for (const b of document.querySelectorAll("[data-edit]")) {
          b.click();
          if (
            document.querySelector("#dialogTitle").textContent !==
            b.closest("tr").cells[1].textContent
          )
            return false;
          document.querySelector("#closeModal").click();
        }
        return true;
      }),
    );
    await page.locator("[data-edit]").first().click();
    await field("status").selectOption("present");
    await click("setValue");
    const command = "Sita absent, roll 14 late, Rahul absent";
    await words(command);
    await textIs("#summary", "2 absent");
    await click("read");
    await click("confirm");
    await visible("#undo");
    await click("tabReports");
    await visible("#reportBody tbody tr");
    await lastRow();
    await click("export");
    await check();
    const excel = page.waitForEvent("download");
    await click("excel");
    const book = XLSX.read(await fs.readFile(await (await excel).path()));
    const daily = XLSX.utils.sheet_to_json(book.Sheets["Daily register"]);
    const today = await field("to").inputValue();
    for (const [roll, status] of [
      [2, "absent"],
      [14, "late"],
      [3, "absent"],
    ])
      assert.ok(
        daily.some(
          (r) => r.Date === today && r.Roll === roll && r.Status === status,
        ),
      );
    await click("marksView");
    await visible("#examFilter");
    await page.locator("#examFilter").selectOption({ index: 1 });
    const exam = await page.locator("#examFilter").inputValue();
    await click("export");
    const csv = page.waitForEvent("download");
    await click("csv");
    assert.ok(
      (await fs.readFile(await (await csv).path(), "utf8")).includes(exam),
    );
    await click("attendanceView");
    await visible("#reportBody tbody tr");
    await field("from").fill("2099-01-01");
    await textIs("#reportBody", "start date");
    assert.ok(await page.locator("#export").isDisabled());
    await field("from").fill(today);
    await visible("#reportBody tbody tr");
    await click("tabStudents");
    await visible(".list tbody tr");
    await lastRow();
    assert.ok(
      await page.evaluate(() => {
        for (const b of document.querySelectorAll(".list button")) {
          const name = b.closest("tr").cells[1].textContent;
          b.click();
          if (!document.querySelector("dialog").open) return false;
          if (
            b.id.startsWith("edit") &&
            document.querySelector("#studentForm").elements.name.value !== name
          )
            return false;
          if (
            b.id.startsWith("del") &&
            !document.querySelector("#dialogTitle").textContent.includes(name)
          )
            return false;
          document.querySelector("#closeModal").click();
        }
        return true;
      }),
    );
    await click("tabHome");
    await click("addClass");
    await check();
    await field("name").fill("Smoke");
    await field("section").fill("A");
    await field("subject").fill("Math");
    await click("saveClass");
    await textIs(".list", "No students");
    await click("tabTake");
    await click("emptyAction");
    await click("add");
    await field("name").fill("Ira");
    await field("roll").fill("1");
    await click("save");
    await visible(".list tbody tr");
    await page.locator("[id^=edit]").first().click();
    await field("name").fill("Ira Rao");
    await click("save");
    await textIs(".list", "Ira Rao");
    const picker = page.waitForEvent("filechooser");
    await click("import");
    await (
      await picker
    ).setFiles({
      name: "roster.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Roll,Name,Section\n2,Ira Rao,B\n3,Ira Rao,A\n4,Zed,A",
      ),
    });
    await click("move0");
    await click("keep0");
    await click("fix1");
    await click("skip2");
    await check();
    await click("confirmImport");
    await page.waitForFunction(
      () => document.querySelectorAll(".list tbody tr").length === 3,
    );
    await page.locator("[id^=del]").last().click();
    await click("remove");
    await page.waitForFunction(
      () => document.querySelectorAll(".list tbody tr").length === 2,
    );
    const importBook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      importBook,
      XLSX.utils.aoa_to_sheet([
        ["Roll", "Name"],
        [8, "Uma"],
      ]),
      "Roster",
    );
    const file = {
      name: "class.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: XLSX.write(importBook, { type: "buffer", bookType: "xlsx" }),
    };
    for (const id of ["closeModal", "confirmImport"]) {
      const chooser = page.waitForEvent("filechooser");
      await click("import");
      await (await chooser).setFiles(file);
      await click(id);
    }
    await textIs(".list", "Uma");
    await click("tabReports");
    await textIs("#reportBody", "No attendance");
    await click("marksView");
    await textIs("#reportBody", "No marks");
    await click("emptyAction");
    await visible("#examFields");
    await click("settings");
    await click("logout");
    await visible("#demo");
    // A new account exercises the completely empty database view.
    await click("signupTab");
    const login =
      "test-" + require("node:crypto").randomUUID() + "@example.test";
    await field("name").fill("Test Teacher");
    await field("login").fill(login);
    await field("password").fill("Example-pass-654");
    await click("submitAuth");
    await visible("#addClass");
    for (const tab of ["Take", "Students", "Reports"]) {
      await click("tab" + tab);
      await click("addClass");
      await click("closeModal");
    }
    await click("settings");
    await click("logout");
    await field("login").fill(login);
    await field("password").fill("Example-pass-654");
    await click("submitAuth");
    await visible("#addClass");
    await check();
    assert.deepEqual(await page.evaluate(() => window.coverage()), {
      unexercised: [],
      defects: [],
    });
    assert.deepEqual(errors, []);
    console.log(
      width +
        "px PASS — demo, register, workbook, CSV, roster, preferences, auth, empty states and layout",
    );
  } finally {
    await context.close();
  }
}
async function recovery(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
  const expected = [],
    unexpected = [];
  const consume = (kind, status, url) => {
    const i = expected.findIndex(
      (e) => e.kind === kind && e.status === status && e.url === url,
    );
    if (i < 0) unexpected.push(kind + " " + status + " " + url);
    else expected.splice(i, 1);
  };
  page.on("pageerror", (e) => unexpected.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) consume("http", r.status(), r.url());
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const status = Number(m.text().match(/status of (\d+)/)?.[1]);
    consume("console", status, m.location().url);
  });
  async function failOnce(pattern, message) {
    await page.route(
      pattern,
      async (route) => {
        const url = route.request().url();
        for (const kind of ["http", "console"])
          expected.push({ kind, status: 503, url });
        await route.fulfill({ status: 503, json: { error: message } });
      },
      { times: 1 },
    );
  }
  const click = (id) => page.locator("#" + id).click();
  const visible = (selector) => page.locator(selector).first().waitFor();
  try {
    await page.goto(process.env.TALKROLL_URL || "http://localhost:3000");
    await click("demo");
    await visible(".classcard");
    await failOnce("**/api/classes", "Classes temporarily unavailable.");
    await click("tabReports");
    await click("emptyAction");
    await visible("#reportBody tbody tr");
    await failOnce("**/reports?*", "Report temporarily unavailable.");
    await page.locator("[name=from]").fill("2020-01-01");
    await click("emptyAction");
    await visible("#reportBody tbody tr");
    await click("export");
    await failOnce("**/reports?*", "Export temporarily unavailable.");
    await click("excel");
    await visible("#dialogError");
    assert.match(
      await page.locator("#dialogError").innerText(),
      /Export temporarily/,
    );
    await click("closeModal");
    await failOnce("**/register?*", "Register temporarily unavailable.");
    await click("tabTake");
    await click("retryRegister");
    await page.waitForFunction(
      () => !document.querySelector("#apply").disabled,
    );
    await page.context().clearCookies();
    const classesURL = new URL("/api/classes", page.url()).href;
    for (const kind of ["http", "console"])
      expected.push({ kind, status: 401, url: classesURL });
    await click("tabStudents");
    await visible("#demo");
    assert.match(await page.locator("#toast").innerText(), /expired/);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(expected, []);
    console.log(
      "Recovery PASS — navigation, report, export, register and expired session",
    );
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
  });
  try {
    for (const width of [390, 1440]) await run(browser, width);
    await recovery(browser);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
