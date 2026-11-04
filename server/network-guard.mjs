import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';

let installed = false;
export function installNoOutboundGuard() {
  if (installed) return;
  const deny = () => { const error = new Error('Outbound connections are disabled in local V2.'); error.code = 'LOCAL_ONLY_OUTBOUND_DENIED'; throw error; };
  globalThis.fetch = async () => deny();
  net.connect = deny; net.createConnection = deny; net.Socket.prototype.connect = deny;
  tls.connect = deny;
  http.request = deny; http.get = deny; https.request = deny; https.get = deny;
  for (const key of ['resolve','resolve4','resolve6','reverse']) dns[key] = deny;
  // Node's listen path calls lookup even for a literal IP. Resolve only this exact
  // numeric loopback locally without invoking a resolver or opening a socket.
  dns.lookup=(host,options,callback)=>{
    if(host!=='127.0.0.1')return deny();
    const cb=typeof options==='function'?options:callback;
    process.nextTick(()=>options?.all?cb(null,[{address:'127.0.0.1',family:4}]):cb(null,'127.0.0.1',4));
  };
  for (const key of ['resolve','resolve4','resolve6','lookup','reverse']) dns.promises[key] = async () => deny();
  installed = true;
}
