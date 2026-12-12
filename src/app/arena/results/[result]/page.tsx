import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { arenaResultPath, parseArenaResult } from "@/lib/arena/resultShare";

interface ResultPageProps {
  params: Promise<{ result: string }>;
}

export async function generateMetadata({ params }: ResultPageProps): Promise<Metadata> {
  const { result } = await params;
  const match = parseArenaResult(result);
  if (!match) notFound();

  const title = "Arena Match Result — GundariuM";
  const description = "See the winning and losing Gundar-Frames from this player-reported Arena match.";
  const image = {
    url: `/api/og/arena/${result}`,
    width: 1200,
    height: 630,
    alt: "GundariuM Arena result with the winner and loser side by side",
  };
  return {
    title,
    description,
    alternates: { canonical: arenaResultPath(match) },
    openGraph: { title, description, url: arenaResultPath(match), type: "website", images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function ArenaResultPage({ params }: ResultPageProps) {
  const { result } = await params;
  if (!parseArenaResult(result)) notFound();

  return (
    <main className="mx-auto flex max-w-5xl flex-col items-center gap-6 px-4 py-12">
      <h1 className="text-center font-[family-name:var(--font-orbitron)] text-2xl font-black text-[var(--accent)] sm:text-3xl">
        Arena Match Result
      </h1>
      {/* The public match image is generated at the exact dimensions needed by social previews. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/api/og/arena/${result}`}
        width={1200}
        height={630}
        alt="Arena result with the winning Gundar-Frame on the left and the losing frame on the right"
        className="h-auto w-full rounded-2xl border border-[var(--border)]"
      />
      <p className="text-sm text-[var(--foreground)]/70">Players report these results. Sharing a match awards no EXP.</p>
      <Link href="/arena" className="rounded-full bg-[var(--accent)] px-7 py-3 text-sm font-bold text-black hover:brightness-110">
        Enter the Arena
      </Link>
    </main>
  );
}
