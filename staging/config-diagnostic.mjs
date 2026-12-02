import { createHash } from "node:crypto";
/** Bounded structure/hash diagnostics only: never serialize config values/unknown keys. */
export function configurationDifference(expectedCanonical, actualCanonical) {
  const digest = (s) => createHash("sha256").update(s).digest("hex");
  const expected = JSON.parse(expectedCanonical),
    actual = JSON.parse(actualCanonical);
  const safeKeys = new Set([
    "version",
    "framework",
    "buildCommand",
    "outputDirectory",
    "rewrites",
    "installCommand",
    "source",
    "destination",
    "functions",
    "headers",
    "crons",
    "builds",
    "regions",
    "env",
    "build",
    "public",
    "routes",
    "trailingSlash",
    "cleanUrls",
    "redirects",
    "ignoreCommand",
    "git",
    "runtime",
    "memory",
    "maxDuration",
  ]);
  const kind = (v) =>
    v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
  const changes = [];
  let truncated = false,
    nodes = 0;
  const record = (path, e, a, hasE, hasA, reason) => {
    if (changes.length >= 20) {
      truncated = true;
      return;
    }
    changes.push({
      path,
      reason,
      expectedType: hasE ? kind(e) : "missing",
      actualType: hasA ? kind(a) : "missing",
      expectedValueSha256: hasE ? digest(JSON.stringify(e)) : null,
      actualValueSha256: hasA ? digest(JSON.stringify(a)) : null,
    });
  };
  function visit(e, a, path, depth, hasE = true, hasA = true) {
    if (++nodes > 512 || depth > 6 || changes.length >= 20) {
      truncated = true;
      return;
    }
    if (!hasE || !hasA) {
      record(path, e, a, hasE, hasA, hasE ? "removed" : "added");
      return;
    }
    const et = kind(e),
      at = kind(a);
    if (et !== at) {
      record(path, e, a, true, true, "type-changed");
      return;
    }
    if (et === "object") {
      const keys = [...new Set([...Object.keys(e), ...Object.keys(a)])].sort();
      if (keys.length > 64) truncated = true;
      for (const key of keys.slice(0, 64))
        visit(
          e[key],
          a[key],
          path +
            "." +
            (safeKeys.has(key) ? key : "unknown-" + digest(key).slice(0, 16)),
          depth + 1,
          Object.hasOwn(e, key),
          Object.hasOwn(a, key),
        );
    } else if (et === "array") {
      if (e.length !== a.length)
        record(
          path + ".length",
          e.length,
          a.length,
          true,
          true,
          "length-changed",
        );
      const length = Math.max(e.length, a.length);
      if (length > 24) truncated = true;
      for (let i = 0; i < Math.min(length, 24); i++)
        visit(
          e[i],
          a[i],
          path + "[" + i + "]",
          depth + 1,
          i < e.length,
          i < a.length,
        );
    } else if (e !== a) record(path, e, a, true, true, "value-changed");
  }
  visit(expected, actual, "$", 0);
  return {
    expectedCanonicalSha256: digest(expectedCanonical),
    actualCanonicalSha256: digest(actualCanonical),
    changes,
    truncated,
  };
}
