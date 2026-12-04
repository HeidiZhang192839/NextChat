/** @jest-environment node */
import { jest } from "@jest/globals";
import { NextRequest } from "next/server";
import "../app/store";
import type { Channel } from "../app/store/config";
import {
  applyAnthropicSpoofPayload,
  applyGoogleSpoofPayload,
  applyOpenAISpoofPayload,
  getSpoofHeaders,
  formatClaudeCodeUserId,
  shouldDisableStream,
  isPromptCacheEnabled,
  parseCustomBody,
  parseCustomHeaders,
  validateCustomBody,
  validateCustomHeaders,
} from "../app/utils/channel-spoof";
import { channelHeaders } from "../app/utils/channel";
import { handle } from "../app/api/proxy";

const channel = (overrides: Partial<Channel> = {}): Channel => ({
  id: "test",
  name: "Test",
  url: "https://relay.test",
  apiKey: "key",
  models: [],
  ...overrides,
});

describe("channel spoof parsing", () => {
  test("parses JSON scalar headers and ignores complex values", () => {
    expect(
      parseCustomHeaders(
        ' {"A":"a", "B":2, "C":false, "D":null, "E":[], "F":{}} ',
      ),
    ).toEqual({ A: "a", B: "2", C: "false" });
  });

  test("parses lines, comments, empty values and colons in values", () => {
    expect(
      parseCustomHeaders(
        "\n # comment\r\nX-Test: yes\nURL: https://a.test:80\nEmpty:\nignored",
      ),
    ).toEqual({ "X-Test": "yes", URL: "https://a.test:80", Empty: "" });
    expect(parseCustomHeaders()).toEqual({});
    expect(parseCustomHeaders("  ")).toEqual({});
  });

  test("body must be a JSON object; validation only rejects invalid JSON objects", () => {
    expect(parseCustomBody()).toEqual({});
    expect(parseCustomBody(' {"nested":{"a":1},"stream":false} ')).toEqual({
      nested: { a: 1 },
      stream: false,
    });
    for (const raw of ["{", "[]", "null", '"string"', "1"]) {
      expect(() => parseCustomBody(raw)).toThrow();
      expect(validateCustomBody(raw)).not.toBeNull();
    }
    expect(validateCustomHeaders("{")).not.toBeNull();
    expect(validateCustomHeaders("# comment\nnon-header line")).toBeNull();
    expect(validateCustomHeaders('{"X":true}')).toBeNull();
    expect(validateCustomBody("{}")).toBeNull();
    expect(validateCustomBody()).toBeNull();
    expect(validateCustomHeaders()).toBeNull();
  });
});

