import sharp from "sharp";

// Only hand supported raster formats to the native decoder.
export async function raster(data: Buffer) {
  const format = data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ? "png"
    : data.subarray(0, 3).toString("hex") === "ffd8ff" ? "jpeg"
    : data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP" ? "webp"
    : null;
  if (!format) throw new Error("Unsupported image");
  // Some PNG decoders expose just the first APNG frame.
  if (format === "png") {
    for (let pos = 8; pos + 12 <= data.length; pos += 12 + data.readUInt32BE(pos)) {
      const tag = data.toString("latin1", pos + 4, pos + 8);
      if (tag === "acTL") throw new Error("Animated image");
      if (tag === "IDAT") break;
    }
  }
  if (format === "webp" && data.toString("latin1", 12, 16) === "VP8X" && (data[20] & 2)) {
    throw new Error("Animated image");
  }
  const art = sharp(data, { limitInputPixels: 16_000_000, failOn: "warning" }).timeout({ seconds: 3 });
  const meta = await art.metadata();
  if (meta.format !== format || !meta.width || !meta.height || meta.width > 8192 ||
      meta.height > 8192 || (meta.pages ?? 1) !== 1) throw new Error("Invalid image");
  return { art, format };
}
