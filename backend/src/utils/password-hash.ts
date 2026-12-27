import crypto from "crypto";
import argon2 from "argon2";

/**
 * Hashes a plaintext password using Argon2id.
 */
export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MiB
    timeCost: 3,
    parallelism: 1,
    raw: false,
  });
}

/**
 * Verifies a password against either an Argon2id hash or a legacy MemSubs `scrypt$` hash.
 * Returns `needsRehash: true` when a legacy scrypt hash succeeds so callers can upgrade it transparently.
 */
export async function verifyPasswordWithUpgrade(
  plain: string,
  storedHash: string
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (!plain || !storedHash) {
    return { valid: false, needsRehash: false };
  }

  // Modern Argon2id hash
  if (storedHash.startsWith("$argon2")) {
    try {
      const valid = await argon2.verify(storedHash, plain);
      return { valid, needsRehash: false };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Legacy scrypt format from Next.js MemSubs: scrypt$<N>$<r>$<p>$<saltHex>$<keyHex> or scrypt$<salt>$<hex>
  if (storedHash.startsWith("scrypt$")) {
    try {
      const parts = storedHash.split("$");
      let salt = "";
      let expectedHex = "";
      let options: crypto.ScryptOptions = { N: 16384, r: 8, p: 1 };

      if (parts.length === 6) {
        options = {
          N: Number(parts[1]) || 16384,
          r: Number(parts[2]) || 8,
          p: Number(parts[3]) || 1,
        };
        salt = parts[4];
        expectedHex = parts[5];
      } else if (parts.length === 3) {
        salt = parts[1];
        expectedHex = parts[2];
      } else {
        return { valid: false, needsRehash: false };
      }

      const expected = Buffer.from(expectedHex, "hex");
      const derived = crypto.scryptSync(plain, salt, expected.length, options);
      if (derived.length !== expected.length) {
        return { valid: false, needsRehash: false };
      }
      const valid = crypto.timingSafeEqual(derived, expected);
      return { valid, needsRehash: valid };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  return { valid: false, needsRehash: false };
}
