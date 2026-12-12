import { createHmac, timingSafeEqual } from "node:crypto";
import { sendAlert } from "@/lib/alert";
import { boundedJson } from "@/lib/boundedJson";

export async function POST(req: Request) {
  const secret = process.env.VERCEL_WEBHOOK_SECRET;
  if (!secret?.trim()) return new Response("Webhook disabled", { status: 503 });
  const sig = req.headers.get("x-vercel-signature");
  if (!sig || !/^[a-f0-9]{40}$/i.test(sig)) return new Response("Unauthorized", { status: 401 });

  const event = await boundedJson(req, 256 * 1024, raw =>
    timingSafeEqual(createHmac("sha1", secret).update(raw).digest(), Buffer.from(sig, "hex"))
  );
  if (event instanceof Response) return event;
  if (event.type === "deployment.error") {
    // Keep the alert independent of user-supplied URLs and deployment text.
    await sendAlert("⛔ Deployment failed. Check https://vercel.com/dashboard");
  }
  return new Response("OK");
}
