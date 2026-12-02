import {
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  realpath,
  unlink,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, relative, resolve, sep } from "node:path";

const fail = () => {
  throw Object.assign(Error("LOCAL_UPLOAD_STORE_UNAVAILABLE"), {
    code: "LOCAL_UPLOAD_STORE_UNAVAILABLE",
  });
};
function validId(id) {
  return typeof id === "string" && /^b6000000-[0-9a-f-]{27}$/i.test(id);
}

/** Synthetic .txt uploads stay in the user's AppData folder, never in the repo. */
export function createLocalUploadStore(env = process.env) {
  const appData = env.LOCALAPPDATA;
  if (!appData || !resolve(appData)) fail();
  const root = resolve(appData, "Phorzen", "local-documents");
  async function safePath(id, { create = false } = {}) {
    if (!validId(id)) fail();
    if (create) await mkdir(root, { recursive: true });
    const parent = await realpath(dirname(root));
    const actual = await realpath(root).catch(() => null);
    if (
      !actual ||
      relative(parent, actual) !== "local-documents" ||
      actual.includes(".." + sep)
    )
      fail();
    return resolve(actual, `${id}.txt`);
  }
  return {
    async write(id, content) {
      const file = await safePath(id, { create: true });
      let handle;
      try {
        handle = await open(file, "wx", 0o600);
      } catch (error) {
        if (error.code !== "EEXIST") fail();
        const meta = await lstat(file);
        if (meta.isSymbolicLink() || !meta.isFile()) fail();
        if ((await readFile(file, "utf8")) !== content)
          throw Object.assign(Error("LOCAL_IDEMPOTENCY_CONFLICT"), {
            code: "LOCAL_IDEMPOTENCY_CONFLICT",
          });
        return false;
      }
      try {
        await handle.writeFile(content, "utf8");
      } finally {
        await handle.close();
      }
      return true;
    },
    async read(id) {
      const file = await safePath(id),
        meta = await lstat(file);
      if (meta.isSymbolicLink() || !meta.isFile()) fail();
      return readFile(file, "utf8");
    },
    // Replace a saved copy atomically so a failed write never leaves half a file.
    async replace(id, content) {
      const file = await safePath(id),
        current = await lstat(file);
      if (current.isSymbolicLink() || !current.isFile()) fail();
      const tempFile = file.replace(/\.txt$/, `.${randomUUID()}.tmp`);
      let handle;
      try {
        handle = await open(tempFile, "wx", 0o600);
        await handle.writeFile(content, "utf8");
        await handle.close();
        handle = null;
        await rename(tempFile, file);
      } catch {
        if (handle) await handle.close().catch(() => {});
        await unlink(tempFile).catch(() => {});
        fail();
      }
      return true;
    },
    async remove(id) {
      try {
        await unlink(await safePath(id));
      } catch (error) {
        if (error.code !== "ENOENT") fail();
      }
    },
  };
}
