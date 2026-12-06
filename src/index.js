export default {
  scheduled(_event, env, ctx) {
    ctx.waitUntil(
      run(env).catch(async (err) => {
        console.error("cron failed:", err.message || err);
        await alert(env, "cron failed", err.message || err);
      }),
    );
  },
};

async function run(env) {
  const posts = await fetchPosts(env);
  if (!posts.length) return;

  const { results } = await env.DB.prepare("SELECT post_key FROM relayed").all();
  const known = new Set(results.map((r) => r.post_key));

  // First run: record current posts so old schedules are not replayed.
  if (known.size === 0) {
    await remember(env, posts);
    console.log(`baseline: ${posts.length} posts`);
    return;
  }

  const failures = [];
  for (const post of posts) {
    if (known.has(post.key) || !post.photo || !post.text.toLowerCase().includes("расписание")) {
      continue;
    }
    await remember(env, [post]);
    try {
      const id = await sendTelegram(env, post);
      console.log(`sent ${post.key} as ${id}`);
    } catch (err) {
      await env.DB.prepare("DELETE FROM relayed WHERE post_key = ?")
        .bind(post.key)
        .run()
        .catch((e) => console.error(`forget failed ${post.key}:`, e.message || e));
      failures.push(`${post.key}: ${err.message || err}`);
      console.error(`send failed ${post.key}:`, err.message || err);
    }
  }

  if (failures.length) {
    const n = failures.length;
    await alert(env, `${n} ${n === 1 ? "post" : "posts"} failed to send`, failures.join("\n"));
  }
}

async function remember(env, posts) {
  await env.DB.batch(
    posts.map((p) =>
      env.DB.prepare("INSERT OR IGNORE INTO relayed (post_key, created_at) VALUES (?, ?)").bind(
        p.key,
        p.createdAt,
      ),
    ),
  );
}

async function fetchPosts(env) {
  const channel = (env.MAX_CHANNEL_URL || "").trim().replace(/\/+$/, "");
  if (!channel) throw new Error("MAX_CHANNEL_URL is missing");

  const res = await fetch(`${channel}/__data.json`, {
    headers: { accept: "application/json" },
    cf: { cacheTtl: 0 },
  });
  if (!res.ok) throw new Error(`MAX returned HTTP ${res.status}`);

  const payload = await res.json();
  const node = payload?.nodes?.find(
    (n) => Array.isArray(n?.data) && resolve(n.data, 0)?.linkInfo != null,
  );
  const data = node?.data;
  const rawPosts = resolve(data, resolve(data, resolve(data, 0)?.linkInfo)?.posts);
  if (!Array.isArray(rawPosts)) throw new Error("unexpected MAX data shape");

  return rawPosts
    .map((ref) => decodePost(data, ref))
    .filter(Boolean)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function decodePost(data, ref) {
  const post = resolve(data, ref);
  if (!post || typeof post !== "object") return null;

  const str = (v) => (typeof v === "string" ? v : "");
  const text = str(resolve(data, post.text));
  const link = str(resolve(data, post.link));
  const createdAt = str(resolve(data, post.createdAt));
  const key = link || ((createdAt || text) && `${createdAt}:${text.slice(0, 80)}`);
  if (!key) return null;

  const rawAtt = resolve(data, post.attachment);
  const items = rawAtt == null ? [] : Array.isArray(rawAtt) ? rawAtt : [rawAtt];
  const valid = items.map((a) => resolve(data, a)).filter((a) => a && typeof a === "object");
  const att = valid.length === 1 ? valid[0] : null;
  const photo =
    att && resolve(data, att.attachmentType) === "PHOTO" ? str(resolve(data, att.url)) : "";

  return { key, text, createdAt, photo };
}

function resolve(data, v) {
  if (!Array.isArray(data)) return null;
  const seen = new Set();
  while (Number.isInteger(v)) {
    if (v < 0 || seen.has(v)) return null;
    if (v >= data.length) return v;
    seen.add(v);
    v = data[v];
  }
  return v;
}

async function sendTelegram(env, post) {
  if (!env.TELEGRAM_CHAT_ID) throw new Error("TELEGRAM_CHAT_ID is missing");

  const url = new URL(post.photo);
  url.searchParams.set("fn", "w_1440");
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    !["oneme.ru", "okcdn.ru", "max.ru"].some((d) => host === d || host.endsWith(`.${d}`))
  ) {
    throw new Error(`unexpected image URL: ${url.origin}`);
  }

  const res = await fetch(url, {
    headers: { accept: "image/*", "user-agent": "Mozilla/5.0" },
  });
  if (!res.ok) throw new Error(`image returned HTTP ${res.status}`);

  const type = (res.headers.get("content-type") || "image/webp").split(";")[0].trim();
  if (!type.startsWith("image/")) throw new Error(`unexpected content-type: ${type}`);
  const ext = type.split("/")[1]?.replace(/\+.*$/, "") || "webp";

  const form = new FormData();
  form.append("chat_id", String(env.TELEGRAM_CHAT_ID));
  form.append("photo", new Blob([await res.arrayBuffer()], { type }), `schedule.${ext}`);
  if (post.text) form.append("caption", post.text.slice(0, 1024));

  return (await callTelegram(env, "sendPhoto", form)).message_id;
}

async function alert(env, summary, detail) {
  if (!env.TELEGRAM_ALERT_USER_ID) {
    console.error("alert skipped: TELEGRAM_ALERT_USER_ID is missing");
    return;
  }
  const form = new FormData();
  form.append("chat_id", String(env.TELEGRAM_ALERT_USER_ID));
  form.append("text", `${summary}\n\n${detail}`.slice(0, 4096));
  try {
    await callTelegram(env, "sendMessage", form);
  } catch (err) {
    console.error("alert failed:", err.message || err);
  }
}

async function callTelegram(env, method, body) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is missing");
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    body,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(
      `Telegram ${data?.error_code || res.status}: ${data?.description || res.statusText || "error"}`,
    );
  }
  return data.result;
}
