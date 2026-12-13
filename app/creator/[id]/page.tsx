import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Eye, Heart, Repeat2, Quote } from "lucide-react";
import { fmt, profile } from "@/lib/leaderboard";
import Avatar from "@/app/avatar";
import { Trophy } from "@/app/rank";
import { XLogo } from "@/app/controls";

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
  const { creator: c, posts } = data;
  return (
    <main className="wrap profile">
      <Link className="return" href={typeof back === "string" && back.startsWith("/?") ? back : "/"}>
        <ArrowLeft size={17} />
        Leaderboard
      </Link>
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
            {c.rank !== null && c.rank <= 3 && <Trophy rank={c.rank} />}Rank {fmt(c.rank)}
          </div>
        </div>
        <dl>
          {[
            ["Score", c.score],
            ["Posts", c.posts],
            ["Views", c.views],
            ["Followers", c.followers],
            ["Smart followers", c.smartFollowers],
          ].map(([key, n]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{fmt(n as number | null)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <h2>Posts on X</h2>
      <section className="panel posts">
        {posts.map((p, i) => (
          <article key={p.id} style={{ animationDelay: Math.min(i, 6) * 20 + "ms" }}>
            <a
              href={"https://x.com/" + c.handle + "/status/" + p.id}
              target="_blank"
              rel="noopener noreferrer"
            >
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
        ))}
      </section>
    </main>
  );
}
