import { strToU8, zipSync } from "fflate";
import type { RequestMessage } from "../client/api";
import type { ChatSession } from "../store/chat";

type AIStudioChunk = {
  text: string;
  role: "user" | "model";
  createTime?: string;
  isThought?: true;
  finishReason?: "STOP";
  parts?: { text: string; thought?: true }[];
};

function extractText(content: RequestMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .map((part) => {
      switch (part.type) {
        case "text":
          return part.text ?? "";
        case "image_url":
          return part.image_url?.description
            ? `[图片: ${part.image_url.description}]`
            : "[图片]";
        case "file":
          return part.file?.filename
            ? `[文件: ${part.file.filename}]`
            : "[文件]";
      }
    })
    .join("");
}

function splitThinking(text: string) {
  if (!text.startsWith("> ")) return { thoughtText: "", replyText: text };
  const lines = text.split(/\r?\n/);
  let end = 0;
  while (end < lines.length) {
    if (lines[end].startsWith("> ") || lines[end] === ">") {
      end++;
    } else if (lines[end] === "" && lines[end + 1]?.startsWith(">")) {
      // streamWithThink separates quoted thinking paragraphs with blank lines.
      end++;
    } else {
      break;
    }
  }
  return {
    thoughtText: lines
      .slice(0, end)
      .map((line) => (line === ">" ? "" : line.replace(/^> /, "")))
      .join("\n")
      .trim(),
    replyText: lines.slice(end).join("\n").trim(),
  };
}

export function toAIStudioDocument(session: ChatSession) {
  const config = session.mask?.modelConfig;
  const model = config?.model;
  const maskContext = session.mask?.context ?? [];
  const clearContextIndex = session.clearContextIndex ?? -1;
  const includeMemory =
    config?.sendMemory !== false &&
    Boolean(session.memoryPrompt?.trim()) &&
    (session.lastSummarizeIndex === undefined ||
      session.lastSummarizeIndex > clearContextIndex);
  const systemText = [...maskContext, ...session.messages]
    .filter((message) => message.role === "system")
    .map((message) => extractText(message.content))
    .concat(includeMemory ? session.memoryPrompt : "")
    .filter((text) => text.trim().length > 0)
    .join("\n\n");
  const chunks: AIStudioChunk[] = [];

  for (const message of [...maskContext, ...session.messages]) {
    if (message.role === "system" || message.isError === true) continue;
    const text = extractText(message.content);
    const date = new Date(message.date);
    const time = Number.isNaN(date.getTime())
      ? {}
      : { createTime: date.toISOString() };
    if (message.role === "user") {
      if (text.trim()) chunks.push({ text, role: "user", ...time });
    } else if (message.role === "assistant") {
      const { thoughtText, replyText } = splitThinking(text);
      if (thoughtText.trim()) {
        chunks.push({
          text: thoughtText,
          role: "model",
          isThought: true,
          parts: [{ text: thoughtText, thought: true }],
          ...time,
        });
      }
      if (replyText.trim()) {
        chunks.push({
          text: replyText,
          role: "model",
          finishReason: "STOP",
          parts: [{ text: replyText }],
          ...time,
        });
      }
    }
  }

  return {
    runSettings: {
      temperature: config?.temperature ?? 1.0,
      model: model?.toLowerCase().includes("gemini")
        ? `models/${model.split("/").pop()}`
        : "models/gemini-4-hydrogen",
      topP: config?.top_p ?? 0.95,
      topK: 64,
      maxOutputTokens: 65536,
      safetySettings: [
        "HARM_CATEGORY_HARASSMENT",
        "HARM_CATEGORY_HATE_SPEECH",
        "HARM_CATEGORY_SEXUALLY_EXPLICIT",
        "HARM_CATEGORY_DANGEROUS_CONTENT",
      ].map((category) => ({ category, threshold: "OFF" })),
      enableCodeExecution: false,
      enableSearchAsATool: false,
      enableBrowseAsATool: false,
      thinkingBudget: -1,
      thinkingLevel: "THINKING_HIGH",
      enableImageSearch: false,
      enableGoogleMaps: false,
      enableAgentThinkingSummariesControl: false,
      enableAgentVisualizationControl: false,
      enableAgentCollaborativePlanningControl: false,
      enableWordTimestamps: false,
      enableSpeakerDiarization: false,
      enablePolishedTranscript: false,
    },
    systemInstruction: systemText ? { text: systemText } : {},
    chunkedPrompt: {
      chunks,
      pendingInputs: [{ text: "", role: "user" }],
    },
  };
}

export function buildAIStudioZip(sessions: ChatSession[]): Uint8Array | null {
  const files: Record<string, Uint8Array> = Object.create(null);
  let countFiles = 0;
  for (const session of sessions) {
    if (session.messages.length === 0) continue;
    const doc = toAIStudioDocument(session);
    if (doc.chunkedPrompt.chunks.length === 0) continue;
    const base =
      (typeof session.topic === "string" ? session.topic : "")
        .replace(/[/\\:*?"<>|\r\n]/g, "_")
        .trim()
        .slice(0, 100) || "Untitled";
    let name = base;
    let count = 2;
    while (Object.hasOwn(files, name)) {
      const suffix = ` (${count++})`;
      name = base.slice(0, 100 - suffix.length) + suffix;
    }
    files[name] = strToU8(JSON.stringify(doc, null, 2));
    countFiles++;
  }
  return countFiles > 0 ? zipSync(files) : null;
}
