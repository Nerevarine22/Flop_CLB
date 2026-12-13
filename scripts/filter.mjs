export const projectId = "2062193216074715136";
const project = (a) => a?.id === projectId || a?.userName?.toLowerCase() === "flop_labs";
const numericId = (value) => typeof value === "string" && /^[1-9]\d+$/.test(value);
const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);

export const queries = {
  official: "from:flop_labs",
  mentions: "@flop_labs -from:flop_labs",
  recentQuotes:
    '(@flop_labs OR "flop_labs" OR url:"x.com/flop_labs/status") filter:quote -from:flop_labs',
  original:
    '(@flop_labs OR "flop_labs" OR url:flop.finance OR "Flop Labs" OR $FLOP OR "Flop Network" OR (FLOP (testnet OR Technocore OR "Arthur Hayes" OR @CryptoHayes OR inference OR faucet OR validator OR "AI agent"))) -from:flop_labs -filter:quote',
  article:
    'url:"x.com/i/article" (@flop_labs OR "flop_labs" OR "Flop Labs" OR "Flop Network" OR $FLOP OR (FLOP (testnet OR inference OR "Arthur Hayes" OR Technocore OR @CryptoHayes OR "AI agent" OR validator))) -from:flop_labs',
};

export function profileImage(url) {
  if (typeof url !== "string") return null;
  return /^https:\/\/pbs\.twimg\.com\/profile_images\/[\w./-]+\.(jpg|jpeg|png|webp|gif)$/i.test(url) &&
    !url.includes("..")
    ? url
    : null;
}

export function content(t) {
  const links = (t.entities?.urls ?? []).map((x) => x.expanded_url ?? x.expandedUrl);
  return [t.text, t.article?.title, t.article?.preview_text, ...links].filter(Boolean).join("\n");
}

export function reasonFor(body) {
  const text = body.normalize("NFKC");
  if (/not affiliated[^\n]{0,200}(technocore|flop labs)/i.test(text) && /\$watts\b/i.test(text))
    return null;
  if (/(?:^|[^\w])@flop_labs\b/i.test(text)) return "mention";
  if (/\bflop_labs\b|\bflop\.finance\b|\bflop labs\b/i.test(text)) return "brand";
  if (!/\bflop\b/i.test(text)) return null;
  if (
    /technocore|testnet|@cryptohayes|arthur hayes|flop network|flop (?:miner|validator|agent|faucet)|flop is food|测试网|テストネット|테스트넷|тестнет/i.test(
      text,
    )
  )
    return "keyword";
  if (
    /\$flop\b/i.test(text) &&
    /miner|inference|faucet|validator|agent|gpu|compute|算力|挖矿|推理|майн|агент/i.test(text)
  )
    return "ticker";
  if (
    /inference/i.test(text) &&
    /proof.of.useful|\bflop sells|flop\s*[—:]\s*(the )?ai|flop devnet|flop chain|flop airdrop/i.test(
      text,
    )
  )
    return "inference";
  return null;
}

export function normalize(t, job, fullText = "") {
  const a = t.author;
  const published = Math.floor(Date.parse(t.createdAt) / 1000);
  if (
    !numericId(t.id) ||
    !numericId(a?.id) ||
    !/^[a-zA-Z0-9_]{1,15}$/.test(a?.userName ?? "") ||
    !Number.isFinite(published)
  )
    return null;
  if (
    published < job.since ||
    published >= job.until ||
    t.isReply !== false ||
    t.inReplyToId ||
    t.isRetweet ||
    t.retweeted_tweet ||
    /^RT @/i.test(t.text ?? "")
  )
    return null;
  const body = [content(t), fullText].filter(Boolean).join("\n");
  const quotes = count(t.quoteCount);
  if (job.type === "official") {
    return project(a) ? { id: t.id, published, body, quotes } : null;
  }
  if (project(a)) return null;
  const quoted = t.quoted_tweet;
  const target = quoted?.id ?? job.target;
  const direct = job.type === "quote" || job.type === "archiveQuotes";
  const isQuote = !!(t.isQuote || quoted || direct);
  if (isQuote && !(project(quoted?.author) || (direct && target === job.target && !quoted?.author)))
    return null;
  const reason = isQuote ? "official-quote" : reasonFor(body);
  if (!reason) return null;
  return {
    id: t.id,
    authorId: a.id,
    handle: a.userName,
    avatarUrl: profileImage(a.profilePicture),
    name: a.name ?? a.userName,
    followers: count(a.followers),
    published,
    body,
    reason,
    kind: t.article ? "article" : isQuote ? "quote" : "original",
    quoteOf: isQuote ? target : null,
    views: count(t.viewCount),
    likes: count(t.likeCount),
    reposts: count(t.retweetCount),
    quotes,
    replies: count(t.replyCount),
  };
}
