// Keep local credential fields encrypted without putting a key in the project.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";

const prefix = "phorzen-local-v1";
let keyRead;

async function localKey(env) {
  if (keyRead) return keyRead;
  keyRead = (async () => {
    const root = env.LOCALAPPDATA ?? env.APPDATA ?? tmpdir();
    const directory = resolve(root, "Phorzen");
    const path = resolve(directory, "local-field-encryption.key");
    await mkdir(directory, { recursive: true });
    try {
      const handle = await open(path, "wx", 0o600);
      const key = randomBytes(32);
      try {
        await handle.writeFile(key);
        await handle.sync();
      } finally {
        await handle.close();
      }
      return key;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const key = await readFile(path);
      if (key.length !== 32) throw new Error("LOCAL_FIELD_KEY_INVALID");
      return key;
    }
  })();
  try {
    return await keyRead;
  } catch (error) {
    keyRead = null;
    throw error;
  }
}

export function createLocalFieldCrypto(env = process.env) {
  return {
    async encrypt(value) {
      const key = await localKey(env),
        iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key, iv),
        encrypted = Buffer.concat([
          cipher.update(value, "utf8"),
          cipher.final(),
        ]);
      return [
        prefix,
        iv.toString("base64url"),
        cipher.getAuthTag().toString("base64url"),
        encrypted.toString("base64url"),
      ].join(":");
    },
    async decrypt(value) {
      const [version, ivValue, tagValue, bodyValue, extra] =
        String(value).split(":");
      if (version !== prefix || !ivValue || !tagValue || !bodyValue || extra)
        throw new Error("LOCAL_FIELD_CIPHERTEXT_INVALID");
      const decipher = createDecipheriv(
        "aes-256-gcm",
        await localKey(env),
        Buffer.from(ivValue, "base64url"),
      );
      decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
      return Buffer.concat([
        decipher.update(Buffer.from(bodyValue, "base64url")),
        decipher.final(),
      ]).toString("utf8");
    },
  };
}
