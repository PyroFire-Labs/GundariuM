import type { Metadata } from "next";
import { Geist, Geist_Mono, Orbitron } from "next/font/google";
import { Navbar } from "@/components/nav/Navbar";
import { Providers } from "@/components/providers/Providers";
import { LaunchPlaceholder } from "@/components/ui/LaunchPlaceholder";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const orbitron = Orbitron({
  variable: "--font-orbitron",
  subsets: ["latin"],
  weight: ["400", "700", "900"],
});

const publicDemo = process.env.GUNDARIUM_PUBLIC_DEMO === "1";
const title = publicDemo ? "GundariuM — Arena Demo" : "GundariuM — Website Relaunch";
const description = publicDemo
  ? "Mint a Gundar-Frame on Base, bring it into the Arena, and earn EXP with your wallet."
  : "GundariuM is preparing its next website demo.";

export const metadata: Metadata = {
  title,
  description,
  metadataBase: new URL("https://gundarium.xyz"),
  openGraph: {
    title,
    description,
    url: "https://gundarium.xyz",
    siteName: "GundariuM",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
  },
  other: {
    "base:app_id": "6a481ec05328c442ea76e81c",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} ${orbitron.variable} antialiased`}>
        {publicDemo ? (
          <Providers>
            <Navbar />
            {children}
          </Providers>
        ) : (
          <LaunchPlaceholder />
        )}
      </body>
    </html>
  );
}
