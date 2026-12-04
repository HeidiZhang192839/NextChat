import {
  CACHE_URL_PREFIX,
  UPLOAD_URL,
  REQUEST_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS_FOR_THINKING,
} from "@/app/constant";
import type { MultimodalContent, RequestMessage } from "@/app/client/api";
import Locale from "@/app/locales";
import {
  EventStreamContentType,
  fetchEventSource,
} from "@fortaine/fetch-event-source";
import { prettyObject } from "./format";
import { fetch as tauriFetch } from "./stream";
import { ApiPageError, checkApiResponse } from "./api-page";
import { isMobileDevice } from "./cloud/gdrive";

const MAX_CONTINUATIONS = 3;
export const CONTINUE_PROMPT =
  "Your previous reply was cut off. Continue exactly where it stopped. Do not repeat anything already written and do not add any preamble.";

// a reply without its leading "> " thinking block (see isInThinkingMode in streamWithThink)
export function withoutThinking(text: string) {
  const thinkingEnd = text.startsWith("> ") ? text.search(/\n\n(?!> )/) : 0;
  return thinkingEnd === -1 ? "" : text.slice(thinkingEnd).trim();
}

export function compressImage(file: Blob, maxSize: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (readerEvent: any) => {
      const image = new Image();
      image.onload = () => {
        let canvas = document.createElement("canvas");
        let ctx = canvas.getContext("2d");
        let width = image.width;
        let height = image.height;
        let quality = 0.9;
        let dataUrl;

        do {
          canvas.width = width;
          canvas.height = height;
          ctx?.clearRect(0, 0, canvas.width, canvas.height);
          ctx?.drawImage(image, 0, 0, width, height);
          dataUrl = canvas.toDataURL("image/jpeg", quality);

          if (dataUrl.length < maxSize) break;

          if (quality > 0.5) {
            // Prioritize quality reduction
            quality -= 0.1;
          } else {
            // Then reduce the size
            width *= 0.9;
            height *= 0.9;
          }
        } while (dataUrl.length > maxSize);

        resolve(dataUrl);
      };
      image.onerror = reject;
      image.src = readerEvent.target.result;
    };
    reader.onerror = reject;

    if (file.type.includes("heic")) {
      try {
        const heic2any = require("heic2any");
        heic2any({ blob: file, toType: "image/jpeg" })
          .then((blob: Blob) => {
            reader.readAsDataURL(blob);
          })
          .catch((e: any) => {
            reject(e);
          });
      } catch (e) {
        reject(e);
      }
    }

    reader.readAsDataURL(file);
  });
}

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function imageToDataUrl(file: Blob): Promise<string> {
  if (isMobileDevice()) {
    return compressImage(file, 256 * 1024);
  }
  if (/heic|heif/i.test(file.type)) {
    const heic2any = require("heic2any");
    return heic2any({ blob: file, toType: "image/jpeg" }).then(
      (blob: Blob | Blob[]) =>
        readFileAsDataUrl(Array.isArray(blob) ? blob[0] : blob),
    );
  }
  return readFileAsDataUrl(file);
}

// file parts are dropped unless keepFiles, so models without pdf support never see them
export async function preProcessImageContentBase(
  content: RequestMessage["content"],
  transformImageUrl: (url: string) => Promise<{ [key: string]: any }>,
  keepFiles = false,
) {
  if (typeof content === "string") {
    return content;
  }
  const result = [];
  for (const part of content) {
    if (part?.type == "image_url" && part?.image_url?.url) {
      try {
        const url = await cacheImageToBase64Image(part?.image_url?.url);
        result.push(await transformImageUrl(url));
      } catch (error) {
        console.error("Error processing image URL:", error);
      }
    } else if (part?.type === "file") {
      const { filename, file_data } = part.file ?? {};
      if (keepFiles && file_data) {
        result.push({ type: "file", file: { filename, file_data } });
      }
    } else {
      result.push({ ...part });
    }
  }
  return result;
}

export async function preProcessImageContent(
  content: RequestMessage["content"],
  keepFiles = false,
) {
  return preProcessImageContentBase(
    content,
    async (url) => ({
      type: "image_url",
      image_url: { url },
    }),
    keepFiles,
  ) as Promise<MultimodalContent[] | string>;
}

