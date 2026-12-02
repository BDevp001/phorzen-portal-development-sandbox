/** JSON object order/formatting is immaterial; duplicate keys are forbidden. */
export function canonicalJson(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw Error("ARTIFACT_INVALID_JSON");
  }
  let i = 0;
  const ws = () => {
    while (/\s/.test(raw[i] ?? "") && i < raw.length) i++;
  };
  const string = () => {
    const start = i++;
    while (i < raw.length) {
      if (raw[i] === "\\") {
        i += 2;
        continue;
      }
      if (raw[i++] === '"') break;
    }
    return JSON.parse(raw.slice(start, i));
  };
  function scan() {
    ws();
    if (raw[i] === "{") {
      i++;
      ws();
      const keys = new Set();
      if (raw[i] === "}") {
        i++;
        return;
      }
      while (i < raw.length) {
        ws();
        const key = string();
        if (keys.has(key)) throw Error("ARTIFACT_JSON_DUPLICATE_KEY");
        keys.add(key);
        ws();
        i++;
        scan();
        ws();
        if (raw[i++] === "}") return;
      }
    } else if (raw[i] === "[") {
      i++;
      ws();
      if (raw[i] === "]") {
        i++;
        return;
      }
      while (i < raw.length) {
        scan();
        ws();
        if (raw[i++] === "]") return;
      }
    } else if (raw[i] === '"') string();
    else while (i < raw.length && !/[\s,}\]]/.test(raw[i])) i++;
  }
  scan();
  const encode = (value) =>
    Array.isArray(value)
      ? "[" + value.map(encode).join(",") + "]"
      : value !== null && typeof value === "object"
        ? "{" +
          Object.keys(value)
            .sort()
            .map((key) => JSON.stringify(key) + ":" + encode(value[key]))
            .join(",") +
          "}"
        : JSON.stringify(value);
  return encode(parsed);
}
