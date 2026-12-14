import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, CircleHelp } from "lucide-react";
import icon from "./flop-icon.svg";
import logo from "../public/flop.svg";
import { PopUp, XLogo } from "./controls";
import SiteNav from "./site-nav";
import WebAnalytics from "./web-analytics";
import "@fontsource-variable/inter";
import "@fontsource/space-mono/latin-400.css";
import "@fontsource/space-mono/latin-700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "FLOP | Creator Leaderboard",
  description: "FLOP creator rankings on X.",
  icons: { icon: { url: icon.src, type: "image/svg+xml", sizes: "any" } },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <div className="wrap topbar-content">
            <Link prefetch={false} className="logo" href="/" aria-label="FLOP leaderboard">
              <Image src={logo} width={150} height={75} alt="FLOP" />
            </Link>
            <SiteNav />
            <div className="actions">
              <PopUp
                title="How it works"
                buttonClass="help"
                label={
                  <>
                    <CircleHelp size={18} />
                    <span>How it works</span>
                  </>
                }
              >
                <h3>What counts</h3>
                <p>
                  Original posts, X Articles and quote posts about FLOP count from 18 August 2026.
                  Quotes of @flop_labs count automatically. For other quotes, the commentary or the
                  quoted post must be about FLOP. Replies, reposts, the founder and the project account
                  are excluded.
                </p>
                <h3>Creator score</h3>
                <p>
                  The leaderboard uses posts published in the selected period ending at the last scan.
                  We combine their latest impressions, likes, reposts and quotes. Audience
                  quality, reach relative to followers and up to 20 posts add to your score. High
                  engagement rates can trigger a penalty.
                </p>
                <h3>Smart followers</h3>
                <p>
                  TwitterScore measures how many tracked accounts follow a creator. A dash means the
                  count is unavailable or pending. The score then excludes this bonus.
                </p>
                <a className="text-link" href="https://flop.finance/" target="_blank" rel="noreferrer">
                  Visit FLOP <ArrowUpRight size={16} />
                </a>
              </PopUp>
              <a
                className="button primary"
                href="https://x.com/flop_labs"
                target="_blank"
                rel="noreferrer"
              >
                <XLogo /> @flop_labs <ArrowUpRight size={16} />
              </a>
            </div>
          </div>
        </header>
        {children}
        <WebAnalytics />
      </body>
    </html>
  );
}