export async function preProcessImageContentForAlibabaDashScope(
  content: RequestMessage["content"],
) {
  return preProcessImageContentBase(content, async (url) => ({
    image: url,
  }));
}

const imageCaches: Record<string, string> = {};
export function cacheImageToBase64Image(imageUrl: string) {
  if (imageUrl.includes(CACHE_URL_PREFIX)) {
    if (!imageCaches[imageUrl]) {
      const reader = new FileReader();
      return fetch(imageUrl, {
        method: "GET",
        mode: "cors",
        credentials: "include",
      })
        .then((res) => res.blob())
        .then(
          async (blob) => (imageCaches[imageUrl] = await imageToDataUrl(blob)),
        ); // compressImage
    }
    return Promise.resolve(imageCaches[imageUrl]);
  }
  return Promise.resolve(imageUrl);
}

export function base64Image2Blob(base64Data: string, contentType: string) {
  const byteCharacters = atob(base64Data);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNumbers);
  return new Blob([byteArray], { type: contentType });
}

export function uploadImage(file: Blob): Promise<string> {
  if (!window._SW_ENABLED) {
    // if serviceWorker register error, use the device-appropriate image handling
    return imageToDataUrl(file);
  }
  const body = new FormData();
  body.append("file", file);
  return fetch(UPLOAD_URL, {
    method: "post",
    body,
    mode: "cors",
    credentials: "include",
  })
    .then((res) => res.json())
    .then((res) => {
      // console.log("res", res);
      if (res?.code == 0 && res?.data) {
        return res?.data;
      }
      throw Error(`upload Error: ${res?.msg}`);
    });
}

// generated images arrive as base64; store them in the image cache so the
// chat history keeps a short url instead of megabytes of text
function cacheImage(url: string) {
  const match = url.match(/^data:(image\/[\w.+-]+);base64,(.+)$/s);
  return match ? uploadImage(base64Image2Blob(match[2], match[1])) : url;
}

const MARKDOWN_DATA_IMAGE = /!\[[^\]]*\]\((data:image\/[^)\s]+)\)/g;

// a reply as image parts: markdown data-url images in the text plus imageUrls
export async function toImageContent(
  text: string,
  imageUrls: string[] = [],
): Promise<string | MultimodalContent[]> {
  const urls = [...imageUrls];
  const rest = text
    .replace(MARKDOWN_DATA_IMAGE, (_, url) => {
      urls.push(url);
      return "";
    })
    .trim();
  if (urls.length === 0) return text;
  text = rest;
  const parts: MultimodalContent[] = text ? [{ type: "text", text }] : [];
  for (const url of urls) {
    parts.push({
      type: "image_url",
      image_url: { url: await cacheImage(url) },
    });
  }
  return parts;
}

export function removeImage(imageUrl: string) {
  return fetch(imageUrl, {
    method: "DELETE",
    mode: "cors",
    credentials: "include",
  });
}

// holding a Web Lock exempts the tab from Chrome's background freezing,
// and asking before the page unloads guards against reloads that would cut the reply off,
// returns the function that releases both
function holdBackgroundLock() {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  navigator.locks
    ?.request(`chat-stream-${Date.now()}-${Math.random()}`, () => released)
    .catch(() => {});
  const confirmLeave = (e: BeforeUnloadEvent) => {
    e.preventDefault();
    e.returnValue = "";
  };
  window.addEventListener("beforeunload", confirmLeave);
  return () => {
    window.removeEventListener("beforeunload", confirmLeave);
    release();
  };
}

