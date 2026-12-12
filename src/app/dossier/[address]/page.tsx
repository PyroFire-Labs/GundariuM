import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { resolveDossierAddress } from "@/lib/xDossierShareStore";
import { DossierClient } from "./DossierClient";

interface PageProps {
  params: Promise<{ address: string }>;
}

const SITE_URL = "https://gundarium.xyz";

const getDossierAddress = cache(resolveDossierAddress);

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { address } = await params;
  if (!(await getDossierAddress(address))) {
    return { title: "GundariuM — Dossier not found" };
  }

  const title = "Frame-Runner Dossier — GundariuM";
  const description = "Daily streak, check-ins, and starting lineup on GundariuM.";
  const ogImageUrl = `${SITE_URL}/api/og/dossier/${address}`;

  return {
    title,
    description,
    openGraph: { title, description, images: [ogImageUrl], type: "website" },
    twitter: { card: "summary_large_image", title, description, images: [ogImageUrl] },
  };
}

export default async function DossierPage({ params }: PageProps) {
  const { address } = await params;
  const wallet = await getDossierAddress(address);
  if (!wallet) notFound();

  return <DossierClient address={wallet} />;
}
