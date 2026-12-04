import { useDebouncedCallback } from "use-debounce";
import React, {
  Fragment,
  RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import BrainIcon from "../icons/brain.svg";
import RenameIcon from "../icons/rename.svg";
import EditIcon from "../icons/rename.svg";
import ExportIcon from "../icons/share.svg";
import CopyIcon from "../icons/copy.svg";
import SpeakIcon from "../icons/speak.svg";
import SpeakStopIcon from "../icons/speak-stop.svg";
import LoadingIcon from "../icons/three-dots.svg";
import LoadingButtonIcon from "../icons/loading.svg";
import PromptIcon from "../icons/prompt.svg";
import MaskIcon from "../icons/mask.svg";
import ResetIcon from "../icons/reload.svg";
import ReloadIcon from "../icons/reload.svg";
import BreakIcon from "../icons/break.svg";
import SettingsIcon from "../icons/chat-settings.svg";
import DeleteIcon from "../icons/clear.svg";
import PinIcon from "../icons/pin.svg";
import BranchIcon from "../icons/branch.svg";
import ConfirmIcon from "../icons/confirm.svg";
import CloseIcon from "../icons/close.svg";
import CancelIcon from "../icons/cancel.svg";
import ImageIcon from "../icons/image.svg";

import LightIcon from "../icons/light.svg";
import DarkIcon from "../icons/dark.svg";
import AutoIcon from "../icons/auto.svg";
import BottomIcon from "../icons/bottom.svg";
import StopIcon from "../icons/pause.svg";
import PlayIcon from "../icons/play.svg";
import SizeIcon from "../icons/size.svg";
import QualityIcon from "../icons/hd.svg";
import StyleIcon from "../icons/palette.svg";
import ToolsIcon from "../icons/tools.svg";
import ShortcutkeyIcon from "../icons/shortcutkey.svg";
import McpToolIcon from "../icons/tool.svg";
import HeadphoneIcon from "../icons/headphone.svg";
import {
  BOT_HELLO,
  ChatMessage,
  createMessage,
  DEFAULT_TOPIC,
  ModelType,
  SubmitKey,
  Theme,
  useAccessStore,
  useAppConfig,
  useChatStore,
  usePluginStore,
  WEB_SEARCH_PLUGIN_ID,
  CODE_EXECUTION_PLUGIN_ID,
} from "../store";

import {
  autoGrowTextArea,
  copyToClipboard,
  getMessageFiles,
  getMessageImages,
  getMessageTextContent,
  isDalle3,
  safeLocalStorage,
  getModelSizes,
  getModelQualities,
  pickImageOption,
  supportsCustomSize,
  useMobileScreen,
  selectOrCopy,
} from "../utils";
import { withoutThinking } from "../utils/chat";

import {
  readFileAsDataUrl,
  uploadImage as uploadImageRemote,
} from "@/app/utils/chat";
import {
  DOCUMENT_ACCEPT,
  extractFileText,
  isDocumentFile,
  isPdfFile,
} from "@/app/utils/file-text";
import { capsLabel } from "@/app/utils/model-caps";

import dynamic from "next/dynamic";

import { ChatControllerPool } from "../client/controller";
import { DalleStyle, ModelSize } from "../typing";
import { Prompt, usePromptStore } from "../store/prompt";
import Locale from "../locales";

import { IconButton } from "./button";
import styles from "./chat.module.scss";

import {
  ActionMenu,
  ActionMenuItem,
  List,
  ListItem,
  Modal,
  Selector,
  showConfirm,
  showPrompt,
  showToast,
} from "./ui-lib";
import { useNavigate } from "react-router-dom";
import {
  CHAT_PAGE_SIZE,
  DEFAULT_TTS_ENGINE,
  MAX_FILE_BYTES,
  ModelProvider,
  Path,
  REQUEST_TIMEOUT_MS,
  ServiceProvider,
  UNFINISHED_INPUT,
} from "../constant";
import { Avatar } from "./emoji";
import { ContextPrompts, MaskAvatar, MaskConfig } from "./mask";
import { useMaskStore } from "../store/mask";
import { ChatCommandPrefix, useChatCommand, useCommand } from "../command";
import { prettyObject } from "../utils/format";
import { ExportMessageModal } from "./exporter";
import { getClientConfig } from "../config/client";
import { useAllModels } from "../utils/hooks";
import { ClientApi, FileContent, MultimodalContent } from "../client/api";
import { createTTSPlayer } from "../utils/audio";
import { MsEdgeTTS, OUTPUT_FORMAT } from "../utils/ms_edge_tts";

import { isEmpty } from "lodash-es";
import { getModelProvider } from "../utils/model";
import { RealtimeChat } from "@/app/components/realtime-chat";
import { WaitingInteractionOverlay } from "./bubble-wrap";
import clsx from "clsx";
import { getAvailableClientsCount, isMcpEnabled } from "../mcp/actions";

const localStorage = safeLocalStorage();

const ttsPlayer = createTTSPlayer();

const Markdown = dynamic(async () => (await import("./markdown")).Markdown, {
  loading: () => <LoadingIcon />,
});

const MCPAction = () => {
  const navigate = useNavigate();
  const [count, setCount] = useState<number>(0);
  const [mcpEnabled, setMcpEnabled] = useState(false);

  useEffect(() => {
    const checkMcpStatus = async () => {
      const enabled = await isMcpEnabled();
      setMcpEnabled(enabled);
      if (enabled) {
        const count = await getAvailableClientsCount();
        setCount(count);
      }
    };
    checkMcpStatus();
  }, []);

  if (!mcpEnabled) return null;

  return (
    <ChatAction
      onClick={() => navigate(Path.McpMarket)}
      text={`MCP${count ? ` (${count})` : ""}`}
      icon={<McpToolIcon />}
    />
  );
};

export function SessionConfigModel(props: { onClose: () => void }) {
  const chatStore = useChatStore();
  const session = chatStore.currentSession();
  const maskStore = useMaskStore();
  const navigate = useNavigate();

  return (
    <div className="modal-mask">
      <Modal
        title={Locale.Context.Edit}
        onClose={() => props.onClose()}
        actions={[
          <IconButton
            key="reset"
            icon={<ResetIcon />}
            bordered
            text={Locale.Chat.Config.Reset}
            onClick={async () => {
              if (await showConfirm(Locale.Memory.ResetConfirm)) {
                chatStore.updateTargetSession(
                  session,
                  (session) => (session.memoryPrompt = ""),
                );
              }
            }}
          />,
          <IconButton
            key="copy"
            icon={<CopyIcon />}
            bordered
            text={Locale.Chat.Config.SaveAs}
            onClick={() => {
              navigate(Path.Masks);
              setTimeout(() => {
                maskStore.create(session.mask);
              }, 500);
            }}
          />,
        ]}
      >
        <MaskConfig
          mask={session.mask}
          updateMask={(updater) => {
            const mask = { ...session.mask };
            updater(mask);
            chatStore.updateTargetSession(
              session,
              (session) => (session.mask = mask),
            );
          }}
          shouldSyncFromGlobal
          extraListItems={
            session.mask.modelConfig.sendMemory ? (
              <ListItem
                className="copyable"
                title={`${Locale.Memory.Title} (${session.lastSummarizeIndex} of ${session.messages.length})`}
                subTitle={session.memoryPrompt || Locale.Memory.EmptyContent}
              ></ListItem>
            ) : (
              <></>
            )
          }
        ></MaskConfig>
      </Modal>
    </div>
  );
}

function PromptToast(props: {
  showToast?: boolean;
  showModal?: boolean;
  setShowModal: (_: boolean) => void;
}) {
  const chatStore = useChatStore();
  const session = chatStore.currentSession();
  const context = session.mask.context;

  return (
    <>
      <div className={styles["prompt-toast"]} key="prompt-toast">
        {props.showToast && context.length > 0 && (
          <div
            className={clsx(styles["prompt-toast-inner"], "clickable")}
            role="button"
            onClick={() => props.setShowModal(true)}
          >
            <BrainIcon />
            <span className={styles["prompt-toast-content"]}>
              {Locale.Context.Toast(context.length)}
            </span>
          </div>
        )}
      </div>
      {props.showModal && (
        <SessionConfigModel onClose={() => props.setShowModal(false)} />
      )}
    </>
  );
}

function useSubmitHandler() {
  const config = useAppConfig();
  const submitKey = config.submitKey;
  const isComposing = useRef(false);

  useEffect(() => {
    const onCompositionStart = () => {
      isComposing.current = true;
    };
    const onCompositionEnd = () => {
      isComposing.current = false;
    };

    window.addEventListener("compositionstart", onCompositionStart);
    window.addEventListener("compositionend", onCompositionEnd);

    return () => {
      window.removeEventListener("compositionstart", onCompositionStart);
      window.removeEventListener("compositionend", onCompositionEnd);
    };
  }, []);

  const shouldSubmit = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Fix Chinese input method "Enter" on Safari
    if (e.keyCode == 229) return false;
    if (e.key !== "Enter") return false;
    if (e.key === "Enter" && (e.nativeEvent.isComposing || isComposing.current))
      return false;
    return (
      (config.submitKey === SubmitKey.AltEnter && e.altKey) ||
      (config.submitKey === SubmitKey.CtrlEnter && e.ctrlKey) ||
      (config.submitKey === SubmitKey.ShiftEnter && e.shiftKey) ||
      (config.submitKey === SubmitKey.MetaEnter && e.metaKey) ||
      (config.submitKey === SubmitKey.Enter &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.metaKey)
    );
  };

  return {
    submitKey,
    shouldSubmit,
  };
}