export function stream(
  chatPath: string,
  requestPayload: any,
  headers: any,
  tools: any[],
  funcs: Record<string, Function>,
  controller: AbortController,
  parseSSE: (text: string, runTools: any[]) => string | undefined,
  processToolMessage: (
    requestPayload: any,
    toolCallMessage: any,
    toolCallResult: any[],
  ) => void,
  options: any,
) {
  let responseText = "";
  let remainText = "";
  let finished = false;
  let failed = false;
  let running = false;
  let runTools: any[] = [];
  let responseRes: Response;
  const releaseLock = holdBackgroundLock();

  // requestAnimationFrame pauses in hidden tabs, so write text straight into the message there
  function flushIfHidden() {
    if (!document.hidden || remainText.length === 0) return;
    responseText += remainText;
    options.onUpdate?.(responseText, remainText);
    remainText = "";
  }

  // animate response to make it looks smooth
  function animateResponseText() {
    if (failed) return;
    if (finished || controller.signal.aborted) {
      responseText += remainText;
      console.log("[Response Animation] finished");
      if (responseText?.length === 0) {
        options.onError?.(new Error("empty response from server"));
      }
      return;
    }

    if (remainText.length > 0) {
      const fetchCount = Math.max(1, Math.round(remainText.length / 60));
      const fetchText = remainText.slice(0, fetchCount);
      responseText += fetchText;
      remainText = remainText.slice(fetchCount);
      options.onUpdate?.(responseText, fetchText);
    }

    requestAnimationFrame(animateResponseText);
  }

  // start animaion
  animateResponseText();

  const finish = () => {
    if (!finished) {
      if (!running && runTools.length > 0) {
        const toolCallMessage = {
          role: "assistant",
          tool_calls: [...runTools],
        };
        running = true;
        runTools.splice(0, runTools.length); // empty runTools
        return Promise.all(
          toolCallMessage.tool_calls.map((tool) => {
            options?.onBeforeTool?.(tool);
            let display: { images?: string[]; html?: string[] } = {};
            return Promise.resolve(
              // @ts-ignore
              funcs[tool.function.name](
                // @ts-ignore
                tool?.function?.arguments
                  ? JSON.parse(tool?.function?.arguments)
                  : {},
              ),
            )
              .then((res) => {
                display = { images: res.images, html: res.html };
                let content = res.data || res?.statusText;
                // hotfix #5614
                content =
                  typeof content === "string"
                    ? content
                    : JSON.stringify(content);
                if (res.status >= 300) {
                  return Promise.reject(content);
                }
                return content;
              })
              .then((content) => {
                options?.onAfterTool?.({
                  ...tool,
                  content,
                  ...display,
                  isError: false,
                });
                return content;
              })
              .catch((e) => {
                options?.onAfterTool?.({
                  ...tool,
                  isError: true,
                  errorMsg: e.toString(),
                });
                return e.toString();
              })
              .then((content) => ({
                name: tool.function.name,
                role: "tool",
                content,
                tool_call_id: tool.id,
              }));
          }),
        ).then((toolCallResult) => {
          processToolMessage(requestPayload, toolCallMessage, toolCallResult);
          setTimeout(() => {
            // call again
            console.debug("[ChatAPI] restart");
            running = false;
            chatApi(chatPath, headers, requestPayload, tools); // call fetchEventSource
          }, 60);
        });
        return;
      }
      if (running) {
        return;
      }
      console.debug("[ChatAPI] end");
      finished = true;
      releaseLock();
      options.onFinish(responseText + remainText, responseRes); // 将res传递给onFinish
    }
  };

  controller.signal.onabort = finish;

  function chatApi(
    chatPath: string,
    headers: any,
    requestPayload: any,
    tools: any,
  ) {
    const sseHeaders = Object.fromEntries(
      Object.entries(headers as Record<string, string>).filter(
        ([key]) => key.toLowerCase() !== "accept",
      ),
    );
    sseHeaders.accept = "text/event-stream";
    const chatPayload = {
      method: "POST",
      body: JSON.stringify({
        ...requestPayload,
        ...(tools && tools.length > 0 ? { tools } : {}),
      }),
      signal: controller.signal,
      headers: sseHeaders,
    };
    const requestTimeoutId = setTimeout(
      () => controller.abort(),
      REQUEST_TIMEOUT_MS,
    );
    fetchEventSource(chatPath, {
      fetch: tauriFetch as any,
      ...chatPayload,
      async onopen(res) {
        clearTimeout(requestTimeoutId);
        await checkApiResponse(res, chatPath, headers);
        const contentType = res.headers.get("content-type");
        console.log("[Request] response content type: ", contentType);
        responseRes = res;

        if (contentType?.startsWith("text/plain")) {
          responseText = await res.clone().text();
          return finish();
        }

        if (
          !res.ok ||
          !res.headers
            .get("content-type")
            ?.startsWith(EventStreamContentType) ||
          res.status !== 200
        ) {
          const responseTexts = [responseText];
          let extraInfo = await res.clone().text();
          try {
            const resJson = await res.clone().json();
            extraInfo = prettyObject(resJson);
          } catch {}

          if (res.status === 401) {
            responseTexts.push(Locale.Error.Unauthorized);
          }

          if (extraInfo) {
            responseTexts.push(extraInfo);
          }

          responseText = responseTexts.join("\n\n");

          return finish();
        }
      },
      onmessage(msg) {
        if (msg.data === "[DONE]" || finished) {
          return finish();
        }
        const text = msg.data;
        // Skip empty messages
        if (!text || text.trim().length === 0) {
          return;
        }
        try {
          const chunk = parseSSE(text, runTools);
          if (chunk) {
            remainText += chunk;
            flushIfHidden();
          }
        } catch (e) {
          console.error("[Request] parse error", text, msg, e);
        }
      },
      onclose() {
        finish();
      },
      onerror(e) {
        throw e; // do not resend the request
      },
      openWhenHidden: true,
    }).catch((error) => {
      clearTimeout(requestTimeoutId);
      failed = finished = true;
      releaseLock();
      options.onError?.(error);
    });
  }
  console.debug("[ChatAPI] start");
  chatApi(chatPath, headers, requestPayload, tools); // call fetchEventSource
}

