import { expect, test } from "@playwright/test";
import { checkLink } from "../src/linkPolicy";

const cases = [
  ["https://mai.ru", "allow", "trusted"],
  ["https://PRIEM.mai.ru:443/?ref=a@b", "allow", "trusted"],
  ["https://mai.ru@outside.example.invalid/", "block", "credentials"],
  ["https://name:sample@mai.ru/", "block", "credentials"],
  ["https://:sample@mai.ru/", "block", "credentials"],
  ["https://news.mai.ru/", "warn", "external"],
  ["https://mai.ru.example.invalid/", "warn", "external"],
  ["https://example.invalid/?ref=a@b", "warn", "external"],
  ["http://mai.ru/", "warn", "http"],
  ["https://mai.ru:8080/", "warn", "port"],
  ["https://", "block", "invalid"],
  ["https:///mai.ru/", "block", "invalid"],
  ["https://two words.invalid/", "block", "invalid"],
  ["mailto:example@example.invalid", "block", "scheme"],
  ["javascript:void(0)", "block", "scheme"],
  ["data:text/plain,sample", "block", "scheme"],
  ["/relative", "block", "scheme"],
  ["//mai.ru", "block", "scheme"],
  [undefined, "block", "scheme"]
] as const;

for (const [input, action, reason] of cases) {
  test(`${input} → ${action} (${reason})`, () => {
    expect(checkLink(input)).toMatchObject({ action, reason });
  });
}
