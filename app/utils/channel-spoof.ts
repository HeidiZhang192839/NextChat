import md5 from "spark-md5";
import type { Channel } from "../store/config";

export function shouldDisableStream(channel?: Channel): boolean {
  return channel?.spoofPreset === "antigravity";
}

export function formatClaudeCodeUserId(sessionId: string): string {
  // Domain-separated hashes provide stable identifiers in browsers and Node.
  const user =
    md5.hash(`claude-code:user:0:${sessionId}`) +
    md5.hash(`claude-code:user:1:${sessionId}`);
  const hex = md5.hash(`claude-code:session:${sessionId}`);
  const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(
    13,
    16,
  )}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;
  return `user_${user}_account__session_${uuid}`;
}

export function isPromptCacheEnabled(channel?: Channel): boolean {
  return typeof channel?.enablePromptCache === "boolean"
    ? channel.enablePromptCache
    : !!channel?.spoofPreset && channel.spoofPreset !== "none";
}

function parseObject(raw: string): Record<string, unknown> {
  const value = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Expected a JSON object");
  }
  return value;
}

export function parseCustomHeaders(raw?: string): Record<string, string> {
  const text = raw?.trim();
  if (!text) return {};
  if (text.startsWith("{")) {
    return Object.fromEntries(
      Object.entries(parseObject(text))
        .filter(([, value]) =>
          ["string", "number", "boolean"].includes(typeof value),
        )
        .map(([key, value]) => [key, String(value)]),
    );
  }
  return Object.fromEntries(
    text.split(/\r?\n/).flatMap((line) => {
      line = line.trim();
      const colon = line.indexOf(":");
      if (!line || line.startsWith("#") || colon <= 0) return [];
      return [[line.slice(0, colon).trim(), line.slice(colon + 1).trim()]];
    }),
  );
}

export function parseCustomBody(raw?: string): Record<string, unknown> {
  return raw?.trim() ? parseObject(raw.trim()) : {};
}

export function validateCustomHeaders(raw?: string): string | null {
  try {
    parseCustomHeaders(raw);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

export function validateCustomBody(raw?: string): string | null {
  try {
    parseCustomBody(raw);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

function readCustomField<T>(
  channel: Channel,
  field: "customHeaders" | "customBody",
  parse: (raw?: string) => Record<string, T>,
): Record<string, T> {
  if (!channel.spoofPreset || channel.spoofPreset === "none") return {};
  try {
    return parse(channel[field]);
  } catch {
    return {};
  }
}

export function getSpoofHeaders(
  channel: Channel,
  sessionId?: string,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (channel.spoofPreset === "antigravity") {
    Object.assign(headers, {
      "User-Agent": "antigravity/1.19.6 linux/amd64",
      "x-client-name": "antigravity",
    });
    if (channel.type === "google") {
      headers["x-goog-api-client"] = "gl-node/20.18.0";
    }
    if (sessionId) headers["x-session-id"] = sessionId;
  } else if (channel.spoofPreset === "claude-code") {
    Object.assign(headers, {
      "User-Agent": "claude-cli/2.1.76 (external, cli)",
      "x-app": "cli",
      "anthropic-beta":
        "claude-code-20250219,prompt-caching-2024-07-31,interleaved-thinking-2025-05-14",
      "x-stainless-lang": "js",
      "x-stainless-package-version": "0.55.1",
      "x-stainless-os": "Windows",
      "x-stainless-runtime": "node",
      "x-stainless-runtime-version": "v22.14.0",
    });
  }
  if (
    !headers["anthropic-beta"] &&
    isPromptCacheEnabled(channel) &&
    channel.type === "anthropic"
  ) {
    headers["anthropic-beta"] = "prompt-caching-2024-07-31";
  }
  for (const [key, value] of Object.entries(
    readCustomField(channel, "customHeaders", parseCustomHeaders),
  )) {
    for (const existing of Object.keys(headers)) {
      if (existing.toLowerCase() === key.toLowerCase())
        delete headers[existing];
    }
    headers[key] = value;
  }
  return headers;
}

export function applyOpenAISpoofPayload<T extends object>(
  payload: T,
  channel: Channel,
  sessionId?: string,
) {
  const result = { ...payload } as T & { prompt_cache_key?: string };
  if (
    isPromptCacheEnabled(channel) &&
    sessionId &&
    result.prompt_cache_key === undefined
  ) {
    result.prompt_cache_key = sessionId;
  }
  const { stream, ...customBody } = readCustomField(
    channel,
    "customBody",
    parseCustomBody,
  );
  return Object.assign(result, customBody);
}

export function applyGoogleSpoofPayload<T extends object>(
  payload: T,
  systemTexts: string[],
  channel: Channel,
) {
  systemTexts = systemTexts.filter((text) => text.trim());
  return {
    ...payload,
    ...(systemTexts.length > 0 && {
      systemInstruction: { parts: systemTexts.map((text) => ({ text })) },
    }),
    ...readCustomField(channel, "customBody", parseCustomBody),
  };
}

type CacheBlock = {
  type: string;
  text?: string;
  cache_control?: { type: "ephemeral" };
};
type AnthropicPayload = {
  messages: { content: string | CacheBlock[] }[];
  metadata?: object & { user_id?: string };
};

export function applyAnthropicSpoofPayload<T extends AnthropicPayload>(
  payload: T,
  systemTexts: string[],
  channel: Channel,
  sessionId?: string,
) {
  const system: CacheBlock[] = systemTexts
    .filter((text) => text.trim())
    .map((text) => ({
      type: "text",
      text,
    }));
  const prefix = "You are Claude Code, Anthropic's official CLI for Claude.";
  if (channel.spoofPreset === "claude-code" && !systemTexts.includes(prefix)) {
    system.unshift({ type: "text", text: prefix });
  }
  const result = {
    ...payload,
    ...(system.length > 0 && { system }),
    messages: payload.messages.map((message) => ({ ...message })),
  };
  if (isPromptCacheEnabled(channel)) {
    const cache_control = { type: "ephemeral" as const };
    if (system.length) system[system.length - 1].cache_control = cache_control;
    const last = result.messages[result.messages.length - 1];
    if (last) {
      last.content =
        typeof last.content === "string"
          ? [{ type: "text", text: last.content, cache_control }]
          : last.content.map((block, i, blocks) =>
              i === blocks.length - 1 ? { ...block, cache_control } : block,
            );
    }
  }
  if (
    sessionId &&
    result.metadata?.user_id === undefined &&
    (channel.spoofPreset === "claude-code" || isPromptCacheEnabled(channel))
  ) {
    result.metadata = {
      ...result.metadata,
      user_id:
        channel.spoofPreset === "claude-code"
          ? formatClaudeCodeUserId(sessionId)
          : sessionId,
    };
  }
  const { stream, ...customBody } = readCustomField(
    channel,
    "customBody",
    parseCustomBody,
  );
  return Object.assign(result, customBody);
}
