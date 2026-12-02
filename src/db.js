export async function knownPosts(env) {
  const { results } = await env.DB.prepare("SELECT post_key FROM relayed").all();
  return new Set(results.map((row) => row.post_key));
}

export async function remember(env, posts) {
  if (posts.length === 0) return;

  await env.DB.batch(
    posts.map((post) =>
      env.DB.prepare(
        "INSERT OR IGNORE INTO relayed (post_key, created_at) VALUES (?, ?)",
      ).bind(post.key, post.createdAt),
    ),
  );
}

export async function forget(env, key) {
  await env.DB.prepare("DELETE FROM relayed WHERE post_key = ?").bind(key).run();
}
