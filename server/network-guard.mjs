import net from "node:net";
import tls from "node:tls";
import http from "node:http";
import https from "node:https";
import dns from "node:dns";

let installed = false;
export function installNoOutboundGuard() {
  if (installed) return;
  const deny = () => {
    const error = new Error("Outbound connections are disabled in local V2.");
    error.code = "LOCAL_ONLY_OUTBOUND_DENIED";
    throw error;
  };
  globalThis.fetch = async () => deny();
  // Local V2 may reach only the owner's PostgreSQL listener; all other sockets stay blocked.
  const localPostgres = (args) => {
    const first = args[0];
    if (typeof first === "number")
      return first === 5432 && args[1] === "127.0.0.1";
    return (
      !!first &&
      typeof first === "object" &&
      Number(first.port) === 5432 &&
      first.host === "127.0.0.1"
    );
  };
  const originalConnect = net.connect,
    originalCreateConnection = net.createConnection,
    originalSocketConnect = net.Socket.prototype.connect;
  net.connect = (...args) =>
    localPostgres(args) ? originalConnect(...args) : deny();
  net.createConnection = (...args) =>
    localPostgres(args) ? originalCreateConnection(...args) : deny();
  net.Socket.prototype.connect = function (...args) {
    return localPostgres(args)
      ? originalSocketConnect.apply(this, args)
      : deny();
  };
  tls.connect = deny;
  http.request = deny;
  http.get = deny;
  https.request = deny;
  https.get = deny;
  for (const key of ["resolve", "resolve4", "resolve6", "reverse"])
    dns[key] = deny;
  // Node's listen path calls lookup even for a literal IP. Resolve only this exact
  // numeric loopback locally without invoking a resolver or opening a socket.
  dns.lookup = (host, options, callback) => {
    if (host !== "127.0.0.1") return deny();
    const cb = typeof options === "function" ? options : callback;
    process.nextTick(() =>
      options?.all
        ? cb(null, [{ address: "127.0.0.1", family: 4 }])
        : cb(null, "127.0.0.1", 4),
    );
  };
  for (const key of ["resolve", "resolve4", "resolve6", "lookup", "reverse"])
    dns.promises[key] = async () => deny();
  installed = true;
}

// Use the requested local name only after matching the actual loopback listener.
export function localRequestOrigin(host, listener) {
  if (listener?.address !== "127.0.0.1" || typeof host !== "string")
    return null;

  const numeric = new URL(`http://127.0.0.1:${listener.port}`);
  const localhost = new URL(`http://localhost:${listener.port}`);
  const selected = [numeric, localhost].find(
    (url) => url.host === host.toLowerCase(),
  );
  return selected?.origin ?? null;
}
