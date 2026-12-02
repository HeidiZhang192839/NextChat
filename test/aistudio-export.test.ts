/** @jest-environment node */
import { unzipSync, strFromU8 } from "fflate";
import {
  buildAIStudioZip,
  toAIStudioDocument,
} from "../app/utils/aistudio-export";

const session = (overrides: Record<string, unknown> = {}) =>
  ({
    topic: "Demo:/chat",
    memoryPrompt: "Remember this",
    mask: {
      context: [{ role: "system", content: "Mask rules" }],
      modelConfig: {
        model: "google/gemini-2.5-pro",
        temperature: 0.7,
        top_p: 0.8,
      },
    },
    messages: [
      { role: "system", content: "Session rules", date: "2026-12-02T00:00:00Z" },
      { role: "user", content: "Hello", date: "2026-12-02T00:00:01Z" },
      {
        role: "assistant",
        content: "> internal\n>\n\nAnswer",
        date: "2026-12-02T00:00:02Z",
      },
    ],
    ...overrides,
  }) as any;

describe("AI Studio export", () => {
  test("converts settings, system instructions, messages, and thinking", () => {
    const doc = toAIStudioDocument(session());
    expect(doc.runSettings.model).toBe("models/gemini-2.5-pro");
    expect(doc.systemInstruction).toEqual({
      text: "Mask rules\n\nSession rules\n\nRemember this",
    });
    expect(doc.chunkedPrompt.chunks).toEqual([
      { text: "Hello", role: "user", createTime: "2026-12-02T00:00:01.000Z" },
      {
        text: "internal",
        role: "model",
        isThought: true,
        parts: [{ text: "internal", thought: true }],
        createTime: "2026-12-02T00:00:02.000Z",
      },
      {
        text: "Answer",
        role: "model",
        finishReason: "STOP",
        parts: [{ text: "Answer" }],
        createTime: "2026-12-02T00:00:02.000Z",
      },
    ]);
  });

  test("creates extensionless, deduplicated zip entries and skips empty chats", () => {
    const zip = buildAIStudioZip([
      session(),
      session(),
      session({ topic: "Empty", messages: [] }),
    ]);
    expect(zip).not.toBeNull();
    const files = unzipSync(zip!);
    expect(Object.keys(files).sort()).toEqual(["Demo__chat", "Demo__chat (2)"]);
    expect(JSON.parse(strFromU8(files["Demo__chat"]))).toHaveProperty(
      "chunkedPrompt.chunks",
    );
    expect(buildAIStudioZip([session({ messages: [] })])).toBeNull();
  });

  test("falls back to default model for non-Gemini and formats multimodal placeholders", () => {
    const doc = toAIStudioDocument(
      session({
        mask: { modelConfig: { model: "gpt-4o" } },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "See " },
              { type: "image_url", image_url: { url: "x", description: "cat" } },
              { type: "file", file: { filename: "a.pdf" } },
            ],
            date: "invalid-date",
          },
        ],
      }),
    );
    expect(doc.runSettings.model).toBe("models/gemini-4-hydrogen");
    expect(doc.chunkedPrompt.chunks).toEqual([
      { text: "See [图片: cat][文件: a.pdf]", role: "user" },
    ]);
  });

  test("preserves non-system mask context and omits disabled memory prompts", () => {
    const doc = toAIStudioDocument(
      session({
        memoryPrompt: "Disabled memory",
        mask: {
          context: [
            { role: "system", content: "Mask rules" },
            { role: "user", content: "Example Q", date: "2026-12-01T00:00:00Z" },
            {
              role: "assistant",
              content: "Example A",
              date: "2026-12-01T00:00:01Z",
            },
          ],
          modelConfig: {
            model: "gemini-2.5-pro",
            sendMemory: false,
          },
        },
        messages: [
          { role: "user", content: "Real Q", date: "2026-12-02T00:00:01Z" },
        ],
      }),
    );
    expect(doc.systemInstruction).toEqual({ text: "Mask rules" });
    expect(doc.chunkedPrompt.chunks).toEqual([
      {
        text: "Example Q",
        role: "user",
        createTime: "2026-12-01T00:00:00.000Z",
      },
      {
        text: "Example A",
        role: "model",
        finishReason: "STOP",
        parts: [{ text: "Example A" }],
        createTime: "2026-12-01T00:00:01.000Z",
      },
      {
        text: "Real Q",
        role: "user",
        createTime: "2026-12-02T00:00:01.000Z",
      },
    ]);
  });
});
