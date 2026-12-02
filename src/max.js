export async function fetchPosts(env) {
  const channel = (env.MAX_CHANNEL_URL || "").replace(/\/+$/, "");
  if (!channel) {
    throw new Error("MAX_CHANNEL_URL is missing");
  }

  const response = await fetch(`${channel}/__data.json`, {
    headers: { accept: "application/json" },
    cf: { cacheTtl: 0 },
  });

  if (!response.ok) {
    throw new Error(`MAX returned HTTP ${response.status}`);
  }

  return extractPosts(await response.json()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
}

function extractPosts(payload) {
  const nodes = Array.isArray(payload?.nodes) ? payload.nodes : [];
  const data = nodes.find((node) => Array.isArray(node?.data))?.data;
  if (!data) {
    throw new Error("unexpected MAX data shape");
  }

  const root = resolve(data, 0);
  const linkInfo = resolve(data, root?.linkInfo);

  return list(resolve(data, linkInfo?.posts))
    .map((post) => decodePost(data, post))
    .filter(Boolean);
}

function decodePost(data, value) {
  const post = resolve(data, value);
  if (!post || typeof post !== "object") {
    return null;
  }

  const text = string(resolve(data, post.text));
  const link = string(resolve(data, post.link));
  const createdAt = string(resolve(data, post.createdAt));
  const attachments = list(resolve(data, post.attachment))
    .map((attachment) => resolve(data, attachment))
    .filter((attachment) => attachment && typeof attachment === "object")
    .map((attachment) => ({
      kind: string(resolve(data, attachment.attachmentType)),
      url: string(resolve(data, attachment.url)),
    }));

  const [attachment] = attachments;
  const photo =
    attachments.length === 1 &&
    attachment.kind === "PHOTO" &&
    attachment.url
      ? attachment.url
      : "";

  return {
    key: link || `${createdAt}:${text.slice(0, 80)}`,
    text,
    createdAt,
    photo,
  };
}

// Resolve SvelteKit's devalue flat format: in-range integers are references,
// larger/negative integers and all other values are literals.
function resolve(data, value) {
  const seen = new Set();

  while (Number.isInteger(value)) {
    if (value < 0) {
      return null;
    }
    if (value >= data.length) {
      return value;
    }
    if (seen.has(value)) {
      return null;
    }
    seen.add(value);
    value = data[value];
  }

  return value;
}

function list(value) {
  if (value === null || value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function string(value) {
  return typeof value === "string" ? value : "";
}
