import { computeSha256Hex } from "./imageCompress";

const DEVICE_ID_STORAGE_KEY = "daalgavar_device_fp_v1";

/**
 * Generates a lightweight, privacy-safe SHA-256 device fingerprint so the same device
 * cannot submit the same survey multiple times across accounts.
 */
export async function getDeviceFingerprint(): Promise<string> {
  if (typeof window === "undefined") return "server";
  try {
    const cached = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (cached && cached.length === 64) return cached;

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    const signals = [
      navigator.userAgent,
      navigator.language,
      `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}`,
      tz,
      String(navigator.hardwareConcurrency || ""),
      navigator.platform || "",
    ].join("|");

    const hash = await computeSha256Hex(signals);
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, hash);
    return hash;
  } catch {
    return "unknown-device";
  }
}
