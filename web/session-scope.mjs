// Opaque presentation-invalidation marker only: no actor, practice, credential or authority.
export function createSessionScope({
  storage,
  channel,
  nonce,
  onInvalidate = () => {},
}) {
  const key = "phorzen-presentation-session-change";
  let owned = null,
    available = true;
  const valid = (x) =>
    typeof x === "string" && /^[A-Za-z0-9-]{16,100}$/.test(x);
  function read() {
    try {
      const value = storage.getItem(key);
      return valid(value) ? value : null;
    } catch {
      available = false;
      return null;
    }
  }
  function write(value) {
    try {
      storage.setItem(key, value);
      available = read() === value;
      return available;
    } catch {
      available = false;
      return false;
    }
  }
  owned = read();
  if (!owned) {
    const value = nonce();
    if (valid(value) && write(value)) owned = value;
  }
  function synchronize() {
    const current = read();
    if (current !== owned || !available) {
      owned = current;
      onInvalidate();
      return false;
    }
    return true;
  }
  function isCurrent(stamp = owned) {
    return available && stamp !== null && stamp === owned && read() === stamp;
  }
  function replace() {
    const value = nonce();
    owned = valid(value) && write(value) ? value : null;
    channel?.postMessage("session-changed");
    return owned;
  }
  function receive(event) {
    if (event?.data === "signed-out") {
      owned = null;
      onInvalidate();
    } else if (event?.data === "session-changed") synchronize();
  }
  function storageChanged(event) {
    if (event?.key === key || event?.key === null) synchronize();
  }
  return {
    capture: () => owned,
    isCurrent,
    replace,
    receive,
    storageChanged,
    synchronize,
    get available() {
      return available;
    },
  };
}
