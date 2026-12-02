import { strToU8, zipSync } from "fflate";
import type { RequestMessage } from "../client/api";
import type { ChatSession } from "../store/chat";

type AIStudioChunk = {
  text: string;
  role: "user" | "model";
  tokenCount: number;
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
  const tagged = text.match(/^\s*<think>([\s\S]*?)<\/think>\s*([\s\S]*)$/i);
  if (tagged) {
    return {
      thoughtText: tagged[1].trim(),
      replyText: tagged[2].trim(),
    };
  }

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
      if (text.trim()) {
        chunks.push({
          text,
          role: "user",
          tokenCount: Math.max(1, Math.ceil(text.length / 4)),
          ...time,
        });
      }
    } else if (message.role === "assistant") {
      const { thoughtText, replyText } = splitThinking(text);
      if (thoughtText.trim()) {
        chunks.push({
          text: thoughtText,
          role: "model",
          tokenCount: Math.max(1, Math.ceil(thoughtText.length / 4)),
          isThought: true,
          parts: [{ text: thoughtText, thought: true }],
          ...time,
        });
      }
      if (replyText.trim()) {
        chunks.push({
          text: replyText,
          role: "model",
          tokenCount: Math.max(1, Math.ceil(replyText.length / 4)),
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
      model: (() => {
        const modelName = model?.split("/").pop() ?? "";
        return /^(?:gemini-\d+(?:\.\d+)?-(?:pro|flash(?:-lite)?|ultra|nano|hydrogen|helium)(?:-(?:exp|preview|latest|\d{2}-\d{2}|\d{3}))?)$/i.test(
          modelName,
        )
          ? `models/${modelName}`
          : "models/gemini-4-hydrogen";
      })(),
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

export function buildAIStudioFiles(
  sessions: ChatSession[],
): { name: string; content: string }[] {
  const files: { name: string; content: string }[] = [];
  const names = new Set<string>();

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
    while (names.has(name)) {
      const suffix = ` (${count++})`;
      name = base.slice(0, 100 - suffix.length) + suffix;
    }
    names.add(name);
    files.push({ name, content: JSON.stringify(doc, null, 2) });
  }

  return files;
}

export function buildAIStudioZip(sessions: ChatSession[]): Uint8Array | null {
  const files: Record<string, Uint8Array> = Object.create(null);
  for (const file of buildAIStudioFiles(sessions)) {
    files[file.name] = strToU8(file.content);
  }
  return Object.keys(files).length > 0 ? zipSync(files) : null;
}
