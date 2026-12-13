import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Eye,
  Heart,
  Repeat2,
  Quote,
  Check,
  Target,
  ChartPie,
  Flame,
} from "lucide-react";
import { fmt, profile, type Publication } from "@/lib/leaderboard";
import Avatar from "@/app/avatar";
import { Trophy } from "@/app/rank";
import { XLogo } from "@/app/controls";
import { PinButton } from "@/app/my-rank";
import History from "./history";
import "./profile.css";

function percent(n: number | null) {
  if (n === null) return "—";
  return n > 0 && n < 0.01 ? "<0.01%" : n.toFixed(2) + "%";
}

function Post({ post: p, handle }: { post: Publication; handle: string }) {
  return (
    <article>
      <a href={`https://x.com/${handle}/status/${p.id}`} target="_blank" rel="noopener noreferrer">
        <XLogo />
        {p.kind} · {new Date(p.published * 1000).toISOString().slice(0, 10)}
        <ArrowUpRight size={16} />
      </a>
      <div dir="auto">{p.body}</div>
      <p>
        <span title="Views">
          <Eye />
          {fmt(p.views)}
        </span>
        <span title="Likes">
          <Heart />
          {fmt(p.likes)}
        </span>
        <span title="Reposts">
          <Repeat2 />
          {fmt(p.reposts)}
        </span>
        <span title="Quotes">
          <Quote />
          {fmt(p.quotes)}
        </span>
      </p>
    </article>
  );
}

export default async function Creator({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ back?: string }>;
}) {
  const { id } = await params;
  const { back } = await searchParams;
  const data = await profile(id);
  if (!data) notFound();
  const { creator: c, posts, best, breakdown: d, share, history, targets } = data;
  const others = posts.filter((post) => post.id !== best?.id);
  const components = d
    ? [
        { label: "Reach", value: d.reach, color: "#32dbf2" },
        { label: "Engagement", value: d.engagement, color: "#4a93ff" },
        { label: "Smart audience", value: d.audience, color: "#ad98ff" },
        { label: "Efficiency", value: d.efficiency, color: "#36e3b0" },
      ]
    : [];
  const stats = [
    ["Score", fmt(c.score)],
    ["Mindshare", percent(share)],
    ["Engagement rate", percent(d ? 100 * d.er : null)],
    ["Avg. views / post", fmt(c.views !== null && c.posts ? c.views / c.posts : null)],
    ["Posts", fmt(c.posts)],
    ["Views", fmt(c.views)],
    ["Followers", fmt(c.followers)],
    ["Smart followers", fmt(c.smartFollowers)],
  ];
  return (
    <main className="wrap profile">
      <div className="profile-tools">
        <Link
          className="return"
          href={typeof back === "string" && back.startsWith("/?") ? back : "/"}
        >
          <ArrowLeft size={17} />
          Leaderboard
        </Link>
        <PinButton id={id} />
      </div>
      <section className="panel bio">
        <div className="creator">
          <Avatar src={c.avatarUrl} handle={c.handle} size={56} />
          <div className="identity">
            <h1 dir="auto">{c.name || c.handle}</h1>
            <a target="_blank" rel="noreferrer" href={"https://x.com/" + c.handle}>
              @{c.handle} <ArrowUpRight size={15} />
            </a>
          </div>
          <div className="position">
            {c.rank !== null && c.rank <= 3 && <Trophy rank={c.rank} />}
            {c.rank === null ? "Unranked" : "Rank " + fmt(c.rank)}
          </div>
        </div>
        <dl>
          {stats.map(([key, n]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{n}</dd>
            </div>
          ))}
        </dl>
      </section>
      <History readings={history} />
      <div className="profile-pair">
        <section className="panel profile-section">
          <div className="profile-label">
            <h2>
              <ChartPie /> Score breakdown
            </h2>
            <strong>{fmt(c.score)}</strong>
          </div>
          {d ? (
            <>
              <div className="score-split" aria-hidden="true">
                {components.map((part) => (
                  <span key={part.label} style={{ flexGrow: part.value, background: part.color }} />
                ))}
              </div>
              {components.map((part) => (
                <div className="component-line" key={part.label}>
                  <i style={{ background: part.color }} />
                  {part.label}
                  <b>{fmt(part.value)}</b>
                </div>
              ))}
              <div className="component-line base-score">
                Base score<b>{fmt(d.base)}</b>
              </div>
              <details className="modifiers">
                <summary>How your score is calculated</summary>
                <p>
                  Reach comes from views. Likes, reposts and quotes add engagement points. Smart
                  followers boost the audience bonus. Efficiency compares views to follower count.
                </p>
                <p>Your base score is multiplied by the following factors before rounding.</p>
                <div className="component-line">
                  Post volume<b>×{d.volume.toFixed(2)}</b>
                </div>
                <div className="component-line">
                  Activity<b>×{d.activity.toFixed(4)}</b>
                </div>
                <div className="component-line">
                  High engagement penalty<b>×{d.penalty.toFixed(4)}</b>
                </div>
                <p>
                  Engagement rate is likes, reposts and quotes divided by views. Mindshare is your
                  share of all creator scores.
                </p>
              </details>
            </>
          ) : (
            <p>Scoring needs views and complete interaction counts.</p>
          )}
        </section>
        <section className="panel profile-section">
          <div className="profile-label">
            <h2>
              <Target /> Rank goals
            </h2>
          </div>
          {targets.map(({ place, cutoff, reached, needed }) => (
            <div className="rank-goal" key={place}>
              <div>
                <b>Top {place}</b>
                {reached ? (
                  <strong>
                    <Check size={15} /> Reached
                  </strong>
                ) : (
                  <span>{needed === null ? "Pending" : fmt(needed) + " pts to go"}</span>
                )}
              </div>
              <div className="goal-track">
                <span
                  style={{
                    width: reached
                      ? "100%"
                      : cutoff !== null && c.score !== null
                        ? (100 * c.score) / (cutoff + 0.1) + "%"
                        : "0%",
                  }}
                />
              </div>
              <small>Current cutoff · {fmt(cutoff)} pts</small>
            </div>
          ))}
          <p>Targets include 0.1 points above the current cutoff to avoid a tie.</p>
        </section>
      </div>
      {best && (
        <>
          <h2 className="best-heading">
            <Flame size={21} /> Most viewed post
          </h2>
          <section className="panel posts featured">
            <Post post={best} handle={c.handle} />
          </section>
        </>
      )}
      {others.length > 0 && (
        <>
          <h2>{best ? "Other posts on X" : "Posts on X"}</h2>
          <section className="panel posts">
            {others.map((post) => (
              <Post key={post.id} post={post} handle={c.handle} />
            ))}
          </section>
        </>
      )}
    </main>
  );
}
