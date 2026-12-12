import { ImageResponse } from "next/og";
import { loadResultArtwork, type ResultArtwork } from "@/lib/arena/resultArtwork";
import { parseArenaResult } from "@/lib/arena/resultShare";

export const runtime = "nodejs";

function FramePanel({ artwork, winner }: { artwork: ResultArtwork; winner: boolean }) {
  const accent = winner ? "#00d4ff" : "#94a3b8";
  const characters = [...artwork.name];
  const name = characters.length > 40 ? characters.slice(0, 39).join("") + "…" : artwork.name;

  return (
    <div style={{
      display: "flex", flexDirection: "column", width: 550, height: 502,
      border: `2px solid ${winner ? accent : "#26364b"}`, borderRadius: 16,
      background: "#111a29", overflow: "hidden",
    }}>
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "center",
        width: "100%", height: 400, background: "#0b121d",
      }}>
        {artwork.image ? (
          // The renderer embeds the validated thumbnail directly into the social card.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={artwork.image} width={540} height={400} alt="" />
        ) : (
          <span style={{ fontSize: 20, color: "#94a3b8" }}>Frame artwork unavailable</span>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", padding: "12px 20px", gap: 3 }}>
        <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: 4, color: accent }}>
          {winner ? "WINNER" : "LOSER"}
        </span>
        <span style={{ fontSize: characters.length > 27 ? 24 : 30, fontWeight: 700, color: "#f1f5f9" }}>
          {name}
        </span>
      </div>
    </div>
  );
}

export async function GET(_request: Request, { params }: { params: Promise<{ result: string }> }) {
  const match = parseArenaResult((await params).result);
  if (!match) return new Response("Invalid Arena result", { status: 404 });

  const [winner, loser] = await Promise.all([
    loadResultArtwork(match.winner),
    loadResultArtwork(match.loser),
  ]);

  return new ImageResponse(
    (
      <div style={{
        display: "flex", flexDirection: "column", width: "100%", height: "100%",
        padding: "24px 36px", background: "#090e17", color: "#f1f5f9",
      }}>
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "center", height: 58, marginBottom: 20,
        }}>
          <div style={{ display: "flex", gap: 13, alignItems: "baseline", fontWeight: 900 }}>
            <span style={{ fontSize: 27, color: "#00d4ff", letterSpacing: 3 }}>GUNDARIUM</span>
            <span style={{ fontSize: 32, letterSpacing: 2 }}>ARENA</span>
          </div>
          <div style={{
            display: "flex", fontSize: 21, fontWeight: 700, letterSpacing: 4, borderRadius: 6,
            padding: "9px 13px", color: match.won ? "#00d4ff" : "#fdba74", background: "#142033",
          }}>
            {match.won ? "VICTORY" : "DEFEAT"}
          </div>
        </div>
        <div style={{ display: "flex", gap: 26 }}>
          <FramePanel artwork={winner} winner />
          <FramePanel artwork={loser} winner={false} />
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control": winner.image && loser.image
          ? "public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600"
          : "public, max-age=30, s-maxage=60",
      },
    },
  );
}
