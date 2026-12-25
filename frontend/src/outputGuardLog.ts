import type { Root, Element as HtmlElement } from "hast";
import type { LinkDecision } from "./linkPolicy";

export const logKey = "mai-agent.output-guard";
const limit = 100;
export const strippedTags = ["script", "style", "iframe", "object", "embed", "svg", "math", "form", "template"];

type LinkReason = Exclude<LinkDecision["reason"], "trusted">;
const rules = {
  credentials: { type: "link", action: "block" },
  invalid: { type: "link", action: "block" },
  scheme: { type: "link", action: "block" },
  http: { type: "link", action: "warn" },
  port: { type: "link", action: "warn" },
  external: { type: "link", action: "warn" },
  image: { type: "image", action: "hide" },
  tag: { type: "markup", action: "remove" },
  handler: { type: "markup", action: "remove" },
  style: { type: "markup", action: "remove" }
} as const satisfies Record<LinkReason | "image" | "tag" | "handler" | "style",
  { type: string; action: string }>;

type Reason = keyof typeof rules;
type Counts = Map<Reason, number>;

function increment(counts: Counts, reason: Reason) {
  counts.set(reason, (counts.get(reason) ?? 0) + 1);
}

// Only count categories before sanitization. Never retain nodes or attribute values.
export function inspectMarkup(tree: Root): Counts {
  const counts: Counts = new Map();
  function inspect(parent: Root | HtmlElement) {
    for (const child of parent.children) {
      if (child.type !== "element") continue;
      if (strippedTags.includes(child.tagName)) {
        increment(counts, "tag");
        continue;
      }
      for (const name of Object.keys(child.properties)) {
        if (/^on/i.test(name)) increment(counts, "handler");
        if (name === "style") increment(counts, "style");
      }
      inspect(child);
    }
  }
  inspect(tree);
  return counts;
}

function isReason(value: unknown): value is Reason {
  return typeof value === "string" && Object.hasOwn(rules, value);
}

function entry(time: number, reason: Reason, count: number) {
  return { time, ...rules[reason], reason, count };
}

// Rebuild old rows from known fields only, even after a manual storage edit.
function readRows(raw: string | null) {
  if (!raw) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    return rows.slice(-limit).flatMap(row =>
      isReason(row?.reason) && Number.isSafeInteger(row.time) && row.time >= 0 &&
      Number.isSafeInteger(row.count) && row.count > 0
        ? [entry(row.time, row.reason, row.count)] : []);
  } catch {
    return [];
  }
}

// Use the decisions actually displayed by React. Ignore trusted links.
export function recordAnswer(markup: Counts, renderedReasons: Iterable<string | null>) {
  const counts = new Map(markup);
  for (const reason of renderedReasons) {
    if (isReason(reason)) increment(counts, reason);
  }
  if (!counts.size) return;
  try {
    const rows = readRows(sessionStorage.getItem(logKey));
    const time = Date.now();
    for (const [reason, count] of counts) {
      if (isReason(reason)) rows.push(entry(time, reason, count));
    }
    sessionStorage.setItem(logKey, JSON.stringify(rows.slice(-limit)));
  } catch {
    // Storage can be disabled or full. Rendering must remain independent.
  }
}
