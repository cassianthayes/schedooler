import { message } from "./errors.js";

export async function sendTelegram(env, post) {
  const chatId = env.TELEGRAM_CHAT_ID;
  if (!chatId) {
    throw new Error("TELEGRAM_CHAT_ID is missing");
  }

  const imageUrl = new URL(post.photo);
  imageUrl.searchParams.set("fn", "w_1440");
  assertAllowedImageUrl(imageUrl);

  const response = await fetch(imageUrl, {
    headers: { accept: "image/*", "user-agent": "Mozilla/5.0" },
  });
  if (!response.ok) {
    throw new Error(`image returned HTTP ${response.status}`);
  }

  const type = response.headers.get("content-type") || "image/webp";
  const extension = type.split("/")[1]?.split(";")[0] || "webp";
  const blob = new Blob([await response.arrayBuffer()], { type });

  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("photo", blob, `schedule.${extension}`);
  if (post.text) {
    form.append("caption", post.text.slice(0, 1024));
  }

  const result = await callTelegram(env, "sendPhoto", form);
  return result.message_id;
}

// Warns the operator about a failed run. Alerting problems are logged only, so
// they never mask the failure they are reporting.
export async function alert(env, summary, detail) {
  const userId = env.TELEGRAM_ALERT_USER_ID;
  if (!userId) {
    console.error("alert skipped: TELEGRAM_ALERT_USER_ID is missing");
    return;
  }

  const form = new FormData();
  form.append("chat_id", String(userId));
  form.append("text", `${summary}\n\n${detail}`.slice(0, 4096));

  try {
    await callTelegram(env, "sendMessage", form);
  } catch (error) {
    console.error("alert failed:", message(error));
  }
}

async function callTelegram(env, method, body) {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    throw new Error("TELEGRAM_BOT_TOKEN is missing");
  }

  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    { method: "POST", body },
  );
  const result = await response.json();

  if (!result.ok) {
    throw new Error(
      `Telegram ${result.error_code || "error"}: ${result.description || "unknown"}`,
    );
  }

  return result.result;
}

function assertAllowedImageUrl(url) {
  const host = url.hostname.toLowerCase();
  const allowed = ["oneme.ru", "okcdn.ru", "max.ru"].some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );

  if (!allowed) {
    throw new Error(`unexpected image host: ${host}`);
  }
}