export type RenderPrompt = Pick<Prompt, "title" | "content">;

export function PromptHints(props: {
  prompts: RenderPrompt[];
  onPromptSelect: (prompt: RenderPrompt) => void;
}) {
  const noPrompts = props.prompts.length === 0;
  const [selectIndex, setSelectIndex] = useState(0);
  const selectedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectIndex(0);
  }, [props.prompts.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (noPrompts || e.metaKey || e.altKey || e.ctrlKey) {
        return;
      }
      // arrow up / down to select prompt
      const changeIndex = (delta: number) => {
        e.stopPropagation();
        e.preventDefault();
        const nextIndex = Math.max(
          0,
          Math.min(props.prompts.length - 1, selectIndex + delta),
        );
        setSelectIndex(nextIndex);
        selectedRef.current?.scrollIntoView({
          block: "center",
        });
      };

      if (e.key === "ArrowUp") {
        changeIndex(1);
      } else if (e.key === "ArrowDown") {
        changeIndex(-1);
      } else if (e.key === "Enter") {
        const selectedPrompt = props.prompts.at(selectIndex);
        if (selectedPrompt) {
          props.onPromptSelect(selectedPrompt);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.prompts.length, selectIndex]);

  if (noPrompts) return null;
  return (
    <div className={styles["prompt-hints"]}>
      {props.prompts.map((prompt, i) => (
        <div
          ref={i === selectIndex ? selectedRef : null}
          className={clsx(styles["prompt-hint"], {
            [styles["prompt-hint-selected"]]: i === selectIndex,
          })}
          key={prompt.title + i.toString()}
          onClick={() => props.onPromptSelect(prompt)}
          onMouseEnter={() => setSelectIndex(i)}
        >
          <div className={styles["hint-title"]}>{prompt.title}</div>
          <div className={styles["hint-content"]}>{prompt.content}</div>
        </div>
      ))}
    </div>
  );
}

function GeminiMenuIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </svg>
  );
}

function GeminiMoreIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  );
}

function GeminiPlusIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function GeminiChevronIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function GeminiSendIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="12" y1="19" x2="12" y2="5" />
      <polyline points="5 12 12 5 19 12" />
    </svg>
  );
}

function GeminiStopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <rect x="4" y="4" width="16" height="16" rx="3" />
    </svg>
  );
}

function GeminiCheckIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function ClearContextDivider() {
  const chatStore = useChatStore();
  const session = chatStore.currentSession();

  return (
    <div className={styles["clear-context"]}>
      <div className={styles["clear-context-tips"]}>{Locale.Context.Clear}</div>
      <button
        type="button"
        className={styles["clear-context-revert-btn"]}
        onClick={() =>
          chatStore.updateTargetSession(
            session,
            (session) => (session.clearContextIndex = undefined),
          )
        }
      >
        {Locale.Context.Revert}
      </button>
    </div>
  );
}

export function ChatAction(props: {
  text: string;
  icon: JSX.Element;
  onClick: () => void;
}) {
  const iconRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState({
    full: 16,
    icon: 16,
  });

  function updateWidth() {
    if (!iconRef.current || !textRef.current) return;
    const getWidth = (dom: HTMLDivElement) => dom.getBoundingClientRect().width;
    const textWidth = getWidth(textRef.current);
    const iconWidth = getWidth(iconRef.current);
    setWidth({
      full: textWidth + iconWidth,
      icon: iconWidth,
    });
  }

  return (
    <div
      className={clsx(styles["chat-input-action"], "clickable")}
      onClick={() => {
        props.onClick();
        setTimeout(updateWidth, 1);
      }}
      onMouseEnter={updateWidth}
      onTouchStart={updateWidth}
      style={
        {
          "--icon-width": `${width.icon}px`,
          "--full-width": `${width.full}px`,
        } as React.CSSProperties
      }
    >
      <div ref={iconRef} className={styles["icon"]}>
        {props.icon}
      </div>
      <div className={styles["text"]} ref={textRef}>
        {props.text}
      </div>
    </div>
  );
}

function useScrollToBottom(
  scrollRef: RefObject<HTMLDivElement>,
  detach: boolean = false,
  messages: ChatMessage[],
) {
  // for auto-scroll
  const [autoScroll, setAutoScroll] = useState(true);
  const scrollDomToBottom = useCallback(() => {
    const dom = scrollRef.current;
    if (dom) {
      requestAnimationFrame(() => {
        setAutoScroll(true);
        dom.scrollTo(0, dom.scrollHeight);
      });
    }
  }, [scrollRef]);

  // auto scroll
  useEffect(() => {
    if (autoScroll && !detach) {
      scrollDomToBottom();
    }
  });

  // auto scroll when messages length changes
  const lastMessagesLength = useRef(messages.length);
  useEffect(() => {
    if (messages.length > lastMessagesLength.current && !detach) {
      scrollDomToBottom();
    }
    lastMessagesLength.current = messages.length;
  }, [messages.length, detach, scrollDomToBottom]);

  return {
    scrollRef,
    autoScroll,
    setAutoScroll,
    scrollDomToBottom,
  };
}

