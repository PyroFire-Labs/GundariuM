// The retired photo flow must never invoke a paid provider.
export function POST() {
  return Response.json({ error: "Photo analysis has been retired." }, { status: 410 });
}
