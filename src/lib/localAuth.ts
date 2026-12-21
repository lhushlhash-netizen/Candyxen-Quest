const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const USERNAME_RE = /^[a-z0-9_.-]{3,24}$/;

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

/**
 * Canonicalizes an email address to prevent "+alias" and Gmail ".dot" bypasses
 * so one real inbox maps strictly to one account.
 */
export function canonicalizeEmail(rawEmail: string): string {
  const trimmed = rawEmail.trim().toLowerCase();
  const atIndex = trimmed.indexOf("@");
  if (atIndex === -1) return trimmed;

  const localRaw = trimmed.slice(0, atIndex);
  const domainRaw = trimmed.slice(atIndex + 1);
  const domain = domainRaw === "googlemail.com" ? "gmail.com" : domainRaw;

  const plusIndex = localRaw.indexOf("+");
  let local = plusIndex === -1 ? localRaw : localRaw.slice(0, plusIndex);
  if (domain === "gmail.com") {
    local = local.replace(/\./g, "");
  }
  if (!local) {
    local = localRaw;
  }
  return `${local}@${domain}`;
}

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

export function isValidUsername(username: string): boolean {
  return USERNAME_RE.test(normalizeUsername(username));
}

export function normalizePhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("976")) {
    return digits.slice(3);
  }
  return digits;
}

export function isValidMongolianPhone(rawPhone: string): boolean {
  const normalized = normalizePhone(rawPhone);
  return /^[6-9]\d{7}$/.test(normalized);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Derives a salted PBKDF2-SHA256 password digest using Web Crypto API
 * so local preview mode never stores plaintext passwords in localStorage.
 */
export async function hashLocalPassword(
  password: string,
  existingSaltHex?: string
): Promise<{ hashHex: string; saltHex: string }> {
  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : crypto.getRandomValues(new Uint8Array(16));

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: 100_000,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );

  return {
    hashHex: bytesToHex(new Uint8Array(derivedBits)),
    saltHex: existingSaltHex ?? bytesToHex(saltBytes),
  };
}

export async function verifyLocalPassword(
  password: string,
  saltHex: string,
  expectedHashHex: string
): Promise<boolean> {
  if (!saltHex || !expectedHashHex) return false;
  const { hashHex } = await hashLocalPassword(password, saltHex);
  if (hashHex.length !== expectedHashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < hashHex.length; i++) {
    diff |= hashHex.charCodeAt(i) ^ expectedHashHex.charCodeAt(i);
  }
  return diff === 0;
}
