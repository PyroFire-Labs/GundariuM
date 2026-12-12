import { issuanceReady } from "@/lib/mintIssuer";

export async function GET() {
  const ready = await issuanceReady();
  return Response.json({ ready }, { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
