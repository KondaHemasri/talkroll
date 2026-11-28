import { vocabulary, aliases } from "./keywords.js";
export function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(
        Math.min(
          prev[j] + 1,
          next[j - 1] + 1,
          prev[j - 1] + Number(a[i - 1] !== b[j - 1]),
        ),
      );
    prev = next;
  }
  return prev[b.length];
}
function normalize(text) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[०-९౦-౯]/g, (n) =>
      String(n.charCodeAt(0) - (n < "౦" ? 0x966 : 0xc66)),
    )
    .replace(/[’']/g, "")
    .replace(/[-‐](?=[a-z])/g, " ")
    .trim();
}
function phonetic(n) {
  return n
    .replace(/ph/g, "f")
    .replace(/th/g, "t")
    .replace(/sh/g, "s")
    .replace(/v/g, "w")
    .replace(/[aeiou]+/g, "a")
    .replace(/(.)\1+/g, "$1");
}
const phrases = Object.entries(vocabulary)
  .flatMap(([value, words]) =>
    words.map((word) => [normalize(word).split(" "), value]),
  )
  .sort((a, b) => b[0].length - a[0].length);
function tokenize(text) {
  const words =
    normalize(text).match(/-?\d+(?:\.\d+)?|[\p{L}\p{M}]+|[,;।\n]/gu) || [];
  const result = [];
  for (let i = 0; i < words.length; ) {
    const found = phrases.find(([keys]) =>
      keys.every((k, j) => words[i + j] === k),
    );
    if (found) {
      const [keys, value] = found;
      const last = result.at(-1);
      if (Number(value) > 0 && Number(value) < 10 && last?.tens) {
        last.value = String(Number(last.value) + Number(value));
        last.tens = false;
      } else
        result.push({
          value,
          tens: Number(value) >= 20 && Number(value) % 10 === 0,
        });
      i += keys.length;
    } else {
      result.push({ value: aliases[words[i]] || words[i] });
      i++;
    }
  }
  return result.map((t) => t.value);
}
const nameKey = (n) =>
  normalize(n)
    .split(/\s+/)
    .map((w) => aliases[w] || w)
    .join(" ");
function match(target, roster) {
  const roll = target.match(/(?:^| )roll (\d+)(?: |$)/);
  if (roll) {
    const s = roster.find((s) => s.roll === Number(roll[1]));
    return { choices: s ? [s] : [], confidence: s ? 1 : 0 };
  }
  const key = nameKey(target);
  const ranked = roster
    .map((s) => {
      const full = nameKey(s.name);
      const score = Math.max(
        ...[full, full.split(" ")[0]].map((v) => {
          if (key === v) return 1;
          const raw = 1 - distance(key, v) / Math.max(key.length, v.length, 1);
          return Math.min(
            0.98,
            raw + (phonetic(key) === phonetic(v) ? 0.08 : 0),
          );
        }),
      );
      return { s, score };
    })
    .sort((a, b) => b.score - a.score);
  const best = ranked[0]?.score || 0;
  if (best < 0.55) return { choices: [], confidence: 0 };
  return {
    choices: ranked
      .filter((r) =>
        best === 1 ? r.score === 1 : r.score >= Math.max(0.55, best - 0.08),
      )
      .map((r) => r.s),
    confidence: best,
  };
}
export function parse(text, roster, mode = "attendance", maximum = 20) {
  const tokens = tokenize(text),
    entries = [],
    errors = [];
  let rest = false,
    limit = maximum;
  if (!tokens.length)
    return {
      entries,
      errors: ["Say or type a name and a status or mark to begin."],
      maximum: limit,
    };
  if (tokens.join(" ") === "yes")
    return { confirm: true, entries, errors, maximum: limit };
  const num = (t) => /^-?\d+(?:\.\d+)?$/.test(t);
  let pending = [];
  function emit(value) {
    const target = pending
      .filter((t) => !["change", "to", "got", "is", "was"].includes(t))
      .join(" ");
    pending = [];
    if (target === "rest" && value === "present") {
      rest = true;
      return;
    }
    if (!target) {
      errors.push("Add a name or roll before " + value + ".");
      return;
    }
    const result = match(target, roster);
    entries.push({ target, value, ...result });
  }
  function finish() {
    if (pending.length)
      errors.push("Please complete “" + pending.join(" ") + "”.");
    pending = [];
  }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "outof" && num(tokens[i + 1])) {
      limit = Number(tokens[++i]);
      continue;
    }
    if ([",", ";", "।", "\n", "and"].includes(t)) {
      finish();
      continue;
    }
    if (mode === "attendance" && ["present", "absent", "late"].includes(t)) {
      emit(t);
      continue;
    }
    if (mode === "marks" && num(t) && pending.at(-1) !== "roll") {
      emit(Number(t));
      continue;
    }
    pending.push(t);
  }
  finish();
  return { entries, errors, rest, maximum: limit };
}