export function ChatActions(props: {
  uploadImage: () => void;
  showPromptModal: () => void;
  scrollToBottom: () => void;
  showPromptHints: () => void;
  hitBottom: boolean;
  uploading: boolean;
  setShowShortcutKeyModal: React.Dispatch<React.SetStateAction<boolean>>;
  setUserInput: (input: string) => void;
  setShowChatSidePanel: React.Dispatch<React.SetStateAction<boolean>>;
  onSend: () => void;
  canSend: boolean;
}) {
  const config = useAppConfig();
  const navigate = useNavigate();
  const chatStore = useChatStore();
  const pluginStore = usePluginStore();
  const session = chatStore.currentSession();

  // switch themes
  const theme = config.theme;

  function nextTheme() {
    const themes = [Theme.Auto, Theme.Light, Theme.Dark];
    const themeIndex = themes.indexOf(theme);
    const nextIndex = (themeIndex + 1) % themes.length;
    const nextTheme = themes[nextIndex];
    config.update((config) => (config.theme = nextTheme));
  }

  // stop all responses
  const couldStop = ChatControllerPool.hasPending();
  const stopAll = () => ChatControllerPool.stopAll();

  // switch model
  const currentModel = session.mask.modelConfig.model;
  const currentProviderName =
    session.mask.modelConfig?.providerName || ServiceProvider.OpenAI;
  const allModels = useAllModels();
  const models = useMemo(() => {
    const filteredModels = allModels.filter((m) => m.available);
    const defaultModel = filteredModels.find((m) => m.isDefault);

    if (defaultModel) {
      const arr = [
        defaultModel,
        ...filteredModels.filter((m) => m !== defaultModel),
      ];
      return arr;
    } else {
      return filteredModels;
    }
  }, [allModels]);
  const currentModelName = useMemo(() => {
    const model = models.find(
      (m) =>
        m.name == currentModel &&
        m?.provider?.providerName == currentProviderName,
    );
    return model?.displayName ?? currentModel;
  }, [models, currentModel, currentProviderName]);
  const [showModelSelector, setShowModelSelector] = useState(false);
  const [showPluginSelector, setShowPluginSelector] = useState(false);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [mcpCount, setMcpCount] = useState<number>(0);
  const [mcpEnabled, setMcpEnabled] = useState(false);

  const [showSizeSelector, setShowSizeSelector] = useState(false);
  const [showQualitySelector, setShowQualitySelector] = useState(false);
  const [showStyleSelector, setShowStyleSelector] = useState(false);
  const modelSizes = getModelSizes(currentModel);
  const modelQualities = getModelQualities(currentModel);
  const dalle3Styles: DalleStyle[] = ["vivid", "natural"];
  // show what will be sent: the saved option if this model accepts it
  const currentSize =
    pickImageOption(modelSizes, session.mask.modelConfig?.size) ??
    ("1024x1024" as ModelSize);
  const currentQuality =
    pickImageOption(modelQualities, session.mask.modelConfig?.quality) ??
    "standard";
  const currentStyle = session.mask.modelConfig?.style ?? "vivid";

  const isMobileScreen = useMobileScreen();
  const activePluginCount = session.mask?.plugin?.length ?? 0;

  useEffect(() => {
    const checkMcpStatus = async () => {
      const enabled = await isMcpEnabled();
      setMcpEnabled(enabled);
      if (enabled) {
        const count = await getAvailableClientsCount();
        setMcpCount(count);
      }
    };
    checkMcpStatus();
  }, []);

  useEffect(() => {
    // if current model is not available
    // switch to first available model
    const isUnavailableModel = !models.some((m) => m.name === currentModel);
    if (isUnavailableModel && models.length > 0) {
      // show next model to default model if exist
      let nextModel = models.find((model) => model.isDefault) || models[0];
      chatStore.updateTargetSession(session, (session) => {
        session.mask.modelConfig.model = nextModel.name;
        session.mask.modelConfig.providerName = nextModel?.provider
          ?.providerName as ServiceProvider;
      });
      showToast(
        nextModel?.provider?.providerName == "ByteDance"
          ? nextModel.displayName
          : nextModel.name,
      );
    }
  }, [chatStore, currentModel, models, session]);

  const plusMenuItems: ActionMenuItem[] = [
    {
      key: "upload",
      label: Locale.Chat.InputActions.UploadFile,
      icon: props.uploading ? <LoadingButtonIcon /> : <ImageIcon />,
      onClick: props.uploadImage,
    },
    {
      key: "prompt",
      label: Locale.Chat.InputActions.Prompt,
      icon: <PromptIcon />,
      onClick: props.showPromptHints,
    },
    {
      key: "settings",
      label: Locale.Chat.InputActions.Settings,
      icon: <SettingsIcon />,
      onClick: props.showPromptModal,
    },
    {
      key: "masks",
      label: Locale.Chat.InputActions.Masks,
      icon: <MaskIcon />,
      onClick: () => navigate(Path.Masks),
    },
    ...(supportsCustomSize(currentModel)
      ? [
          {
            key: "size",
            label: `${currentSize}`,
            icon: <SizeIcon />,
            onClick: () => setShowSizeSelector(true),
          },
        ]
      : []),
    ...(modelQualities.length > 0
      ? [
          {
            key: "quality",
            label: `${currentQuality}`,
            icon: <QualityIcon />,
            onClick: () => setShowQualitySelector(true),
          },
        ]
      : []),
    ...(isDalle3(currentModel)
      ? [
          {
            key: "style",
            label: `${currentStyle}`,
            icon: <StyleIcon />,
            onClick: () => setShowStyleSelector(true),
          },
        ]
      : []),
    ...(mcpEnabled
      ? [
          {
            key: "mcp",
            label: `MCP${mcpCount ? ` (${mcpCount})` : ""}`,
            icon: <McpToolIcon />,
            onClick: () => navigate(Path.McpMarket),
          },
        ]
      : []),
    ...(config.realtimeConfig.enable
      ? [
          {
            key: "realtime",
            label: "Realtime Chat",
            icon: <HeadphoneIcon />,
            onClick: () => props.setShowChatSidePanel(true),
          },
        ]
      : []),
    ...(!isMobileScreen
      ? [
          {
            key: "shortcuts",
            label: Locale.Chat.ShortcutKey.Title,
            icon: <ShortcutkeyIcon />,
            onClick: () => props.setShowShortcutKeyModal(true),
          },
        ]
      : []),
    {
      key: "theme",
      label: Locale.Chat.InputActions.Theme[theme],
      icon:
        theme === Theme.Auto ? (
          <AutoIcon />
        ) : theme === Theme.Light ? (
          <LightIcon />
        ) : (
          <DarkIcon />
        ),
      onClick: nextTheme,
    },
    {
      key: "clear",
      label: Locale.Chat.InputActions.Clear,
      icon: <BreakIcon />,
      dividerBefore: true,
      onClick: () => {
        chatStore.updateTargetSession(session, (session) => {
          if (session.clearContextIndex === session.messages.length) {
            session.clearContextIndex = undefined;
          } else {
            session.clearContextIndex = session.messages.length;
            session.memoryPrompt = ""; // will clear memory
          }
        });
      },
    },
  ];

  return (
    <div className={styles["chat-input-toolbar"]}>
      <div className={styles["chat-input-toolbar-left"]}>
        <button
          type="button"
          className={clsx(styles["capsule-icon-btn"], {
            "no-dark": !props.uploading,
            [styles["capsule-plus-open"]]: showPlusMenu,
          })}
          title="More actions"
          aria-label="More actions"
          onClick={() => setShowPlusMenu(true)}
        >
          {props.uploading ? <LoadingButtonIcon /> : <GeminiPlusIcon />}
        </button>

        <button
          type="button"
          className={clsx(styles["capsule-pill-btn"], {
            [styles["capsule-pill-active"]]: activePluginCount > 0,
          })}
          onClick={() => setShowPluginSelector(true)}
          title={Locale.Chat.InputActions.Tools}
        >
          <span className={styles["capsule-pill-icon"]}>
            <ToolsIcon />
          </span>
          <span className={styles["capsule-pill-text"]}>
            {Locale.Chat.InputActions.Tools}
            {activePluginCount > 0 ? ` (${activePluginCount})` : ""}
          </span>
        </button>
      </div>

      <div className={styles["chat-input-toolbar-right"]}>
        <button
          type="button"
          className={clsx(styles["capsule-pill-btn"], "no-dark", {
            [styles["capsule-chevron-open"]]: showModelSelector,
          })}
          onClick={() => setShowModelSelector(true)}
          title={currentModelName}
        >
          <span className={styles["capsule-pill-text"]}>
            {currentModelName}
          </span>
          <GeminiChevronIcon />
        </button>

        {couldStop ? (
          <button
            type="button"
            className={clsx(
              styles["chat-input-send-btn"],
              styles["chat-input-stop-btn"],
              "no-dark",
            )}
            onClick={stopAll}
            title={Locale.Chat.InputActions.Stop}
            aria-label={Locale.Chat.InputActions.Stop}
          >
            <GeminiStopIcon />
          </button>
        ) : (
          <button
            type="button"
            className={clsx(
              styles["chat-input-send-btn"],
              { [styles["chat-input-send-empty"]]: !props.canSend },
              "no-dark",
            )}
            onClick={props.onSend}
            title={Locale.Chat.Send}
            aria-label={Locale.Chat.Send}
          >
            <GeminiSendIcon />
          </button>
        )}
      </div>

      {showPlusMenu && (
        <ActionMenu
          items={plusMenuItems}
          onClose={() => setShowPlusMenu(false)}
        />
      )}

      {showModelSelector && (
        <Selector
          title={Locale.Settings.Channel.Modal.ModelTab}
          searchable
          searchPlaceholder={Locale.Settings.Channel.Models.Search}
          defaultSelectedValue={`${currentModel}@${currentProviderName}`}
          items={models.map((m) => ({
            title: `${m.displayName}${
              m?.provider?.providerName
                ? " (" + m?.provider?.providerName + ")"
                : ""
            }`,
            subTitle: capsLabel(m.name, m?.provider?.providerName),
            value: `${m.name}@${m?.provider?.providerName}`,
          }))}
          onClose={() => setShowModelSelector(false)}
          onSelection={(s) => {
            if (s.length === 0) return;
            const [model, providerName] = getModelProvider(s[0]);
            chatStore.updateTargetSession(session, (session) => {
              session.mask.modelConfig.model = model as ModelType;
              session.mask.modelConfig.providerName =
                providerName as ServiceProvider;
              session.mask.syncGlobalConfig = false;
            });
            if (providerName == "ByteDance") {
              const selectedModel = models.find(
                (m) =>
                  m.name == model && m?.provider?.providerName == providerName,
              );
              showToast(selectedModel?.displayName ?? "");
            } else {
              showToast(model);
            }
          }}
        />
      )}

      {showSizeSelector && (
        <Selector
          title="Image size"
          defaultSelectedValue={currentSize}
          items={modelSizes.map((m) => ({
            title: m,
            value: m,
          }))}
          onClose={() => setShowSizeSelector(false)}
          onSelection={(s) => {
            if (s.length === 0) return;
            const size = s[0];
            chatStore.updateTargetSession(session, (session) => {
              session.mask.modelConfig.size = size;
            });
            showToast(size);
          }}
        />
      )}

      {showQualitySelector && (
        <Selector
          title="Image quality"
          defaultSelectedValue={currentQuality}
          items={modelQualities.map((m) => ({
            title: m,
            value: m,
          }))}
          onClose={() => setShowQualitySelector(false)}
          onSelection={(q) => {
            if (q.length === 0) return;
            const quality = q[0];
            chatStore.updateTargetSession(session, (session) => {
              session.mask.modelConfig.quality = quality;
            });
            showToast(quality);
          }}
        />
      )}

      {showStyleSelector && (
        <Selector
          title={Locale.SdPanel.ImageStyle}
          defaultSelectedValue={currentStyle}
          items={dalle3Styles.map((m) => ({
            title: m,
            value: m,
          }))}
          onClose={() => setShowStyleSelector(false)}
          onSelection={(s) => {
            if (s.length === 0) return;
            const style = s[0];
            chatStore.updateTargetSession(session, (session) => {
              session.mask.modelConfig.style = style;
            });
            showToast(style);
          }}
        />
      )}

      {showPluginSelector && (
        <Selector
          title={Locale.Chat.InputActions.Tools}
          multiple
          defaultSelectedValue={chatStore.currentSession().mask?.plugin}
          items={[
            {
              title: Locale.Chat.InputActions.WebSearch,
              value: WEB_SEARCH_PLUGIN_ID,
            },
            {
              title: Locale.Chat.InputActions.CodeExecution,
              value: CODE_EXECUTION_PLUGIN_ID,
            },
            ...pluginStore.getAll().map((item) => ({
              title: `${item?.title}@${item?.version}`,
              value: item?.id,
            })),
          ]}
          onClose={() => setShowPluginSelector(false)}
          onSelection={(s) => {
            chatStore.updateTargetSession(session, (session) => {
              session.mask.plugin = s as string[];
            });
          }}
        />
      )}
    </div>
  );
}

