import { expect, test } from "@playwright/test";
import { inspectMarkup, logKey, recordAnswer } from "../src/outputGuardLog";
import type { Root } from "hast";

let raw: string | null;
let writes: number;
const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");

test.beforeEach(() => {
  raw = null;
  writes = 0;
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => key === logKey ? raw : null,
      setItem(key: string, value: string) {
        if (key !== logKey) return;
        writes++;
        raw = value;
      }
    }
  });
});

test.afterEach(() => {
  if (original) Object.defineProperty(globalThis, "sessionStorage", original);
  else Reflect.deleteProperty(globalThis, "sessionStorage");
});

function rows() {
  return JSON.parse(raw ?? "[]");
}

test("trusted links, unknown reasons and plain text produce no records", () => {
  recordAnswer(new Map(), ["trusted", "constructor", "__proto__", null, "PRIVATE_VALUE"]);
  expect(writes).toBe(0);
});

test("groups repeated reasons per answer and keeps warnings separate from blocks", () => {
  recordAnswer(new Map(), ["image", "credentials", "external", "image", "trusted"]);
  expect(writes).toBe(1);
  expect(rows()).toEqual([
    { time: expect.any(Number), type: "image", action: "hide", reason: "image", count: 2 },
    { time: expect.any(Number), type: "link", action: "block", reason: "credentials", count: 1 },
    { time: expect.any(Number), type: "link", action: "warn", reason: "external", count: 1 }
  ]);
  recordAnswer(new Map(), ["image"]);
  expect(rows()).toHaveLength(4);
});

test("only fixed categories survive markup inspection, literal code is ignored", () => {
  const tree: Root = { type: "root", children: [
    { type: "element", tagName: "script", properties: {}, children: [] },
    { type: "element", tagName: "b", properties: { onClick: "PRIVATE_VALUE", style: "PRIVATE_VALUE" }, children: [] },
    { type: "element", tagName: "code", properties: {}, children: [
      { type: "text", value: "<script>PRIVATE_VALUE</script>" }
    ] }
  ] };
  recordAnswer(inspectMarkup(tree), []);
  expect(rows()).toEqual(["tag", "handler", "style"].map(reason =>
    ({ time: expect.any(Number), type: "markup", action: "remove", reason, count: 1 })));
});

test("malformed history is replaced and extra fields cannot survive the next write", () => {
  raw = "invalid";
  recordAnswer(new Map(), ["http"]);
  expect(rows()).toHaveLength(1);
  raw = JSON.stringify([null, { reason: "constructor" }, {
    time: 1, reason: "port", type: "PRIVATE_VALUE", count: 2, url: "PRIVATE_VALUE"
  }]);
  recordAnswer(new Map(), ["invalid", "scheme"]);
  expect(rows()).toEqual([
    { time: 1, type: "link", action: "warn", reason: "port", count: 2 },
    { time: expect.any(Number), type: "link", action: "block", reason: "invalid", count: 1 },
    { time: expect.any(Number), type: "link", action: "block", reason: "scheme", count: 1 }
  ]);
});

test("only the latest 100 records remain", () => {
  recordAnswer(new Map(), ["http"]);
  for (let i = 0; i < 100; i++) recordAnswer(new Map(), ["image"]);
  expect(rows()).toHaveLength(100);
  expect(raw).not.toContain("http");
});

test("denied storage access does not throw", () => {
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw Error("denied"); } });
  expect(() => recordAnswer(new Map(), ["credentials"])).not.toThrow();
});

test("exhausted storage does not throw", () => {
  sessionStorage.setItem = () => { throw Error("quota"); };
  expect(() => recordAnswer(new Map(), ["external"])).not.toThrow();
});
