/**
 * @jest-environment node
 */
import { jest } from "@jest/globals";
import {
  isChatImageModel,
  isImageApiModel,
  getModelQualities,
  getModelSizes,
} from "../app/utils";

const PNG = "iVBORw0KGgo=";
const CACHED = "/api/cache/generated.png";

async function load() {
  // generated images go to the service worker cache
  Object.assign(globalThis, { window: { _SW_ENABLED: true } });
  globalThis.fetch = jest.fn<typeof fetch>(async () =>
    Response.json({ code: 0, data: CACHED }),
  );
  // the app loads the store first, entering at utils/chat hits an import cycle
  await import("../app/store");
  const { imagePayload, ChatGPTApi } = await import(
    "../app/client/platforms/openai"
  );
  const { GeminiProApi } = await import("../app/client/platforms/google");
  return { imagePayload, openai: new ChatGPTApi(), gemini: new GeminiProApi() };
}

test("sorts image models by the API that serves them", () => {
  for (const m of [
    "dall-e-2",
    "dall-e-3",
    "gpt-image-1",
    "gpt-image-2",
    "imagen-4.0-generate-001",
    "flux-1.1-pro",
  ]) {
    expect([m, isImageApiModel(m), isChatImageModel(m)]).toEqual([
      m,
      true,
      false,
    ]);
  }
  for (const m of ["gemini-2.5-flash-image", "gemini-3-pro-image-preview"]) {
    expect([m, isImageApiModel(m), isChatImageModel(m)]).toEqual([
      m,
      false,
      true,
    ]);
  }
  for (const m of ["gpt-4o", "gemini-3.5-flash", "gemini-4-argon"]) {
    expect([m, isImageApiModel(m), isChatImageModel(m)]).toEqual([
      m,
      false,
      false,
    ]);
  }
});

test("images payload sends only the options each model accepts", async () => {
  const { imagePayload } = await load();
  // saved settings from a dall-e-3 chat
  const config = {
    size: "1792x1024",
    quality: "hd",
    style: "natural",
  } as const;

  expect(imagePayload("dall-e-3", "a cat", config)).toEqual({
    model: "dall-e-3",
    prompt: "a cat",
    n: 1,
    size: "1792x1024",
    quality: "hd",
    style: "natural",
    response_format: "b64_json",
  });
  // gpt-image rejects response_format and dall-e sizes/qualities
  expect(imagePayload("gpt-image-1", "a cat", config)).toEqual({
    model: "gpt-image-1",
    prompt: "a cat",
    n: 1,
    size: "auto",
    quality: "auto",
  });
  expect(
    imagePayload("gpt-image-1", "a cat", {
      size: "1536x1024",
      quality: "high",
    }),
  ).toMatchObject({ size: "1536x1024", quality: "high" });
  expect(imagePayload("dall-e-2", "a cat", config)).toEqual({
    model: "dall-e-2",
    prompt: "a cat",
    n: 1,
    size: "1024x1024",
    response_format: "b64_json",
  });
  expect(imagePayload("flux-1.1-pro", "a cat", config)).toEqual({
    model: "flux-1.1-pro",
    prompt: "a cat",
    n: 1,
    response_format: "b64_json",
  });
  expect(getModelSizes("gpt-4o")).toEqual([]);
  expect(getModelQualities("gpt-4o")).toEqual([]);
});

test("images endpoint replies become cached image parts", async () => {
  const { openai } = await load();
  expect(await openai.extractMessage({ data: [{ b64_json: PNG }] })).toEqual([
    { type: "image_url", image_url: { url: CACHED } },
  ]);
  expect(
    await openai.extractMessage({
      data: [{ url: "https://img.example/a.png" }],
    }),
  ).toEqual([
    { type: "image_url", image_url: { url: "https://img.example/a.png" } },
  ]);
});

test("chat replies with images become text and cached image parts", async () => {
  const { openai } = await load();
  // relays like new-api put the image in the text as a markdown data url
  expect(
    await openai.extractMessage({
      choices: [
        {
          message: {
            content: `Here you go\n\n![image](data:image/png;base64,${PNG})`,
          },
        },
      ],
    }),
  ).toEqual([
    { type: "text", text: "Here you go" },
    { type: "image_url", image_url: { url: CACHED } },
  ]);
  // openrouter puts it in message.images
  expect(
    await openai.extractMessage({
      choices: [
        {
          message: {
            content: "",
            images: [
              {
                type: "image_url",
                image_url: { url: `data:image/png;base64,${PNG}` },
              },
            ],
          },
        },
      ],
    }),
  ).toEqual([{ type: "image_url", image_url: { url: CACHED } }]);
  // array content alongside message.images should not crash
  expect(
    await openai.extractMessage({
      choices: [
        {
          message: {
            content: [{ type: "text", text: "Done" }],
            images: [
              {
                type: "image_url",
                image_url: { url: `data:image/png;base64,${PNG}` },
              },
            ],
          },
        },
      ],
    }),
  ).toEqual([
    { type: "text", text: "Done" },
    { type: "image_url", image_url: { url: CACHED } },
  ]);
  // plain replies are unchanged
  expect(
    await openai.extractMessage({
      choices: [{ message: { content: "  hello  " } }],
    }),
  ).toBe("  hello  ");
});

test("gemini image replies keep text and final images, not drafts", async () => {
  const { gemini } = await load();
  const draft = {
    inlineData: { mimeType: "image/png", data: PNG },
    thought: true,
  };
  const image = { inlineData: { mimeType: "image/png", data: PNG } };
  expect(
    await gemini.extractMessage({
      candidates: [{ content: { parts: [draft, { text: "A cat" }, image] } }],
    }),
  ).toEqual([
    { type: "text", text: "A cat" },
    { type: "image_url", image_url: { url: CACHED } },
  ]);
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  expect(
    await gemini.extractMessage({
      candidates: [{ content: { parts: [{ text: "hi" }] } }],
    }),
  ).toBe("hi");
});