export function EditMessageModal(props: { onClose: () => void }) {
  const chatStore = useChatStore();
  const session = chatStore.currentSession();
  const [messages, setMessages] = useState(session.messages.slice());

  return (
    <div className="modal-mask">
      <Modal
        title={Locale.Chat.EditMessage.Title}
        onClose={props.onClose}
        actions={[
          <IconButton
            text={Locale.UI.Cancel}
            icon={<CancelIcon />}
            key="cancel"
            onClick={() => {
              props.onClose();
            }}
          />,
          <IconButton
            type="primary"
            text={Locale.UI.Confirm}
            icon={<ConfirmIcon />}
            key="ok"
            onClick={() => {
              chatStore.updateTargetSession(
                session,
                (session) => (session.messages = messages),
              );
              props.onClose();
            }}
          />,
        ]}
      >
        <List>
          <ListItem
            title={Locale.Chat.EditMessage.Topic.Title}
            subTitle={Locale.Chat.EditMessage.Topic.SubTitle}
          >
            <input
              type="text"
              value={session.topic}
              onInput={(e) =>
                chatStore.updateTargetSession(
                  session,
                  (session) => (session.topic = e.currentTarget.value),
                )
              }
            ></input>
          </ListItem>
        </List>
        <ContextPrompts
          context={messages}
          updateContext={(updater) => {
            const newMessages = messages.slice();
            updater(newMessages);
            setMessages(newMessages);
          }}
        />
      </Modal>
    </div>
  );
}

export function DeleteImageButton(props: { deleteImage: () => void }) {
  return (
    <div className={styles["delete-image"]} onClick={props.deleteImage}>
      <DeleteIcon />
    </div>
  );
}

