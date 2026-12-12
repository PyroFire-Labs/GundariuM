// Enforce the actual bytes read, including for chunked bodies.
export async function boundedJson(req: Request, limit: number, authenticate?: (raw: Buffer) => boolean) {
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "JSON required" }, { status: 415 });
  }
  const tooLarge = () => Response.json({ error: "Request too large" }, { status: 413 });
  if (Number(req.headers.get("content-length")) > limit) return tooLarge();
  const reader = req.body?.getReader();
  if (reader) {
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        size += part.value.length;
        if (size > limit) {
          await reader.cancel();
          return tooLarge();
        }
        chunks.push(part.value);
      }
      const raw = Buffer.concat(chunks, size);
      if (authenticate && !authenticate(raw)) return new Response("Unauthorized", { status: 401 });
      const value: unknown = JSON.parse(raw.toString("utf8"));
      if (value && typeof value === "object" && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      // Invalid or incomplete body.
    }
  }
  return Response.json({ error: "Invalid JSON body" }, { status: 400 });
}
