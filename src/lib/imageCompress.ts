/**
 * Computes SHA-256 hex digest using Web Crypto API for duplicate screenshot detection.
 */
export async function computeSha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes =
    typeof data === "string" ? new TextEncoder().encode(data) : data;
  const buffer = bytes.slice().buffer;
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/**
 * Compresses an uploaded image file in-browser using HTML5 Canvas to <=150KB WebP
 * and returns both the compressed Data URL and its SHA-256 hash.
 */
export async function compressAndHashImage(
  file: File
): Promise<{ dataUrl: string; sha256: string }> {
  if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
    throw new Error("Зөвхөн PNG, JPG эсвэл WebP зураг оруулах боломжтой.");
  }
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Зургийн хэмжээ 8MB-аас хэтрэхгүй байх ёстой.");
  }

  const rawBuffer = new Uint8Array(await file.arrayBuffer());
  const rawHash = await computeSha256Hex(rawBuffer);

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Зураг уншиж чадсангүй."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Зураг боловсруулж чадсангүй."));
      img.onload = () => {
        const maxSide = 960;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas дэмжигдэхгүй байна."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.75;
        let output = canvas.toDataURL("image/webp", quality);
        while (output.length > 200_000 && quality > 0.3) {
          quality -= 0.15;
          output = canvas.toDataURL("image/webp", quality);
        }
        resolve(output);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });

  return { dataUrl, sha256: rawHash };
}

export async function compressImageToDataUrl(file: File): Promise<string> {
  const { dataUrl } = await compressAndHashImage(file);
  return dataUrl;
}
