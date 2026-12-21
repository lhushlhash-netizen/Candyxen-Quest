const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const SAFE_INTERNAL_PATH_RE = /^\/(?!\/|\\)[A-Za-z0-9\-._~/?#[\]@!$&'()*+,;=%]*$/;
const SAFE_IMAGE_DATA_URL_RE =
  /^data:image\/(?:webp|png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_DATA_URL_LENGTH = 350_000;

/**
 * Validates that a user-provided external URL uses only http: or https: protocols,
 * contains no ASCII control characters or embedded credentials,
 * blocking javascript:, data:, vbscript: XSS and credential phishing URLs.
 */
export function sanitizeHttpUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return undefined;
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Allows either a safe internal route ("/advertise", blocking "//" and "/\") or a valid http(s) URL.
 */
export function sanitizeSafeHref(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return undefined;
  if (trimmed.startsWith("/")) {
    return SAFE_INTERNAL_PATH_RE.test(trimmed) ? trimmed : undefined;
  }
  return sanitizeHttpUrl(trimmed);
}

/**
 * Validates raster base64 Data URLs (webp/png/jpeg only) to block SVG XSS and external tracking pixels.
 */
export function sanitizeImageDataUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_DATA_URL_LENGTH) return undefined;
  if (!SAFE_IMAGE_DATA_URL_RE.test(trimmed)) return undefined;
  return trimmed;
}

/**
 * Validates either a safe raster base64 Data URL or an https:// image URL for support ticket screenshots.
 */
export function sanitizeSupportImageUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return undefined;
  const asData = sanitizeImageDataUrl(trimmed);
  if (asData) return asData;
  if (trimmed.length <= 1000 && trimmed.startsWith("https://")) {
    const asUrl = sanitizeHttpUrl(trimmed);
    if (asUrl && asUrl.startsWith("https://")) return asUrl;
  }
  return undefined;
}