export function streamWithThink(
  chatPath: string,
  requestPayload: any,
  headers: any,
  tools: any[],
  funcs: Record<string, Function>,
  controller: AbortController,
  parseSSE: (
    text: string,
    runTools: any[],
  ) => {
    isThinking: boolean;
    content: string | undefined;
  },
  processToolMessage: (
    requestPayload: any,
    toolCallMessage: any,
    toolCallResult: any[],
  ) => void,
  options: any,
) {
  let responseText = "";
  let remainText = "";
  let finished = false;
  let failed = false;
  let running = false;
  let runTools: any[] = [];
  let responseRes: Response;
  let isInThinkingMode = false;
  let lastIsThinking = false;
  let lastIsThinkingTagged = false; //between <think> and </think> tags
  let tagRest = ""; // end of the last chunk that may be the start of a tag
  const releaseLock = holdBackgroundLock();
  let completed = false; // saw [DONE] or a finish_reason, so the stream ended on purpose
  let continuations = 0;
  let skipThinking = false;
  let afterTools = false;

  // long generations can be cut mid-stream (Vercel's time limit, idle timeouts, token limits),
  // so ask the model to pick up where it stopped instead of ending the reply
  function tryContinue() {
    const text = responseText + remainText;
    if (
      completed ||
      finished ||
      running ||
      controller.signal.aborted ||
      !Array.isArray(requestPayload.messages) ||
      continuations >= MAX_CONTINUATIONS ||
      text.length === 0
    ) {
      return false;
    }
    continuations += 1;
    const answer = withoutThinking(text);
    // once the answer has started, a second round of thinking would land in the middle of it
    skipThinking = answer.length > 0;
    const messages = answer
      ? requestPayload.messages.concat(
          { role: "assistant", content: answer },
          { role: "user", content: CONTINUE_PROMPT },
        )
      : requestPayload.messages;
    console.debug("[ChatAPI] continue", continuations);
    setTimeout(
      () => chatApi(chatPath, headers, { ...requestPayload, messages }, tools),
      1000,
    );
    return true;
  }

  // requestAnimationFrame pauses in hidden tabs, so write text straight into the message there
  function flushIfHidden() {
    if (!document.hidden || remainText.length === 0) return;
    responseText += remainText;
    options.onUpdate?.(responseText, remainText);
    remainText = "";
  }

  // models that think in their content wrap it in <think></think>,
  // which can sit anywhere in a chunk or be split across chunks
  function splitThinkTags(content: string) {
    let text = tagRest + content;
    const pieces: { isThinking: boolean; content: string }[] = [];
    for (;;) {
      const tag = lastIsThinkingTagged ? "</think>" : "<think>";
      const i = text.indexOf(tag);
      if (i === -1) {
        // hold back the start of a tag until the next chunk
        let n = Math.min(tag.length - 1, text.length);
        while (n > 0 && !tag.startsWith(text.slice(text.length - n))) n--;
        tagRest = text.slice(text.length - n);
        pieces.push({
          isThinking: lastIsThinkingTagged,
          content: text.slice(0, text.length - n),
        });
        return pieces.filter((p) => p.content.length > 0);
      }
      pieces.push({
        isThinking: lastIsThinkingTagged,
        content: text.slice(0, i),
      });
      text = text.slice(i + tag.length).trimStart();
      lastIsThinkingTagged = !lastIsThinkingTagged;
    }
  }

  function appendChunk(chunk: { isThinking: boolean; content: string }) {
    if (skipThinking && chunk.isThinking) {
      return;
    }

    // the round after a tool call starts below its tool lines
    if (afterTools) {
      afterTools = false;
      remainText += chunk.isThinking ? "\n\n> " : "\n\n";
      isInThinkingMode = lastIsThinking = chunk.isThinking;
    }

    // Check if thinking mode changed
    const isThinkingChanged = lastIsThinking !== chunk.isThinking;
    lastIsThinking = chunk.isThinking;

    if (chunk.isThinking) {
      // every paragraph is quoted, or the thinking block ends at the first one
      const quoted = chunk.content.split("\n\n").join("\n\n> ");
      // If in thinking mode
      if (!isInThinkingMode || isThinkingChanged) {
        // If this is a new thinking block or mode changed, add prefix
        isInThinkingMode = true;
        if (remainText.length > 0) {
          remainText += "\n";
        }
        remainText += "> " + quoted.trimStart();
      } else {
        remainText += quoted;
      }
    } else {
      // If in normal mode
      if (isInThinkingMode || isThinkingChanged) {
        // If switching from thinking mode to normal mode
        isInThinkingMode = false;
        remainText += "\n\n" + chunk.content;
      } else {
        remainText += chunk.content;
      }
    }
  }

  // animate response to make it looks smooth
  function animateResponseText() {
    if (failed) return;
    if (finished || controller.signal.aborted) {
      responseText += remainText;
      console.log("[Response Animation] finished");
      if (responseText?.length === 0) {
        options.onError?.(new Error("empty response from server"));
      }
      return;
    }

    if (remainText.length > 0) {
      const fetchCount = Math.max(1, Math.round(remainText.length / 60));
      const fetchText = remainText.slice(0, fetchCount);
      responseText += fetchText;
      remainText = remainText.slice(fetchCount);
      options.onUpdate?.(responseText, fetchText);
    }

    requestAnimationFrame(animateResponseText);
  }

  // start animaion
  animateResponseText();

  const finish = () => {
    if (!finished) {
      // the held back text was not a tag after all
      remainText += tagRest;
      tagRest = "";
      if (!running && runTools.length > 0) {
        const toolCallMessage = {
          role: "assistant",
          tool_calls: [...runTools],
        };
        running = true;
        runTools.splice(0, runTools.length); // empty runTools
        // fold the round so far and its tool calls into the thinking block,
        // so the next round's thinking lands there too instead of in the answer
        const text = (responseText + remainText).trim();
        const thinking = text
          ? text
              .split("\n")
              .map((line) => (line.startsWith("> ") ? line : `> ${line}`))
              .join("\n") + "\n> \n"
          : "";
        const toolLines = toolCallMessage.tool_calls.map(
          (tool) => `> - ⏳ \`${tool.function.name}\``,
        );
        const showTools = () => {
          responseText = thinking + toolLines.join("\n");
          remainText = "";
          options.onUpdate?.(responseText, "");
        };
        showTools();
        return Promise.all(
          toolCallMessage.tool_calls.map((tool, i) => {
            options?.onBeforeTool?.({ ...tool, inThinking: true });
            let display: { images?: string[]; html?: string[] } = {};
            return Promise.resolve(
              // @ts-ignore
              funcs[tool.function.name](
                // @ts-ignore
                tool?.function?.arguments
                  ? JSON.parse(tool?.function?.arguments)
                  : {},
              ),
            )
              .then((res) => {
                display = { images: res.images, html: res.html };
                let content = res.data || res?.statusText;
                // hotfix #5614
                content =
                  typeof content === "string"
                    ? content
                    : JSON.stringify(content);
                if (res.status >= 300) {
                  return Promise.reject(content);
                }
                return content;
              })
              .then((content) => {
                options?.onAfterTool?.({
                  ...tool,
                  content,
                  ...display,
                  isError: false,
                  inThinking: true,
                });
                toolLines[i] = `> - ✅ \`${tool.function.name}\``;
                showTools();
                return content;
              })
              .catch((e) => {
                options?.onAfterTool?.({
                  ...tool,
                  isError: true,
                  errorMsg: e.toString(),
                  inThinking: true,
                });
                toolLines[i] = `> - ❌ \`${tool.function.name}\``;
                showTools();
                return e.toString();
              })
              .then((content) => ({
                name: tool.function.name,
                role: "tool",
                content,
                tool_call_id: tool.id,
              }));
          }),
        ).then((toolCallResult) => {
          processToolMessage(requestPayload, toolCallMessage, toolCallResult);
          setTimeout(() => {
            // call again
            console.debug("[ChatAPI] restart");
            running = false;
            completed = false;
            afterTools = true;
            chatApi(chatPath, headers, requestPayload, tools); // call fetchEventSource
          }, 60);
        });
        return;
      }
      if (running) {
        return;
      }
      console.debug("[ChatAPI] end");
      finished = true;
      releaseLock();
      options.onFinish(responseText + remainText, responseRes);
    }
  };

  controller.signal.onabort = finish;

  function chatApi(
    chatPath: string,
    headers: any,
    requestPayload: any,
    tools: any,
  ) {
    const sseHeaders = Object.fromEntries(
      Object.entries(headers as Record<string, string>).filter(
        ([key]) => key.toLowerCase() !== "accept",
      ),
    );
    sseHeaders.accept = "text/event-stream";
    const chatPayload = {
      method: "POST",
      body: JSON.stringify({
        ...requestPayload,
        ...(tools && tools.length > 0 ? { tools } : {}),
      }),
      signal: controller.signal,
      headers: sseHeaders,
    };
    // thinking models may send nothing until they finish thinking
    const requestTimeoutId = setTimeout(
      () => controller.abort(),
      REQUEST_TIMEOUT_MS_FOR_THINKING,
    );
    fetchEventSource(chatPath, {
      fetch: tauriFetch as any,
      ...chatPayload,
      async onopen(res) {
        clearTimeout(requestTimeoutId);
        await checkApiResponse(res, chatPath, headers);
        const contentType = res.headers.get("content-type");
        console.log("[Request] response content type: ", contentType);
        responseRes = res;

        if (contentType?.startsWith("text/plain")) {
          responseText = await res.clone().text();
          return finish();
        }

        if (
          !res.ok ||
          !res.headers
            .get("content-type")
            ?.startsWith(EventStreamContentType) ||
          res.status !== 200
        ) {
          const responseTexts = [responseText];
          let extraInfo = await res.clone().text();
          try {
            const resJson = await res.clone().json();
            extraInfo = prettyObject(resJson);
          } catch {}

          if (res.status === 401) {
            responseTexts.push(Locale.Error.Unauthorized);
          }

          if (extraInfo) {
            responseTexts.push(extraInfo);
          }

          responseText = responseTexts.join("\n\n");

          return finish();
        }
      },
      onmessage(msg) {
        if (msg.data === "[DONE]" || finished) {
          completed = true;
          return finish();
        }
        const text = msg.data;
        // Skip empty messages
        if (!text || text.trim().length === 0) {
          return;
        }
        // "length" means the token limit cut the reply, so it is continued too
        if (/"finish_reason"\s*:\s*"(?!length"|null")/.test(text)) {
          completed = true;
        }
        try {
          const chunk = parseSSE(text, runTools);
          // Skip if content is empty
          if (!chunk?.content || chunk.content.length === 0) {
            return;
          }

          const pieces = chunk.isThinking
            ? [{ isThinking: true, content: chunk.content }]
            : splitThinkTags(chunk.content);
          pieces.forEach(appendChunk);
          flushIfHidden();
        } catch (e) {
          console.error("[Request] parse error", text, msg, e);
          // Don't throw error for parse failures, just log them
        }
      },
      onclose() {
        if (!tryContinue()) finish();
      },
      onerror(e) {
        // throwing stops fetchEventSource's own retry, which would resend the original request
        throw e;
      },
      openWhenHidden: true,
    }).catch((error) => {
      clearTimeout(requestTimeoutId);
      if (!(error instanceof ApiPageError) && tryContinue()) return;
      failed = finished = true;
      releaseLock();
      options.onError?.(error);
    });
  }
  console.debug("[ChatAPI] start");
  chatApi(chatPath, headers, requestPayload, tools); // call fetchEventSource
}