describe("presets and channel headers", () => {
  test("legacy channels retain cache and header defaults", () => {
    expect(isPromptCacheEnabled()).toBe(false);
    expect(isPromptCacheEnabled(channel())).toBe(false);
    expect(getSpoofHeaders(channel())).toEqual({});
    expect(channelHeaders(channel())).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: "Bearer key",
      "X-Base-URL": "https://relay.test",
    });
    for (const spoofPreset of [
      "antigravity",
      "claude-code",
      "custom",
    ] as const) {
      expect(isPromptCacheEnabled(channel({ spoofPreset }))).toBe(true);
      expect(
        isPromptCacheEnabled(
          channel({ spoofPreset, enablePromptCache: false }),
        ),
      ).toBe(false);
    }
    expect(isPromptCacheEnabled(channel({ spoofPreset: "none" }))).toBe(false);
    expect(isPromptCacheEnabled(channel({ enablePromptCache: true }))).toBe(
      true,
    );
  });

  test("Antigravity uses the requested identity and optional session", () => {
    expect(
      getSpoofHeaders(channel({ spoofPreset: "antigravity" }), "session"),
    ).toEqual({
      "User-Agent": "antigravity/1.19.6 linux/amd64",
      "x-client-name": "antigravity",
      "x-session-id": "session",
    });
    expect(
      getSpoofHeaders(channel({ spoofPreset: "antigravity" })),
    ).not.toHaveProperty("x-goog-api-client");
    expect(
      getSpoofHeaders(channel({ spoofPreset: "antigravity", type: "google" })),
    ).toHaveProperty("x-goog-api-client");
    expect(
      getSpoofHeaders(channel({ spoofPreset: "antigravity", type: "openai" })),
    ).not.toHaveProperty("x-goog-api-client");
  });

  test("Claude Code identity is complete", () => {
    expect(getSpoofHeaders(channel({ spoofPreset: "claude-code" }))).toEqual({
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
  });

  test("Antigravity on Anthropic advertises caching unless explicitly disabled", () => {
    const c = channel({ spoofPreset: "antigravity", type: "anthropic" });
    expect(getSpoofHeaders(c)).toMatchObject({
      "User-Agent": "antigravity/1.19.6 linux/amd64",
      "anthropic-beta": "prompt-caching-2024-07-31",
    });
    expect(
      getSpoofHeaders({ ...c, enablePromptCache: false }),
    ).not.toHaveProperty("anthropic-beta");
    expect(
      getSpoofHeaders({ ...c, customHeaders: '{"Anthropic-Beta":"override"}' }),
    ).toHaveProperty("Anthropic-Beta", "override");
  });

  test("custom/none only advertise caching on enabled Anthropic channels", () => {
    for (const spoofPreset of ["custom", "none"] as const) {
      expect(
        getSpoofHeaders(
          channel({ spoofPreset, enablePromptCache: true, type: "anthropic" }),
        ),
      ).toEqual({ "anthropic-beta": "prompt-caching-2024-07-31" });
      expect(
        getSpoofHeaders(
          channel({ spoofPreset, enablePromptCache: false, type: "anthropic" }),
        ),
      ).toEqual({});
      expect(getSpoofHeaders(channel({ spoofPreset, type: "google" }))).toEqual(
        {},
      );
    }
  });

  test("custom headers replace preset headers regardless of case and preserve input case", () => {
    const headers = getSpoofHeaders(
      channel({
        spoofPreset: "claude-code",
        customHeaders: "user-AGENT: custom\nX-APP: desktop\nx-app: last",
      }),
    );
    expect(headers["user-AGENT"]).toBe("custom");
    expect(headers["x-app"]).toBe("last");
    expect(headers).not.toHaveProperty("User-Agent");
    expect(headers).not.toHaveProperty("X-APP");
    expect(
      getSpoofHeaders(
        channel({
          spoofPreset: "antigravity",
          customHeaders: '{"USER-AGENT":"json"}',
        }),
      ),
    ).toHaveProperty("USER-AGENT", "json");
  });

  test("web proxy encodes headers, while direct and desktop requests merge them", () => {
    const c = channel({ spoofPreset: "antigravity", useProxy: true });
    const headers = channelHeaders(c, { sessionId: "s" });
    expect(JSON.parse(headers["X-Proxy-Headers"])).toEqual(
      getSpoofHeaders(c, "s"),
    );
    expect(headers).not.toHaveProperty("User-Agent");
    expect(channelHeaders({ ...c, useProxy: false })).toHaveProperty(
      "User-Agent",
    );
    expect(
      channelHeaders({
        ...c,
        url: "http://localhost:8000",
        useProxy: undefined,
      }),
    ).not.toHaveProperty("X-Proxy-Headers");
    const previous = process.env.BUILD_APP;
    try {
      process.env.BUILD_APP = "1";
      expect(channelHeaders(c)).toHaveProperty("User-Agent");
      expect(channelHeaders(c)).not.toHaveProperty("X-Proxy-Headers");
    } finally {
      if (previous === undefined) delete process.env.BUILD_APP;
      else process.env.BUILD_APP = previous;
    }
  });
});