export function ShortcutKeyModal(props: { onClose: () => void }) {
  const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
  const shortcuts = [
    {
      title: Locale.Chat.ShortcutKey.newChat,
      keys: isMac ? ["⌘", "Shift", "O"] : ["Ctrl", "Shift", "O"],
    },
    { title: Locale.Chat.ShortcutKey.focusInput, keys: ["Shift", "Esc"] },
    {
      title: Locale.Chat.ShortcutKey.copyLastCode,
      keys: isMac ? ["⌘", "Shift", ";"] : ["Ctrl", "Shift", ";"],
    },
    {
      title: Locale.Chat.ShortcutKey.copyLastMessage,
      keys: isMac ? ["⌘", "Shift", "C"] : ["Ctrl", "Shift", "C"],
    },
    {
      title: Locale.Chat.ShortcutKey.showShortcutKey,
      keys: isMac ? ["⌘", "/"] : ["Ctrl", "/"],
    },
    {
      title: Locale.Chat.ShortcutKey.clearContext,
      keys: isMac
        ? ["⌘", "Shift", "backspace"]
        : ["Ctrl", "Shift", "backspace"],
    },
  ];
  return (
    <div className="modal-mask">
      <Modal
        title={Locale.Chat.ShortcutKey.Title}
        onClose={props.onClose}
        actions={[
          <IconButton
            type="primary"
            text={Locale.UI.Confirm}
            icon={<ConfirmIcon />}
            key="ok"
            onClick={() => {
              props.onClose();
            }}
          />,
        ]}
      >
        <div className={styles["shortcut-key-container"]}>
          <div className={styles["shortcut-key-grid"]}>
            {shortcuts.map((shortcut, index) => (
              <div key={index} className={styles["shortcut-key-item"]}>
                <div className={styles["shortcut-key-title"]}>
                  {shortcut.title}
                </div>
                <div className={styles["shortcut-key-keys"]}>
                  {shortcut.keys.map((key, i) => (
                    <div key={i} className={styles["shortcut-key"]}>
                      <span>{key}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}

function _Chat() {
  type RenderMessage = ChatMessage & { preview?: boolean };

  const chatStore = useChatStore();
  const session = chatStore.currentSession();
  const config = useAppConfig();
  const fontSize = config.fontSize;
  const fontFamily = config.fontFamily;

  const [showExport, setShowExport] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [userInput, setUserInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const { submitKey, shouldSubmit } = useSubmitHandler();
  const scrollRef = useRef<HTMLDivElement>(null);
  const isScrolledToBottom = scrollRef?.current
    ? Math.abs(
        scrollRef.current.scrollHeight -
          (scrollRef.current.scrollTop + scrollRef.current.clientHeight),
      ) <= 1
    : false;
  const isAttachWithTop = useMemo(() => {
    const lastMessage = scrollRef.current?.lastElementChild as HTMLElement;
    // if scrolllRef is not ready or no message, return false
    if (!scrollRef?.current || !lastMessage) return false;
    const topDistance =
      lastMessage!.getBoundingClientRect().top -
      scrollRef.current.getBoundingClientRect().top;
    // leave some space for user question
    return topDistance < 100;
  }, [scrollRef?.current?.scrollHeight]);

  const isTyping = userInput !== "";

  // if user is typing, should auto scroll to bottom
  // if user is not typing, should auto scroll to bottom only if already at bottom
  const { setAutoScroll, scrollDomToBottom } = useScrollToBottom(
    scrollRef,
    (isScrolledToBottom || isAttachWithTop) && !isTyping,
    session.messages,
  );
  const [hitBottom, setHitBottom] = useState(true);
  const isMobileScreen = useMobileScreen();
  const navigate = useNavigate();
  const [attachImages, setAttachImages] = useState<string[]>([]);
  const [attachFiles, setAttachFiles] = useState<FileContent[]>([]);
  const [uploading, setUploading] = useState(false);

  // prompt hints
  const promptStore = usePromptStore();
  const [promptHints, setPromptHints] = useState<RenderPrompt[]>([]);
  const onSearch = useDebouncedCallback(
    (text: string) => {
      const matchedPrompts = promptStore.search(text);
      setPromptHints(matchedPrompts);
    },
    100,
    { leading: true, trailing: true },
  );

  // auto grow input
  const [inputRows, setInputRows] = useState(2);
  const measure = useDebouncedCallback(
    () => {
      const rows = inputRef.current ? autoGrowTextArea(inputRef.current) : 1;
      const inputRows = Math.min(
        20,
        Math.max(2 + Number(!isMobileScreen), rows),
      );
      setInputRows(inputRows);
    },
    100,
    {
      leading: true,
      trailing: true,
    },
  );

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(measure, [userInput]);

  // chat commands shortcuts
  const chatCommands = useChatCommand({
    new: () => chatStore.newSession(),
    newm: () => navigate(Path.NewChat),
    prev: () => chatStore.nextSession(-1),
    next: () => chatStore.nextSession(1),
    clear: () =>
      chatStore.updateTargetSession(
        session,
        (session) => (session.clearContextIndex = session.messages.length),
      ),
    fork: () => chatStore.forkSession(),
    del: () => chatStore.deleteSession(chatStore.currentSessionIndex),
  });

  // only search prompts when user input is short
  const SEARCH_TEXT_LIMIT = 30;
  const onInput = (text: string) => {
    setUserInput(text);
    const n = text.trim().length;

    // clear search results
    if (n === 0) {
      setPromptHints([]);
    } else if (text.match(ChatCommandPrefix)) {
      setPromptHints(chatCommands.search(text));
    } else if (!config.disablePromptHint && n < SEARCH_TEXT_LIMIT) {
      // check if need to trigger auto completion
      if (text.startsWith("/")) {
        let searchText = text.slice(1);
        onSearch(searchText);
      }
    }
  };

  const doSubmit = (userInput: string) => {
    if (
      userInput.trim() === "" &&
      isEmpty(attachImages) &&
      isEmpty(attachFiles)
    )
      return;
    const matchCommand = chatCommands.match(userInput);
    if (matchCommand.matched) {
      setUserInput("");
      setPromptHints([]);
      matchCommand.invoke();
      return;
    }
    setIsLoading(true);
    chatStore
      .onUserInput(userInput, attachImages, false, attachFiles)
      .then(() => setIsLoading(false));
    setAttachImages([]);
    setAttachFiles([]);
    chatStore.setLastInput(userInput);
    setUserInput("");
    setPromptHints([]);
    if (!isMobileScreen) inputRef.current?.focus();
    setAutoScroll(true);
  };

  const onPromptSelect = (prompt: RenderPrompt) => {
    setTimeout(() => {
      setPromptHints([]);

      const matchedChatCommand = chatCommands.match(prompt.content);
      if (matchedChatCommand.matched) {
        // if user is selecting a chat command, just trigger it
        matchedChatCommand.invoke();
        setUserInput("");
      } else {
        // or fill the prompt
        setUserInput(prompt.content);
      }
      inputRef.current?.focus();
    }, 30);
  };

  // stop response
  const onUserStop = (messageId: string) => {
    ChatControllerPool.stop(session.id, messageId);
  };

  useEffect(() => {
    chatStore.updateTargetSession(session, (session) => {
      const stopTiming = Date.now() - REQUEST_TIMEOUT_MS;
      session.messages.forEach((m) => {
        // nothing streams into it any more, the page was reloaded or closed mid-reply
        if (m.streaming && !ChatControllerPool.has(session.id, m.id)) {
          m.streaming = false;
          m.interrupted = true;
        }

        // check if should stop all stale messages
        if (m.isError || new Date(m.date).getTime() < stopTiming) {
          if (m.streaming) {
            m.streaming = false;
          }

          if (m.content.length === 0) {
            m.isError = true;
            m.content = prettyObject({
              error: true,
              message: "empty response",
            });
          }
        }
      });

      // auto sync mask config from global config
      if (session.mask.syncGlobalConfig) {
        console.log("[Mask] syncing from global, name = ", session.mask.name);
        session.mask.modelConfig = { ...config.modelConfig };
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // check if should send message
  const onInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // if ArrowUp and no userInput, fill with last input
    if (
      e.key === "ArrowUp" &&
      userInput.length <= 0 &&
      !(e.metaKey || e.altKey || e.ctrlKey)
    ) {
      setUserInput(chatStore.lastInput ?? "");
      e.preventDefault();
      return;
    }
    if (shouldSubmit(e) && promptHints.length === 0) {
      doSubmit(userInput);
      e.preventDefault();
    }
  };
  const onRightClick = (e: any, message: ChatMessage) => {
    // copy to clipboard
    if (selectOrCopy(e.currentTarget, getMessageTextContent(message))) {
      if (userInput.length === 0) {
        setUserInput(getMessageTextContent(message));
      }

      e.preventDefault();
    }
  };

  const deleteMessage = (msgId?: string) => {
    chatStore.updateTargetSession(
      session,
      (session) =>
        (session.messages = session.messages.filter((m) => m.id !== msgId)),
    );
  };

  const onDelete = (msgId: string) => {
    deleteMessage(msgId);
  };

  const onResend = (message: ChatMessage) => {
    // when it is resending a message
    // 1. for a user's message, find the next bot response
    // 2. for a bot's message, find the last user's input
    // 3. delete original user input and bot's message
    // 4. resend the user's input

    const resendingIndex = session.messages.findIndex(
      (m) => m.id === message.id,
    );

    if (resendingIndex < 0 || resendingIndex >= session.messages.length) {
      console.error("[Chat] failed to find resending message", message);
      return;
    }

    let userMessage: ChatMessage | undefined;
    let botMessage: ChatMessage | undefined;

    if (message.role === "assistant") {
      // if it is resending a bot's message, find the user input for it
      botMessage = message;
      for (let i = resendingIndex; i >= 0; i -= 1) {
        if (session.messages[i].role === "user") {
          userMessage = session.messages[i];
          break;
        }
      }
    } else if (message.role === "user") {
      // if it is resending a user's input, find the bot's response
      userMessage = message;
      for (let i = resendingIndex; i < session.messages.length; i += 1) {
        if (session.messages[i].role === "assistant") {
          botMessage = session.messages[i];
          break;
        }
      }
    }

    if (userMessage === undefined) {
      console.error("[Chat] failed to resend", message);
      return;
    }

    // delete the original messages
    deleteMessage(userMessage.id);
    deleteMessage(botMessage?.id);

    // resend the message
    setIsLoading(true);
    const textContent = getMessageTextContent(userMessage);
    const images = getMessageImages(userMessage);
    const files = getMessageFiles(userMessage);
    chatStore
      .onUserInput(textContent, images, false, files)
      .then(() => setIsLoading(false));
    inputRef.current?.focus();
  };

  const onContinue = (message: ChatMessage) => {
    // no answer arrived before it was cut off, so there is nothing to continue from
    if (!withoutThinking(getMessageTextContent(message))) {
      onResend(message);
      return;
    }
    chatStore.continueMessage(message.id);
  };

  const onPinMessage = (message: ChatMessage) => {
    chatStore.updateTargetSession(session, (session) =>
      session.mask.context.push(message),
    );

    showToast(Locale.Chat.Actions.PinToastContent, {
      text: Locale.Chat.Actions.PinToastAction,
      onClick: () => {
        setShowPromptModal(true);
      },
    });
  };

  const accessStore = useAccessStore();
  const [speechStatus, setSpeechStatus] = useState(false);
  const [speechLoading, setSpeechLoading] = useState(false);

  async function openaiSpeech(text: string) {
    if (speechStatus) {
      ttsPlayer.stop();
      setSpeechStatus(false);
    } else {
      var api: ClientApi;
      api = new ClientApi(ModelProvider.GPT);
      const config = useAppConfig.getState();
      setSpeechLoading(true);
      ttsPlayer.init();
      let audioBuffer: ArrayBuffer;
      const { markdownToTxt } = require("markdown-to-txt");
      const textContent = markdownToTxt(text);
      if (config.ttsConfig.engine !== DEFAULT_TTS_ENGINE) {
        const edgeVoiceName = accessStore.edgeVoiceName();
        const tts = new MsEdgeTTS();
        await tts.setMetadata(
          edgeVoiceName,
          OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
        );
        audioBuffer = await tts.toArrayBuffer(textContent);
      } else {
        audioBuffer = await api.llm.speech({
          model: config.ttsConfig.model,
          input: textContent,
          voice: config.ttsConfig.voice,
          speed: config.ttsConfig.speed,
        });
      }
      setSpeechStatus(true);
      ttsPlayer
        .play(audioBuffer, () => {
          setSpeechStatus(false);
        })
        .catch((e) => {
          console.error("[OpenAI Speech]", e);
          showToast(prettyObject(e));
          setSpeechStatus(false);
        })
        .finally(() => setSpeechLoading(false));
    }
  }

  const context: RenderMessage[] = useMemo(() => {
    return session.mask.hideContext ? [] : session.mask.context.slice();
  }, [session.mask.context, session.mask.hideContext]);

  if (
    context.length === 0 &&
    session.messages.at(0)?.content !== BOT_HELLO.content
  ) {
    const copiedHello = Object.assign({}, BOT_HELLO);
    if (!accessStore.isAuthorized()) {
      copiedHello.content = Locale.Error.Unauthorized;
    }
    context.push(copiedHello);
  }

  // every message except this one folds when too long
  const latestMessageId = session.messages.at(-1)?.id;

  // preview messages
  const renderMessages = useMemo(() => {
    return context
      .concat(session.messages as RenderMessage[])
      .concat(
        isLoading
          ? [
              {
                ...createMessage({
                  role: "assistant",
                  content: "……",
                }),
                preview: true,
              },
            ]
          : [],
      )
      .concat(
        userInput.length > 0 && config.sendPreviewBubble
          ? [
              {
                ...createMessage({
                  role: "user",
                  content: userInput,
                }),
                preview: true,
              },
            ]
          : [],
      );
  }, [
    config.sendPreviewBubble,
    context,
    isLoading,
    session.messages,
    userInput,
  ]);

  const [msgRenderIndex, _setMsgRenderIndex] = useState(
    Math.max(0, renderMessages.length - CHAT_PAGE_SIZE),
  );

  function setMsgRenderIndex(newIndex: number) {
    newIndex = Math.min(renderMessages.length - CHAT_PAGE_SIZE, newIndex);
    newIndex = Math.max(0, newIndex);
    _setMsgRenderIndex(newIndex);
  }

  const messages = useMemo(() => {
    const endRenderIndex = Math.min(
      msgRenderIndex + 3 * CHAT_PAGE_SIZE,
      renderMessages.length,
    );
    return renderMessages.slice(msgRenderIndex, endRenderIndex);
  }, [msgRenderIndex, renderMessages]);

  const onChatBodyScroll = (e: HTMLElement) => {
    const bottomHeight = e.scrollTop + e.clientHeight;
    const edgeThreshold = e.clientHeight;

    const isTouchTopEdge = e.scrollTop <= edgeThreshold;
    const isTouchBottomEdge = bottomHeight >= e.scrollHeight - edgeThreshold;
    const isHitBottom =
      bottomHeight >= e.scrollHeight - (isMobileScreen ? 4 : 10);

    const prevPageMsgIndex = msgRenderIndex - CHAT_PAGE_SIZE;
    const nextPageMsgIndex = msgRenderIndex + CHAT_PAGE_SIZE;

    if (isTouchTopEdge && !isTouchBottomEdge) {
      setMsgRenderIndex(prevPageMsgIndex);
    } else if (isTouchBottomEdge) {
      setMsgRenderIndex(nextPageMsgIndex);
    }

    setHitBottom(isHitBottom);
    setAutoScroll(isHitBottom);
  };

  function scrollToBottom() {
    setMsgRenderIndex(renderMessages.length - CHAT_PAGE_SIZE);
    scrollDomToBottom();
  }

  // clear context index = context length + index in messages
  const clearContextIndex =
    (session.clearContextIndex ?? -1) >= 0
      ? session.clearContextIndex! + context.length - msgRenderIndex
      : -1;

  const [showPromptModal, setShowPromptModal] = useState(false);

  const clientConfig = useMemo(() => getClientConfig(), []);

  const autoFocus = !isMobileScreen; // wont auto focus on mobile screen
  const showMaxIcon = !isMobileScreen && !clientConfig?.isApp;

  useCommand({
    fill: setUserInput,
    submit: (text) => {
      doSubmit(text);
    },
    code: (text) => {
      if (accessStore.disableFastLink) return;
      console.log("[Command] got code from url: ", text);
      showConfirm(Locale.URLCommand.Code + `code = ${text}`).then((res) => {
        if (res) {
          accessStore.update((access) => (access.accessCode = text));
        }
      });
    },
    settings: (text) => {
      if (accessStore.disableFastLink) return;

      try {
        const payload = JSON.parse(text) as {
          key?: string;
          url?: string;
        };

        console.log("[Command] got settings from url: ", payload);

        if (payload.key || payload.url) {
          showConfirm(
            Locale.URLCommand.Settings +
              `\n${JSON.stringify(payload, null, 4)}`,
          ).then((res) => {
            if (!res) return;
            if (payload.key) {
              accessStore.update(
                (access) => (access.openaiApiKey = payload.key!),
              );
            }
            if (payload.url) {
              accessStore.update((access) => (access.openaiUrl = payload.url!));
            }
            accessStore.update((access) => (access.useCustomConfig = true));
          });
        }
      } catch {
        console.error("[Command] failed to get settings from url: ", text);
      }
    },
  });

  // edit / insert message modal
  const [isEditingMessage, setIsEditingMessage] = useState(false);

  // remember unfinished input
  useEffect(() => {
    // try to load from local storage
    const key = UNFINISHED_INPUT(session.id);
    const mayBeUnfinishedInput = localStorage.getItem(key);
    if (mayBeUnfinishedInput && userInput.length === 0) {
      setUserInput(mayBeUnfinishedInput);
      localStorage.removeItem(key);
    }

    const dom = inputRef.current;
    return () => {
      localStorage.setItem(key, dom?.value ?? "");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // any model takes any attachment: what it can't read natively is sent as text
  function filterAttachable(files: File[]) {
    return {
      images: files.filter((f) => f.type.startsWith("image/")),
      documents: files.filter(isDocumentFile),
    };
  }

  async function addAttachments(images: File[], documents: File[]) {
    setUploading(true);
    try {
      const imageUrls = await Promise.all(images.map(uploadImageRemote));
      setAttachImages((prev) => [...prev, ...imageUrls].slice(0, 3));

      const files: FileContent[] = [];
      for (const file of documents) {
        if (file.size > MAX_FILE_BYTES) {
          showToast(Locale.Chat.FileTooLarge(file.name));
          continue;
        }
        try {
          files.push({
            filename: file.name,
            // pdfs are also kept whole for models that read them natively
            file_data: isPdfFile(file)
              ? await readFileAsDataUrl(file)
              : undefined,
            text: await extractFileText(file),
          });
        } catch (e) {
          console.error("[Chat] failed to read file", e);
          showToast(Locale.Chat.FileReadFailed(file.name));
        }
      }
      setAttachFiles((prev) => [...prev, ...files].slice(0, 3));
    } finally {
      setUploading(false);
    }
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const { images, documents } = filterAttachable(
      Array.from(event.clipboardData.files),
    );
    if (images.length === 0 && documents.length === 0) return;
    event.preventDefault();
    addAttachments(images, documents);
  };

  function uploadImage() {
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = `image/png, image/jpeg, image/webp, image/heic, image/heif,${DOCUMENT_ACCEPT}`;
    fileInput.multiple = true;
    fileInput.onchange = (event: any) => {
      const { images, documents } = filterAttachable(
        Array.from(event.target.files),
      );
      addAttachments(images, documents);
    };
    fileInput.click();
  }

  // 快捷键 shortcut keys
  const [showShortcutKeyModal, setShowShortcutKeyModal] = useState(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [activeMessageMenu, setActiveMessageMenu] = useState<{
    message: ChatMessage;
    index: number;
  } | null>(null);

  const onEditMessage = async (message: ChatMessage) => {
    const newMessage = await showPrompt(
      Locale.Chat.Actions.Edit,
      getMessageTextContent(message),
      10,
    );
    let newContent: string | MultimodalContent[] = newMessage;
    const images = getMessageImages(message);
    const files = getMessageFiles(message);
    if (images.length > 0 || files.length > 0) {
      newContent = [{ type: "text", text: newMessage }];
      for (let i = 0; i < images.length; i++) {
        newContent.push({
          type: "image_url",
          image_url: {
            url: images[i],
          },
        });
      }
      for (const file of files) {
        newContent.push({ type: "file", file });
      }
    }
    chatStore.updateTargetSession(session, (session) => {
      const m = session.mask.context
        .concat(session.messages)
        .find((m) => m.id === message.id);
      if (m) {
        m.content = newContent;
      }
    });
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // 打开新聊天 command + shift + o
      if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "o"
      ) {
        event.preventDefault();
        setTimeout(() => {
          chatStore.newSession();
          navigate(Path.Chat);
        }, 10);
      }
      // 聚焦聊天输入 shift + esc
      else if (event.shiftKey && event.key.toLowerCase() === "escape") {
        event.preventDefault();
        inputRef.current?.focus();
      }
      // 复制最后一个代码块 command + shift + ;
      else if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.code === "Semicolon"
      ) {
        event.preventDefault();
        const copyCodeButton =
          document.querySelectorAll<HTMLElement>(".copy-code-button");
        if (copyCodeButton.length > 0) {
          copyCodeButton[copyCodeButton.length - 1].click();
        }
      }
      // 复制最后一个回复 command + shift + c
      else if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "c"
      ) {
        event.preventDefault();
        const lastNonUserMessage = messages
          .filter((message) => message.role !== "user")
          .pop();
        if (lastNonUserMessage) {
          const lastMessageContent = getMessageTextContent(lastNonUserMessage);
          copyToClipboard(lastMessageContent);
        }
      }
      // 展示快捷键 command + /
      else if ((event.metaKey || event.ctrlKey) && event.key === "/") {
        event.preventDefault();
        setShowShortcutKeyModal(true);
      }
      // 清除上下文 command + shift + backspace
      else if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === "backspace"
      ) {
        event.preventDefault();
        chatStore.updateTargetSession(session, (session) => {
          if (session.clearContextIndex === session.messages.length) {
            session.clearContextIndex = undefined;
          } else {
            session.clearContextIndex = session.messages.length;
            session.memoryPrompt = ""; // will clear memory
          }
        });
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [messages, chatStore, navigate, session]);

  const [showChatSidePanel, setShowChatSidePanel] = useState(false);
  const [dismissedBubbleWrapId, setDismissedBubbleWrapId] = useState<
    string | null
  >(null);
  const lastSessionMsg = session.messages[session.messages.length - 1];
  const isStreamingAssistant =
    lastSessionMsg?.role === "assistant" && Boolean(lastSessionMsg.streaming);
  const rawStreamingText = isStreamingAssistant
    ? getMessageTextContent(lastSessionMsg)
    : "";
  const hasStreamingAnswer =
    withoutThinking(rawStreamingText).length > 0 ||
    Boolean(
      lastSessionMsg?.tools?.some(
        (t) => !t.inThinking && (t.images?.length || t.html?.length),
      ),
    );
  const isBubbleWrapThinking =
    isStreamingAssistant &&
    rawStreamingText.startsWith("> ") &&
    !hasStreamingAnswer;
  const showWaitingInteraction =
    config.enableInteraction !== false &&
    (config.interactionMode === "waiting" ||
      config.interactionType === "minesweeper") &&
    isStreamingAssistant &&
    !hasStreamingAnswer &&
    dismissedBubbleWrapId !== lastSessionMsg.id;
  const isDarkTheme =
    config.theme === Theme.Dark ||
    (config.theme === Theme.Auto &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const dismissBubbleWrap = useCallback(() => {
    if (lastSessionMsg?.id) {
      setDismissedBubbleWrapId(lastSessionMsg.id);
    }
  }, [lastSessionMsg?.id]);

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragCounterRef = useRef(0);

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingFile(false);
    const { images, documents } = filterAttachable(
      Array.from(e.dataTransfer.files),
    );
    if (images.length > 0 || documents.length > 0) {
      addAttachments(images, documents);
    }
  };

  return (
    <>
      <div
        className={styles.chat}
        key={session.id}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="window-header" data-tauri-drag-region>
          {isMobileScreen && (
            <div className="window-actions">
              <div className={"window-action-button"}>
                <IconButton
                  icon={<GeminiMenuIcon />}
                  className="no-dark"
                  title={Locale.Chat.Actions.ChatList}
                  onClick={() => navigate(Path.Home)}
                />
              </div>
            </div>
          )}

          <div
            className={clsx("window-header-title", styles["chat-body-title"])}
          >
            <div
              className={clsx(
                "window-header-main-title",
                styles["chat-body-main-title"],
              )}
              onClickCapture={() => setIsEditingMessage(true)}
            >
              {!session.topic ? DEFAULT_TOPIC : session.topic}
            </div>
          </div>
          <div className="window-actions">
            {!isMobileScreen && (
              <div className="window-action-button">
                <IconButton
                  icon={<ExportIcon />}
                  title={Locale.Chat.Actions.Export}
                  onClick={() => setShowExport(true)}
                />
              </div>
            )}
            <div className="window-action-button">
              <IconButton
                icon={<GeminiMoreIcon />}
                className="no-dark"
                title={Locale.Chat.EditMessage.Title}
                aria="More options"
                onClick={() => setShowHeaderMenu(true)}
              />
            </div>
          </div>

          {showHeaderMenu && (
            <ActionMenu
              title={!session.topic ? DEFAULT_TOPIC : session.topic}
              onClose={() => setShowHeaderMenu(false)}
              items={[
                {
                  key: "export",
                  label: Locale.Chat.Actions.Export,
                  icon: <ExportIcon />,
                  onClick: () => setShowExport(true),
                },
                {
                  key: "refresh",
                  label: Locale.Chat.Actions.RefreshTitle,
                  icon: <ReloadIcon />,
                  onClick: () => {
                    showToast(Locale.Chat.Actions.RefreshToast);
                    chatStore.summarizeSession(true, session);
                  },
                },
                {
                  key: "edit",
                  label: Locale.Chat.EditMessage.Title,
                  icon: <RenameIcon />,
                  onClick: () => setIsEditingMessage(true),
                },
                {
                  key: "toggle-gyro-balls",
                  label:
                    config.enableInteraction !== false
                      ? Locale.Chat.Actions.HideGyroBalls
                      : Locale.Chat.Actions.ShowGyroBalls,
                  icon: (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
                      {config.enableInteraction !== false && (
                        <line x1="3" y1="3" x2="21" y2="21" />
                      )}
                    </svg>
                  ),
                  onClick: () => {
                    config.update((c) => {
                      c.enableInteraction = c.enableInteraction === false;
                    });
                  },
                },
                {
                  key: "toggle-gyro-sound",
                  label: config.gyroBallsMuted
                    ? Locale.Chat.Actions.UnmuteGyroBalls
                    : Locale.Chat.Actions.MuteGyroBalls,
                  icon: config.gyroBallsMuted ? (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    </svg>
                  ) : (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <line x1="23" y1="9" x2="17" y2="15" />
                      <line x1="17" y1="9" x2="23" y2="15" />
                    </svg>
                  ),
                  onClick: () => {
                    config.update((c) => {
                      c.gyroBallsMuted = !c.gyroBallsMuted;
                    });
                  },
                },
              ]}
            />
          )}

          <PromptToast
            showToast={!hitBottom}
            showModal={showPromptModal}
            setShowModal={setShowPromptModal}
          />
        </div>
        <div className={styles["chat-main"]}>
          <div className={styles["chat-body-container"]}>
            <div
              className={styles["chat-body"]}
              ref={scrollRef}
              onScroll={(e) => onChatBodyScroll(e.currentTarget)}
              onMouseDown={() => inputRef.current?.blur()}
              onTouchStart={() => {
                inputRef.current?.blur();
                setAutoScroll(false);
              }}
            >
              <div className={styles["chat-body-inner"]}>
                {messages.map((message, i) => {
                  const isUser = message.role === "user";
                  const isContext = i < context.length;
                  const showActions =
                    i > 0 &&
                    !(message.preview || message.content.length === 0) &&
                    !isContext;
                  const showTyping = message.preview || message.streaming;

                  const shouldShowClearContextDivider =
                    i === clearContextIndex - 1;

                  return (
                    <Fragment key={message.id}>
                      <div
                        className={
                          isUser
                            ? styles["chat-message-user"]
                            : styles["chat-message"]
                        }
                      >
                        <div className={styles["chat-message-container"]}>
                          {!isUser && (
                            <div className={styles["chat-message-header"]}>
                              <div className={styles["chat-message-avatar"]}>
                                {["system"].includes(message.role) ? (
                                  <Avatar avatar="2699-fe0f" />
                                ) : (
                                  <MaskAvatar
                                    avatar={session.mask.avatar}
                                    model={
                                      message.model ||
                                      session.mask.modelConfig.model
                                    }
                                  />
                                )}
                              </div>
                              {message.model && (
                                <div className={styles["chat-model-name"]}>
                                  {message.model}
                                </div>
                              )}
                            </div>
                          )}
                          {message?.tools?.length == 0 && showTyping && (
                            <div className={styles["chat-message-status"]}>
                              {Locale.Chat.Typing}
                            </div>
                          )}
                          {/*@ts-ignore*/}
                          {message?.tools?.length > 0 &&
                            !message.tools?.[0].inThinking && (
                              <div className={styles["chat-message-tools"]}>
                                {message?.tools?.map((tool) => (
                                  <div
                                    key={tool.id}
                                    title={tool?.errorMsg}
                                    className={styles["chat-message-tool"]}
                                  >
                                    {tool.isError === false ? (
                                      <ConfirmIcon />
                                    ) : tool.isError === true ? (
                                      <CloseIcon />
                                    ) : (
                                      <LoadingButtonIcon />
                                    )}
                                    <span>{tool?.function?.name}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          <div className={styles["chat-message-item"]}>
                            <Markdown
                              key={message.streaming ? "loading" : "done"}
                              content={getMessageTextContent(message)}
                              loading={
                                (message.preview || message.streaming) &&
                                message.content.length === 0 &&
                                !isUser
                              }
                              fontSize={fontSize}
                              fontFamily={fontFamily}
                              parentRef={scrollRef}
                              defaultShow={i >= messages.length - 6}
                              foldThinking={!isUser}
                              fold={message.id !== latestMessageId}
                              foldResetKey={latestMessageId}
                            />
                            {message.tools
                              ?.flatMap((tool) => tool.images ?? [])
                              .map((image, index) => (
                                <img
                                  className={styles["chat-message-item-image"]}
                                  key={index}
                                  src={image}
                                  alt=""
                                />
                              ))}
                            {message.tools
                              ?.flatMap((tool) => tool.html ?? [])
                              .map((html, index) => (
                                <iframe
                                  className={styles["chat-message-item-chart"]}
                                  key={index}
                                  srcDoc={html}
                                  sandbox="allow-scripts"
                                />
                              ))}
                            {getMessageImages(message).length == 1 && (
                              <img
                                className={styles["chat-message-item-image"]}
                                src={getMessageImages(message)[0]}
                                alt=""
                              />
                            )}
                            {getMessageImages(message).length > 1 && (
                              <div
                                className={styles["chat-message-item-images"]}
                                style={
                                  {
                                    "--image-count":
                                      getMessageImages(message).length,
                                  } as React.CSSProperties
                                }
                              >
                                {getMessageImages(message).map(
                                  (image, index) => {
                                    return (
                                      <img
                                        className={
                                          styles[
                                            "chat-message-item-image-multi"
                                          ]
                                        }
                                        key={index}
                                        src={image}
                                        alt=""
                                      />
                                    );
                                  },
                                )}
                              </div>
                            )}
                            {getMessageFiles(message).map((file, index) => (
                              <div
                                key={index}
                                className={styles["chat-message-item-file"]}
                              >
                                {file.filename}
                              </div>
                            ))}
                          </div>
                          {message?.audio_url && (
                            <div className={styles["chat-message-audio"]}>
                              <audio src={message.audio_url} controls />
                            </div>
                          )}

                          {showActions && (
                            <div className={styles["chat-message-footer"]}>
                              {message.streaming ? (
                                <button
                                  type="button"
                                  className={clsx(
                                    styles["msg-action-btn"],
                                    styles["msg-action-pill"],
                                    "no-dark",
                                  )}
                                  onClick={() => onUserStop(message.id ?? i)}
                                >
                                  <StopIcon />
                                  <span>{Locale.Chat.Actions.Stop}</span>
                                </button>
                              ) : (
                                <>
                                  {message.interrupted &&
                                    !message.isError &&
                                    message.id ===
                                      session.messages.at(-1)?.id && (
                                      <button
                                        type="button"
                                        className={clsx(
                                          styles["msg-action-btn"],
                                          styles["msg-action-pill"],
                                          "no-dark",
                                        )}
                                        onClick={() => onContinue(message)}
                                        title={Locale.Chat.Actions.Continue}
                                      >
                                        <PlayIcon />
                                        <span>
                                          {Locale.Chat.Actions.Continue}
                                        </span>
                                      </button>
                                    )}
                                  <button
                                    type="button"
                                    className={clsx(styles["msg-action-btn"], {
                                      [styles["msg-action-copied"]]:
                                        copiedMsgId === message.id,
                                      "no-dark": copiedMsgId === message.id,
                                    })}
                                    onClick={() => {
                                      copyToClipboard(
                                        getMessageTextContent(message),
                                      );
                                      setCopiedMsgId(message.id);
                                      setTimeout(() => {
                                        setCopiedMsgId((prev) =>
                                          prev === message.id ? null : prev,
                                        );
                                      }, 1500);
                                    }}
                                    title={Locale.Chat.Actions.Copy}
                                    aria-label={Locale.Chat.Actions.Copy}
                                  >
                                    {copiedMsgId === message.id ? (
                                      <GeminiCheckIcon />
                                    ) : (
                                      <CopyIcon />
                                    )}
                                  </button>
                                  {isUser ? (
                                    <button
                                      type="button"
                                      className={styles["msg-action-btn"]}
                                      onClick={() => onEditMessage(message)}
                                      title={Locale.Chat.Actions.Edit}
                                      aria-label={Locale.Chat.Actions.Edit}
                                    >
                                      <EditIcon />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className={styles["msg-action-btn"]}
                                      onClick={() => onResend(message)}
                                      title={Locale.Chat.Actions.Retry}
                                      aria-label={Locale.Chat.Actions.Retry}
                                    >
                                      <ResetIcon />
                                    </button>
                                  )}
                                  {!isUser && config.ttsConfig.enable && (
                                    <button
                                      type="button"
                                      className={clsx(
                                        styles["msg-action-btn"],
                                        "no-dark",
                                      )}
                                      onClick={() =>
                                        openaiSpeech(
                                          getMessageTextContent(message),
                                        )
                                      }
                                      title={
                                        speechStatus
                                          ? Locale.Chat.Actions.StopSpeech
                                          : Locale.Chat.Actions.Speech
                                      }
                                    >
                                      {speechStatus ? (
                                        <SpeakStopIcon />
                                      ) : (
                                        <SpeakIcon />
                                      )}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className={clsx(
                                      styles["msg-action-btn"],
                                      "no-dark",
                                    )}
                                    onClick={() =>
                                      setActiveMessageMenu({
                                        message,
                                        index: i,
                                      })
                                    }
                                    title="More"
                                    aria-label="More actions"
                                  >
                                    <GeminiMoreIcon />
                                  </button>
                                </>
                              )}
                            </div>
                          )}

                          {isContext && (
                            <div className={styles["chat-message-action-date"]}>
                              {Locale.Chat.IsContext}
                            </div>
                          )}
                        </div>
                      </div>
                      {shouldShowClearContextDivider && <ClearContextDivider />}
                    </Fragment>
                  );
                })}
              </div>
            </div>

            <div className={styles["chat-input-panel"]}>
              <div className={styles["chat-input-panel-wrap"]}>
                {!hitBottom && (
                  <div className={styles["scroll-to-bottom-wrap"]}>
                    <button
                      type="button"
                      className={styles["scroll-to-bottom-btn"]}
                      onClick={scrollToBottom}
                      title={Locale.Chat.InputActions.ToBottom}
                      aria-label={Locale.Chat.InputActions.ToBottom}
                    >
                      <BottomIcon />
                    </button>
                  </div>
                )}

                <PromptHints
                  prompts={promptHints}
                  onPromptSelect={onPromptSelect}
                />

                <div
                  className={clsx(styles["chat-input-capsule"], {
                    [styles["chat-input-capsule-dragging"]]: isDraggingFile,
                  })}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    e.currentTarget.style.setProperty(
                      "--mx",
                      `${e.clientX - rect.left}px`,
                    );
                    e.currentTarget.style.setProperty(
                      "--my",
                      `${e.clientY - rect.top}px`,
                    );
                  }}
                >
                  {(attachImages.length != 0 || attachFiles.length != 0) && (
                    <div className={styles["attach-images"]}>
                      {attachImages.map((image, index) => {
                        return (
                          <div
                            key={index}
                            className={styles["attach-image"]}
                            style={{ backgroundImage: `url("${image}")` }}
                          >
                            <div className={styles["attach-image-mask"]}>
                              <DeleteImageButton
                                deleteImage={() => {
                                  setAttachImages(
                                    attachImages.filter((_, i) => i !== index),
                                  );
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                      {attachFiles.map((file, index) => (
                        <div
                          key={`file-${index}`}
                          className={clsx(
                            styles["attach-image"],
                            styles["attach-file"],
                          )}
                          title={file.filename}
                        >
                          <div className={styles["attach-file-name"]}>
                            {file.filename}
                          </div>
                          <div className={styles["attach-image-mask"]}>
                            <DeleteImageButton
                              deleteImage={() => {
                                setAttachFiles(
                                  attachFiles.filter((_, i) => i !== index),
                                );
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <textarea
                    id="chat-input"
                    ref={inputRef}
                    className={styles["chat-input"]}
                    placeholder={Locale.Chat.Input(submitKey)}
                    onInput={(e) => onInput(e.currentTarget.value)}
                    value={userInput}
                    onKeyDown={onInputKeyDown}
                    onFocus={scrollToBottom}
                    onClick={scrollToBottom}
                    onPaste={handlePaste}
                    rows={inputRows}
                    autoFocus={autoFocus}
                    style={{
                      fontSize: config.fontSize,
                      fontFamily: config.fontFamily,
                    }}
                  />

                  <ChatActions
                    uploadImage={uploadImage}
                    showPromptModal={() => setShowPromptModal(true)}
                    scrollToBottom={scrollToBottom}
                    hitBottom={hitBottom}
                    uploading={uploading}
                    showPromptHints={() => {
                      if (promptHints.length > 0) {
                        setPromptHints([]);
                        return;
                      }

                      inputRef.current?.focus();
                      setUserInput("/");
                      onSearch("");
                    }}
                    setShowShortcutKeyModal={setShowShortcutKeyModal}
                    setUserInput={setUserInput}
                    setShowChatSidePanel={setShowChatSidePanel}
                    onSend={() => doSubmit(userInput)}
                    canSend={
                      userInput.trim().length > 0 ||
                      attachImages.length > 0 ||
                      attachFiles.length > 0
                    }
                  />
                </div>
              </div>
            </div>
          </div>

          {activeMessageMenu && (
            <ActionMenu
              onClose={() => setActiveMessageMenu(null)}
              items={[
                ...(activeMessageMenu.message.role === "user"
                  ? [
                      {
                        key: "retry",
                        label: Locale.Chat.Actions.Retry,
                        icon: <ResetIcon />,
                        onClick: () => onResend(activeMessageMenu.message),
                      },
                    ]
                  : [
                      {
                        key: "edit",
                        label: Locale.Chat.Actions.Edit,
                        icon: <EditIcon />,
                        onClick: () => onEditMessage(activeMessageMenu.message),
                      },
                    ]),
                {
                  key: "branch",
                  label: Locale.Chat.Actions.Branch,
                  icon: <BranchIcon />,
                  onClick: () => {
                    chatStore.forkSession(activeMessageMenu.message.id);
                    showToast(Locale.Chat.Actions.BranchToast);
                  },
                },
                {
                  key: "pin",
                  label: Locale.Chat.Actions.Pin,
                  icon: <PinIcon />,
                  onClick: () => onPinMessage(activeMessageMenu.message),
                },
                {
                  key: "delete",
                  label: Locale.Chat.Actions.Delete,
                  icon: <DeleteIcon />,
                  danger: true,
                  dividerBefore: true,
                  onClick: () =>
                    onDelete(
                      activeMessageMenu.message.id ??
                        String(activeMessageMenu.index),
                    ),
                },
              ]}
            />
          )}
          <div
            className={clsx(styles["chat-side-panel"], {
              [styles["mobile"]]: isMobileScreen,
              [styles["chat-side-panel-show"]]: showChatSidePanel,
            })}
          >
            {showChatSidePanel && (
              <RealtimeChat
                onClose={() => {
                  setShowChatSidePanel(false);
                }}
                onStartVoice={async () => {
                  console.log("start voice");
                }}
              />
            )}
          </div>
        </div>
      </div>
      {showExport && (
        <ExportMessageModal onClose={() => setShowExport(false)} />
      )}

      {isEditingMessage && (
        <EditMessageModal
          onClose={() => {
            setIsEditingMessage(false);
          }}
        />
      )}

      {showShortcutKeyModal && (
        <ShortcutKeyModal onClose={() => setShowShortcutKeyModal(false)} />
      )}

      <WaitingInteractionOverlay
        active={showWaitingInteraction}
        type={config.interactionType ?? "water"}
        isThinking={isBubbleWrapThinking}
        dark={isDarkTheme}
        muted={Boolean(config.gyroBallsMuted)}
        onDismiss={dismissBubbleWrap}
      />
    </>
  );
}

export function Chat() {
  const chatStore = useChatStore();
  const session = chatStore.currentSession();
  return <_Chat key={session.id}></_Chat>;
}
