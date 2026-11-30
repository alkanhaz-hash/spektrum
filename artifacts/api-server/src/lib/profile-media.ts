import jpeg from "jpeg-js";
import { createHash } from "node:crypto";

export type ProfileImageKind = "avatar" | "cover";
export const PROFILE_IMAGE_INPUT_LIMIT = 512 * 1024;

export class ProfileImageError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function profileImageKind(value: unknown): ProfileImageKind {
  if (value !== "avatar" && value !== "cover") throw new ProfileImageError(400, "Geçersiz fotoğraf türü.");
  return value;
}

// Only small, re-encoded JPEGs are kept in separate server-only documents.
// Never put image bytes in the public users documents or copy them into messages.
export function compactProfileImage(input: Buffer, kind: ProfileImageKind) {
  if (!input.length || input.length > PROFILE_IMAGE_INPUT_LIMIT) {
    throw new ProfileImageError(413, "Fotoğraf çok büyük. Daha küçük bir fotoğraf seç.");
  }
  let decoded: { width: number; height: number; data: Uint8Array };
  try {
    decoded = jpeg.decode(input, { useTArray: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 64 });
  } catch {
    throw new ProfileImageError(400, "Fotoğraf okunamadı. Başka bir fotoğraf seç.");
  }
  const maxEdge = kind === "avatar" ? 384 : 960;
  const maxBytes = kind === "avatar" ? 64 * 1024 : 160 * 1024;
  const ratio = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height));
  const width = Math.max(1, Math.round(decoded.width * ratio));
  const height = Math.max(1, Math.round(decoded.height * ratio));
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (Math.min(decoded.height - 1, Math.floor(y / ratio)) * decoded.width
        + Math.min(decoded.width - 1, Math.floor(x / ratio))) * 4;
      const to = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) data[to + c] = decoded.data[from + c]!;
    }
  }
  for (const quality of [75, 55, 35, 20]) {
    const bytes = jpeg.encode({ data, width, height }, quality).data;
    if (bytes.length <= maxBytes) {
      return { bytes, revision: createHash("sha256").update(bytes).digest("hex").slice(0, 24) };
    }
  }
  throw new ProfileImageError(413, "Fotoğraf çok ayrıntılı. Daha sade bir fotoğraf seç.");
}
