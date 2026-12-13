export const upsertAuthor = `INSERT INTO authors(id, handle, name, followers, observed, avatarUrl)
  VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET handle=excluded.handle, name=excluded.name,
  avatarUrl=coalesce(excluded.avatarUrl,authors.avatarUrl),
  followers=COALESCE(excluded.followers,authors.followers), observed=excluded.observed`;
export const upsertPost = `INSERT INTO posts
  (id,authorId,published,body,kind,quoteOf,reason,views,likes,reposts,quotes,replies,observed)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    views=coalesce(excluded.views,views), likes=coalesce(excluded.likes,likes),
    reposts=coalesce(excluded.reposts,reposts), quotes=coalesce(excluded.quotes,quotes),
    replies=coalesce(excluded.replies,replies), observed=excluded.observed,
    body=CASE WHEN length(excluded.body)>length(body) THEN excluded.body ELSE body END`;