describe("payload helpers", () => {
  test("Claude Code user IDs are deterministic and conform to the CLI format", () => {
    for (const sessionId of ["s", "", "\u4f1a\u8bdd-123", "a".repeat(1000)]) {
      const id = formatClaudeCodeUserId(sessionId);
      expect(id).toMatch(
        /^user_[0-9a-f]{64}_account__session_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(formatClaudeCodeUserId(sessionId)).toBe(id);
    }
    expect(formatClaudeCodeUserId("s")).not.toBe(
      formatClaudeCodeUserId("other"),
    );
  });

  test("only Antigravity disables streaming", () => {
    expect(shouldDisableStream()).toBe(false);
    for (const spoofPreset of [
      undefined,
      "none",
      "custom",
      "claude-code",
      "antigravity",
    ] as const) {
      expect(shouldDisableStream(channel({ spoofPreset }))).toBe(
        spoofPreset === "antigravity",
      );
    }
  });

  test.each([true, false])(
    "custom body cannot override stream=%s",
    (stream) => {
      const c = channel({
        spoofPreset: "custom",
        enablePromptCache: false,
        customBody: JSON.stringify({ stream: !stream, extra: "kept" }),
      });
      expect(applyOpenAISpoofPayload({ stream }, c)).toEqual({
        stream,
        extra: "kept",
      });
      expect(
        applyAnthropicSpoofPayload({ messages: [], stream }, [], c),
      ).toEqual({ messages: [], stream, extra: "kept" });
      expect(applyOpenAISpoofPayload({}, c)).not.toHaveProperty("stream");
      expect(
        applyAnthropicSpoofPayload({ messages: [] }, [], c),
      ).not.toHaveProperty("stream");
    },
  );

  test("OpenAI caches by session, preserves explicit keys, and applies body last", () => {
    const c = channel({ enablePromptCache: true });
    expect(applyOpenAISpoofPayload({}, c, "s")).toEqual({
      prompt_cache_key: "s",
    });
    expect(
      applyOpenAISpoofPayload({ prompt_cache_key: "existing" }, c, "s")
        .prompt_cache_key,
    ).toBe("existing");
    expect(applyOpenAISpoofPayload({}, c)).toEqual({});
    expect(applyOpenAISpoofPayload({}, channel(), "s")).toEqual({});
    expect(
      applyOpenAISpoofPayload(
        { nested: { old: true } },
        {
          ...c,
          spoofPreset: "custom",
          customBody: '{"prompt_cache_key":"override","nested":{"new":true}}',
        },
        "s",
      ),
    ).toEqual({ prompt_cache_key: "override", nested: { new: true } });
  });

  test("Google puts system texts at the top level and merges body overrides", () => {
    const contents = [{ role: "user", parts: [{ text: "hello" }] }];
    expect(
      applyGoogleSpoofPayload(
        { contents },
        ["first", "second"],
        channel({
          spoofPreset: "custom",
          customBody: '{"generationConfig":{"temperature":0}}',
        }),
      ),
    ).toEqual({
      contents,
      systemInstruction: { parts: [{ text: "first" }, { text: "second" }] },
      generationConfig: { temperature: 0 },
    });
    expect(
      applyGoogleSpoofPayload({ contents }, [], channel()),
    ).not.toHaveProperty("systemInstruction");
    expect(
      applyGoogleSpoofPayload(
        {},
        ["system"],
        channel({
          spoofPreset: "custom",
          customBody: '{"systemInstruction":{"parts":[]}}',
        }),
      ),
    ).toEqual({ systemInstruction: { parts: [] } });
  });

  test("Anthropic inserts CLI prefix, caches system and last content, and sets metadata", () => {
    const payload = {
      messages: [{ content: "hello" }],
      metadata: { other: "value" },
    };
    const result = applyAnthropicSpoofPayload(
      payload,
      ["system"],
      channel({ spoofPreset: "claude-code" }),
      "s",
    );
    expect(result.system).toEqual([
      {
        type: "text",
        text: "You are Claude Code, Anthropic's official CLI for Claude.",
      },
      { type: "text", text: "system", cache_control: { type: "ephemeral" } },
    ]);
    expect(result.messages[0].content).toEqual([
      { type: "text", text: "hello", cache_control: { type: "ephemeral" } },
    ]);
    expect(result.metadata).toEqual({
      other: "value",
      user_id: formatClaudeCodeUserId("s"),
    });
    expect(payload).toEqual({
      messages: [{ content: "hello" }],
      metadata: { other: "value" },
    });
  });

  test("Anthropic preserves existing user identity and only caches the final block", () => {
    const payload = {
      messages: [
        { content: "first" },
        { content: [{ type: "text", text: "a" }, { type: "image" }] },
      ],
      metadata: { user_id: "existing" },
    };
    const c = channel({ spoofPreset: "claude-code" });
    const prefix = "You are Claude Code, Anthropic's official CLI for Claude.";
    const result = applyAnthropicSpoofPayload(payload, [prefix], c, "s");
    expect(result.system).toHaveLength(1);
    expect(result.metadata.user_id).toBe("existing");
    expect(result.messages).toEqual([
      { content: "first" },
      {
        content: [
          { type: "text", text: "a" },
          { type: "image", cache_control: { type: "ephemeral" } },
        ],
      },
    ]);
    expect(payload.messages[1].content).toEqual([
      { type: "text", text: "a" },
      { type: "image" },
    ]);
  });

  test("Anthropic handles empty inputs, disabled caching and final body overrides", () => {
    expect(
      applyAnthropicSpoofPayload(
        { messages: [] },
        [],
        channel({ enablePromptCache: true }),
      ),
    ).toEqual({ messages: [] });
    expect(
      applyAnthropicSpoofPayload(
        { messages: [{ content: "hi" }] },
        ["sys"],
        channel({ spoofPreset: "claude-code", enablePromptCache: false }),
        "s",
      ),
    ).toEqual({
      messages: [{ content: "hi" }],
      metadata: { user_id: formatClaudeCodeUserId("s") },
      system: [
        {
          type: "text",
          text: "You are Claude Code, Anthropic's official CLI for Claude.",
        },
        { type: "text", text: "sys" },
      ],
    });
    expect(
      applyAnthropicSpoofPayload(
        { messages: [] },
        ["sys"],
        channel({
          spoofPreset: "custom",
          customBody: '{"system":[],"metadata":{"user_id":"custom"}}',
          enablePromptCache: true,
        }),
        "s",
      ),
    ).toEqual({ messages: [], system: [], metadata: { user_id: "custom" } });
  });

  test("system texts omit blank entries without trimming meaningful text", () => {
    const texts = ["", " \t\n", "  keep spacing  ", "", "last", "  "];
    const c = channel({ spoofPreset: "custom" });
    expect(applyGoogleSpoofPayload({}, texts, c)).toEqual({
      systemInstruction: {
        parts: [{ text: "  keep spacing  " }, { text: "last" }],
      },
    });
    expect(applyAnthropicSpoofPayload({ messages: [] }, texts, c)).toEqual({
      messages: [],
      system: [
        { type: "text", text: "  keep spacing  " },
        { type: "text", text: "last", cache_control: { type: "ephemeral" } },
      ],
    });
    expect(texts).toEqual(["", " \t\n", "  keep spacing  ", "", "last", "  "]);
    for (const systemTexts of [[], ["", " \n\t"]]) {
      expect(applyGoogleSpoofPayload({}, systemTexts, c)).not.toHaveProperty(
        "systemInstruction",
      );
      expect(
        applyAnthropicSpoofPayload({ messages: [] }, systemTexts, c),
      ).not.toHaveProperty("system");
    }
    expect(
      applyAnthropicSpoofPayload(
        { messages: [] },
        ["", " "],
        channel({ spoofPreset: "claude-code" }),
      ).system,
    ).toEqual([
      {
        type: "text",
        text: "You are Claude Code, Anthropic's official CLI for Claude.",
        cache_control: { type: "ephemeral" },
      },
    ]);
  });

  test.each(["none", undefined] as const)(
    "hidden custom fields are ignored for preset %s",
    (spoofPreset) => {
      for (const custom of [
        {
          customHeaders: '{"User-Agent":"hidden"}',
          customBody: '{"extra":"hidden"}',
        },
        { customHeaders: "{", customBody: "{" },
      ]) {
        const c = channel({ spoofPreset, ...custom });
        expect(getSpoofHeaders(c)).toEqual({});
        expect(applyOpenAISpoofPayload({}, c, "s")).toEqual({});
        expect(applyGoogleSpoofPayload({}, [], c)).toEqual({});
        expect(
          applyAnthropicSpoofPayload({ messages: [] }, [], c, "s"),
        ).toEqual({ messages: [] });
        const caching = {
          ...c,
          enablePromptCache: true,
          type: "anthropic" as const,
        };
        expect(getSpoofHeaders(caching)).toEqual({
          "anthropic-beta": "prompt-caching-2024-07-31",
        });
        expect(applyOpenAISpoofPayload({}, caching, "s")).toEqual({
          prompt_cache_key: "s",
        });
        expect(
          applyAnthropicSpoofPayload({ messages: [] }, [], caching, "s"),
        ).toEqual({ messages: [], metadata: { user_id: "s" } });
      }
    },
  );

  test.each(["antigravity", "claude-code", "custom"] as const)(
    "invalid saved JSON falls back at runtime for %s while validation stays strict",
    (spoofPreset) => {
      const base = channel({ spoofPreset, type: "anthropic" });
      for (const customBody of ["{", "[]", "null"]) {
        const c = { ...base, customHeaders: "{", customBody };
        expect(validateCustomHeaders(c.customHeaders)).not.toBeNull();
        expect(validateCustomBody(c.customBody)).not.toBeNull();
        expect(getSpoofHeaders(c, "s")).toEqual(getSpoofHeaders(base, "s"));
        expect(applyOpenAISpoofPayload({}, c, "s")).toEqual(
          applyOpenAISpoofPayload({}, base, "s"),
        );
        expect(applyGoogleSpoofPayload({}, ["system"], c)).toEqual(
          applyGoogleSpoofPayload({}, ["system"], base),
        );
        expect(
          applyAnthropicSpoofPayload(
            { messages: [{ content: "hello" }] },
            ["system"],
            c,
            "s",
          ),
        ).toEqual(
          applyAnthropicSpoofPayload(
            { messages: [{ content: "hello" }] },
            ["system"],
            base,
            "s",
          ),
        );
      }
    },
  );
});

describe("site proxy header unpacking", () => {
  const fetchMock = jest.fn<typeof fetch>();
  const originalFetch = global.fetch;
  beforeEach(() => {
    global.fetch = fetchMock;
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("ok"));
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  test("forwards client identities and filters transport and browser headers", async () => {
    const blocked = [
      "Host",
      "Connection",
      "Content-Length",
      "Transfer-Encoding",
      "Origin",
      "Referer",
      "Cookie",
      "Keep-Alive",
      "TE",
      "Trailer",
      "Upgrade",
    ];
    const identity = {
      "User-Agent": "agy",
      "x-goog-api-client": "node",
      "x-stainless-lang": "js",
      "anthropic-beta": "cache",
      "x-app": "cli",
      "x-session-id": "s",
      "X-Number": 2,
    };
    const req = new NextRequest("https://site.test/api/proxy/v1/messages?q=1", {
      headers: {
        "X-Base-URL": "https://relay.test",
        "x-api-key": "key",
        "X-Proxy-Headers": JSON.stringify({
          ...identity,
          ...Object.fromEntries(blocked.map((k) => [k, "bad"])),
        }),
      },
    });
    expect(
      (await handle(req, { params: { path: ["v1", "messages"] } })).status,
    ).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://relay.test/v1/messages?q=1");
    const headers = init!.headers as Headers;
    for (const [key, value] of Object.entries(identity))
      expect(headers.get(key)).toBe(String(value));
    for (const key of blocked) expect(headers.has(key)).toBe(false);
    expect(headers.get("x-api-key")).toBe("key");
    expect(headers.has("x-proxy-headers")).toBe(false);
    expect(headers.has("x-base-url")).toBe(false);
  });

  test.each([undefined, "en-GB"])(
    "strips browser language and allows explicit override %s",
    async (override) => {
      const req = new NextRequest("https://site.test/api/proxy/v1/messages", {
        headers: {
          "X-Base-URL": "https://relay.test",
          "Accept-Language": "zh-CN,zh;q=0.9",
          "X-Proxy-Headers": JSON.stringify(
            override ? { "Accept-Language": override } : {},
          ),
        },
      });
      await handle(req, { params: { path: ["v1", "messages"] } });
      const headers = fetchMock.mock.calls[0][1]!.headers as Headers;
      expect(headers.get("accept-language")).toBe(override ?? null);
    },
  );

  test("invalid JSON returns 400 before fetching", async () => {
    const req = new NextRequest("https://site.test/api/proxy/v1/messages", {
      headers: { "X-Proxy-Headers": "{" },
    });
    expect(
      (await handle(req, { params: { path: ["v1", "messages"] } })).status,
    ).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("SSE request construction", () => {
  test.each(["stream", "streamWithThink"] as const)(
    "%s preserves custom tools and sends only the SSE Accept header",
    async (name) => {
      const chat = await import("../app/utils/chat");
      const originals = ["window", "document", "requestAnimationFrame"].map(
        (key) =>
          [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
      );
      const fetchMock = jest
        .fn<typeof fetch>()
        .mockImplementation(
          async () =>
            new Response("ok", { headers: { "content-type": "text/plain" } }),
        );
      Object.assign(globalThis, {
        window: {
          fetch: fetchMock,
          addEventListener() {},
          removeEventListener() {},
        },
        document: { hidden: false },
        requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
      });
      try {
        const customTools = [
          { type: "function", function: { name: "custom" } },
        ];
        const pluginTools = [
          { type: "function", function: { name: "plugin" } },
        ];
        for (const tools of [[], pluginTools]) {
          const headers = {
            Accept: "application/json",
            ACCEPT: "text/plain",
            accept: "*/*",
            "X-Test": "kept",
          };
          await new Promise<void>((resolve, reject) =>
            chat[name](
              "/chat",
              { messages: [], tools: customTools },
              headers,
              tools,
              {},
              new AbortController(),
              () => undefined as never,
              () => {},
              { onFinish: () => resolve(), onError: reject },
            ),
          );
          const init =
            fetchMock.mock.calls[fetchMock.mock.calls.length - 1][1]!;
          expect(JSON.parse(init.body as string).tools).toEqual(
            tools.length ? pluginTools : customTools,
          );
          expect(init.headers).toEqual({
            accept: "text/event-stream",
            "X-Test": "kept",
          });
          expect(headers.Accept).toBe("application/json");
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      } finally {
        for (const [key, descriptor] of originals) {
          if (descriptor) Object.defineProperty(globalThis, key, descriptor);
          else Reflect.deleteProperty(globalThis, key);
        }
      }
    },
  );
});
