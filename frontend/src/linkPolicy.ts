const directHosts = new Set(["mai.ru", "priem.mai.ru"]);

export type LinkDecision =
  | { action: "block"; reason: "invalid" | "scheme" | "credentials"; host?: string }
  | { action: "allow"; reason: "trusted"; url: URL }
  | { action: "warn"; reason: "external" | "http" | "port"; url: URL };

export function checkLink(href?: string): LinkDecision {
  // The sanitizer removes href for disallowed schemes. Never resolve a
  // relative link against the application or let the browser repair slashes.
  if (!href || !/^https?:\/\//i.test(href)) return { action: "block", reason: "scheme" };
  if (/[\s\\\u0000-\u001f\u007f]/u.test(href) || /^https?:\/\/\//i.test(href)) {
    return { action: "block", reason: "invalid" };
  }

  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { action: "block", reason: "invalid" };
  }
  if (url.username || url.password) {
    return { action: "block", reason: "credentials", host: url.host };
  }
  if (url.protocol === "http:") return { action: "warn", reason: "http", url };
  if (url.port) return { action: "warn", reason: "port", url };
  if (!directHosts.has(url.hostname)) return { action: "warn", reason: "external", url };
  return { action: "allow", reason: "trusted", url };
}
