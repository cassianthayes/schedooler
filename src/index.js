import { forget, knownPosts, remember } from "./db.js";
import { message } from "./errors.js";
import { fetchPosts } from "./max.js";
import { alert, sendTelegram } from "./telegram.js";

const FILTER_TERM = "расписание";

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      run(env).catch(async (error) => {
        console.error("cron failed:", message(error));
        await alert(env, "cron failed", message(error));
      }),
    );
  },
};

async function run(env) {
  const posts = await fetchPosts(env);
  const known = await knownPosts(env);

  // First run: record the current posts so old schedules are not replayed.
  if (known.size === 0) {
    await remember(env, posts);
    console.log(`baseline: ${posts.length} posts`);
    return;
  }

  const failures = [];

  for (const post of posts) {
    if (known.has(post.key) || !matches(post)) {
      continue;
    }

    await remember(env, [post]);
    try {
      const messageId = await sendTelegram(env, post);
      console.log(`sent ${post.key} as ${messageId}`);
    } catch (error) {
      await forget(env, post.key);
      failures.push(`${post.key}: ${message(error)}`);
      console.error(`send failed ${post.key}:`, message(error));
    }
  }

  // One warning per run, so a batch of failed posts is still one message.
  if (failures.length > 0) {
    const count = failures.length;
    await alert(
      env,
      count === 1 ? "1 post failed to send" : `${count} posts failed to send`,
      failures.join("\n"),
    );
  }
}

function matches(post) {
  return Boolean(post.photo) && post.text.toLowerCase().includes(FILTER_TERM);
}
