import { Azure, DEFAULT_MODELS, ServiceProvider } from "../constant";
import { Channel, normalizeChannels, useAppConfig } from "../store/config";
import { getClientConfig } from "../config/client";
import { getSpoofHeaders } from "./channel-spoof";

// channel models are registered as custom models whose provider is the channel name
export function findChannel(providerName?: string) {
  return useAppConfig.getState().channels.find((c) => c.name === providerName);
}

export function channelCustomModels(channels: Channel[]) {
  return normalizeChannels(channels)
    .flatMap((c) => c.models.map((m) => `+${m}@${c.name}`))
    .join(",");
}

// the model table orders custom providers by when it first saw them, so put
// the channel models back in channel order; other models keep their places
export function sortChannelModels<
  T extends { name: string; provider?: { providerName: string } },
>(models: T[], channels: Channel[]) {
  const rank = new Map(
    normalizeChannels(channels)
      .flatMap((c) => c.models.map((m) => `${m}@${c.name}`))
      .map((key, i) => [key, i]),
  );
  const rankOf = (m: T) => rank.get(`${m.name}@${m.provider?.providerName}`);
  const ordered = models
    .filter((m) => rankOf(m) !== undefined)
    .sort((a, b) => rankOf(a)! - rankOf(b)!);
  let next = 0;
  return models.map((m) => (rankOf(m) === undefined ? m : ordered[next++]));
}

// returns an error kind, or "" if the name can be used
export function validateChannelName(
  name: string,
  channels: Channel[],
): "" | "empty" | "chars" | "duplicate" {
  const lower = name.toLowerCase();
  if (!name) return "empty";
  if (/[@,=]/.test(name)) return "chars";
  const builtin = DEFAULT_MODELS.flatMap((m) => [
    m.provider.id,
    m.provider.providerName,
  ]).concat(Object.values(ServiceProvider));
  if (
    builtin.some((p) => p.toLowerCase() === lower) ||
    channels.some((c) => c.name.toLowerCase() === lower)
  ) {
    return "duplicate";
  }
  return "";
}

export const AZURE_DEFAULT_API_VERSION = "2024-10-21";

// base url without trailing "/" or "/v1", like the openai endpoint setting.
// azure's "/openai" prefix goes in the base url, not the path:
// next.config.mjs rewrites /api/proxy/openai/* to api.openai.com
function channelBaseUrl(channel: Channel) {
  const url = channel.url.trim().replace(/\/+$/, "").replace(/\/v1$/, "");
  return channel.type === "azure"
    ? url.replace(/\/openai$/, "") + "/openai"
    : url;
}

export function azureChannelPath(channel: Channel, deployment: string) {
  const version = channel.apiVersion?.trim() || AZURE_DEFAULT_API_VERSION;
  return Azure.ChatPath(deployment, version);
}

// the web app goes through the site proxy to avoid CORS, except for
// local servers by default: the proxy runs on the host (e.g. vercel), where
// 127.0.0.1 is not the user's machine, so the browser calls them directly
const LOCAL_URL = /^https?:\/\/(localhost|127(\.\d+){3}|\[::1\])(:\d+)?(\/|$)/i;

export function channelUsesProxy(channel: Channel) {
  return channel.useProxy ?? !LOCAL_URL.test(channelBaseUrl(channel));
}

export function channelPath(channel: Channel, path: string) {
  return getClientConfig()?.isApp || !channelUsesProxy(channel)
    ? `${channelBaseUrl(channel)}/${path}`
    : `/api/proxy/${path}`;
}

export function channelHeaders(
  channel: Channel,
  options?: { sessionId?: string },
): Record<string, string> {
  const key = channel.apiKey.trim();
  const auth: Record<string, string> = {
    openai: { Authorization: `Bearer ${key}` },
    azure: { "api-key": key },
    anthropic: { "x-api-key": key, "anthropic-version": "2023-06-01" },
    google: { "x-goog-api-key": key },
  }[channel.type ?? "openai"];
  const spoofHeaders = getSpoofHeaders(channel, options?.sessionId);
  const extraHeaders =
    !getClientConfig()?.isApp &&
    channelUsesProxy(channel) &&
    Object.keys(spoofHeaders).length > 0
      ? { "X-Proxy-Headers": JSON.stringify(spoofHeaders) }
      : spoofHeaders;
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    ...auth,
    "X-Base-URL": channelBaseUrl(channel),
    ...extraHeaders,
  };
}
