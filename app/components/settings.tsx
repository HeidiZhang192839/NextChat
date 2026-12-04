import { useState, useEffect, useMemo, useRef } from "react";

import styles from "./settings.module.scss";

import ResetIcon from "../icons/reload.svg";
import AddIcon from "../icons/add.svg";
import CloseIcon from "../icons/close.svg";
import CopyIcon from "../icons/copy.svg";
import ClearIcon from "../icons/clear.svg";
import LoadingIcon from "../icons/three-dots.svg";
import EditIcon from "../icons/edit.svg";
import EyeIcon from "../icons/eye.svg";
import DownloadIcon from "../icons/download.svg";
import UploadIcon from "../icons/upload.svg";
import ConfigIcon from "../icons/config.svg";
import ConfirmIcon from "../icons/confirm.svg";

import ConnectionIcon from "../icons/connection.svg";
import CloudSuccessIcon from "../icons/cloud-success.svg";
import CloudFailIcon from "../icons/cloud-fail.svg";
import {
  Input,
  List,
  ListItem,
  Modal,
  PasswordInput,
  Popover,
  Select,
  showConfirm,
  showToast,
} from "./ui-lib";
import { ModelConfigList } from "./model-config";

import { IconButton } from "./button";
import {
  SubmitKey,
  useChatStore,
  Theme,
  useUpdateStore,
  useAccessStore,
  useAppConfig,
} from "../store";

import Locale, {
  AllLangs,
  ALL_LANG_OPTIONS,
  changeLang,
  getLang,
} from "../locales";
import { copyToClipboard, clientUpdate, semverCompare } from "../utils";
import Link from "next/link";
import {
  OPENAI_BASE_URL,
  Path,
  RELEASE_URL,
  STORAGE_KEY,
  ServiceProvider,
  SlotID,
  UPDATE_URL,
} from "../constant";
import { Prompt, SearchService, usePromptStore } from "../store/prompt";
import { ErrorBoundary } from "./error";
import { InputRange } from "./input-range";
import { useNavigate } from "react-router-dom";
import { Avatar, AvatarPicker } from "./emoji";
import { getClientConfig } from "../config/client";
import { useSyncStore } from "../store/sync";
import { nanoid } from "nanoid";
import { useMaskStore } from "../store/mask";
import { ProviderType } from "../utils/cloud";
import {
  GoogleAccount,
  isMobileDevice,
  loadGoogleAccount,
  loadGoogleSignIn,
  switchGoogleAccount,
} from "../utils/cloud/gdrive";
import { TTSConfigList } from "./tts-config";
import { RealtimeConfigList } from "./realtime-chat/realtime-config";
import { ChannelConfigModal } from "./channel-config";
import { useAllModels } from "../utils/hooks";
import { getModelProvider } from "../utils/model";
import { capsLabel } from "../utils/model-caps";

function EditPromptModal(props: { id: string; onClose: () => void }) {
  const promptStore = usePromptStore();
  const prompt = promptStore.get(props.id);

  return prompt ? (
    <div className="modal-mask">
      <Modal
        title={Locale.Settings.Prompt.EditModal.Title}
        onClose={props.onClose}
        actions={[
          <IconButton
            key=""
            onClick={props.onClose}
            text={Locale.UI.Confirm}
            bordered
          />,
        ]}
      >
        <div className={styles["edit-prompt-modal"]}>
          <input
            type="text"
            value={prompt.title}
            readOnly={!prompt.isUser}
            className={styles["edit-prompt-title"]}
            onInput={(e) =>
              promptStore.updatePrompt(
                props.id,
                (prompt) => (prompt.title = e.currentTarget.value),
              )
            }
          ></input>
          <Input
            value={prompt.content}
            readOnly={!prompt.isUser}
            className={styles["edit-prompt-content"]}
            rows={10}
            onInput={(e) =>
              promptStore.updatePrompt(
                props.id,
                (prompt) => (prompt.content = e.currentTarget.value),
              )
            }
          ></Input>
        </div>
      </Modal>
    </div>
  ) : null;
}

function UserPromptModal(props: { onClose?: () => void }) {
  const promptStore = usePromptStore();
  const userPrompts = promptStore.getUserPrompts();
  const builtinPrompts = SearchService.builtinPrompts;
  const allPrompts = userPrompts.concat(builtinPrompts);
  const [searchInput, setSearchInput] = useState("");
  const [searchPrompts, setSearchPrompts] = useState<Prompt[]>([]);
  const prompts = searchInput.length > 0 ? searchPrompts : allPrompts;

  const [editingPromptId, setEditingPromptId] = useState<string>();

  useEffect(() => {
    if (searchInput.length > 0) {
      const searchResult = SearchService.search(searchInput);
      setSearchPrompts(searchResult);
    } else {
      setSearchPrompts([]);
    }
  }, [searchInput]);

  return (
    <div className="modal-mask">
      <Modal
        title={Locale.Settings.Prompt.Modal.Title}
        onClose={() => props.onClose?.()}
        actions={[
          <IconButton
            key="add"
            onClick={() => {
              const promptId = promptStore.add({
                id: nanoid(),
                createdAt: Date.now(),
                title: "Empty Prompt",
                content: "Empty Prompt Content",
              });
              setEditingPromptId(promptId);
            }}
            icon={<AddIcon />}
            bordered
            text={Locale.Settings.Prompt.Modal.Add}
          />,
        ]}
      >
        <div className={styles["user-prompt-modal"]}>
          <input
            type="text"
            className={styles["user-prompt-search"]}
            placeholder={Locale.Settings.Prompt.Modal.Search}
            value={searchInput}
            onInput={(e) => setSearchInput(e.currentTarget.value)}
          ></input>

          <div className={styles["user-prompt-list"]}>
            {prompts.map((v, _) => (
              <div className={styles["user-prompt-item"]} key={v.id ?? v.title}>
                <div className={styles["user-prompt-header"]}>
                  <div className={styles["user-prompt-title"]}>{v.title}</div>
                  <div className={styles["user-prompt-content"] + " one-line"}>
                    {v.content}
                  </div>
                </div>

                <div className={styles["user-prompt-buttons"]}>
                  {v.isUser && (
                    <IconButton
                      icon={<ClearIcon />}
                      className={styles["user-prompt-button"]}
                      onClick={() => promptStore.remove(v.id!)}
                    />
                  )}
                  {v.isUser ? (
                    <IconButton
                      icon={<EditIcon />}
                      className={styles["user-prompt-button"]}
                      onClick={() => setEditingPromptId(v.id)}
                    />
                  ) : (
                    <IconButton
                      icon={<EyeIcon />}
                      className={styles["user-prompt-button"]}
                      onClick={() => setEditingPromptId(v.id)}
                    />
                  )}
                  <IconButton
                    icon={<CopyIcon />}
                    className={styles["user-prompt-button"]}
                    onClick={() => copyToClipboard(v.content)}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {editingPromptId !== undefined && (
        <EditPromptModal
          id={editingPromptId!}
          onClose={() => setEditingPromptId(undefined)}
        />
      )}
    </div>
  );
}

function DangerItems() {
  const chatStore = useChatStore();
  const appConfig = useAppConfig();

  return (
    <List>
      <ListItem
        title={Locale.Settings.Danger.Reset.Title}
        subTitle={Locale.Settings.Danger.Reset.SubTitle}
      >
        <IconButton
          aria={Locale.Settings.Danger.Reset.Title}
          text={Locale.Settings.Danger.Reset.Action}
          onClick={async () => {
            if (await showConfirm(Locale.Settings.Danger.Reset.Confirm)) {
              appConfig.reset();
            }
          }}
          type="danger"
        />
      </ListItem>
      <ListItem
        title={Locale.Settings.Danger.Clear.Title}
        subTitle={Locale.Settings.Danger.Clear.SubTitle}
      >
        <IconButton
          aria={Locale.Settings.Danger.Clear.Title}
          text={Locale.Settings.Danger.Clear.Action}
          onClick={async () => {
            if (await showConfirm(Locale.Settings.Danger.Clear.Confirm)) {
              chatStore.clearAllData();
            }
          }}
          type="danger"
        />
      </ListItem>
    </List>
  );
}

function CheckButton() {
  const syncStore = useSyncStore();

  const couldCheck = useMemo(() => {
    return syncStore.cloudSync();
  }, [syncStore]);

  const [checkState, setCheckState] = useState<
    "none" | "checking" | "success" | "failed"
  >("none");

  async function check() {
    setCheckState("checking");
    const valid = await syncStore.check();
    setCheckState(valid ? "success" : "failed");
  }

  if (!couldCheck) return null;

  return (
    <IconButton
      text={Locale.Settings.Sync.Config.Modal.Check}
      bordered
      onClick={check}
      icon={
        checkState === "none" ? (
          <ConnectionIcon />
        ) : checkState === "checking" ? (
          <LoadingIcon />
        ) : checkState === "success" ? (
          <CloudSuccessIcon />
        ) : checkState === "failed" ? (
          <CloudFailIcon />
        ) : (
          <ConnectionIcon />
        )
      }
    ></IconButton>
  );
}

function SyncConfigModal(props: { onClose?: () => void }) {
  const syncStore = useSyncStore();

  return (
    <div className="modal-mask">
      <Modal
        title={Locale.Settings.Sync.Config.Modal.Title}
        onClose={() => props.onClose?.()}
        actions={[
          <CheckButton key="check" />,
          <IconButton
            key="confirm"
            onClick={props.onClose}
            icon={<ConfirmIcon />}
            bordered
            text={Locale.UI.Confirm}
          />,
        ]}
      >
        <List>
          <ListItem
            title={Locale.Settings.Sync.Config.SyncType.Title}
            subTitle={Locale.Settings.Sync.Config.SyncType.SubTitle}
          >
            <select
              value={syncStore.provider}
              onChange={(e) => {
                syncStore.update(
                  (config) =>
                    (config.provider = e.target.value as ProviderType),
                );
              }}
            >
              {Object.entries(ProviderType).map(([k, v]) => (
                <option value={v} key={k}>
                  {k}
                </option>
              ))}
            </select>
          </ListItem>

          <ListItem
            title={Locale.Settings.Sync.Config.Proxy.Title}
            subTitle={Locale.Settings.Sync.Config.Proxy.SubTitle}
          >
            <input
              type="checkbox"
              checked={syncStore.useProxy}
              onChange={(e) => {
                syncStore.update(
                  (config) => (config.useProxy = e.currentTarget.checked),
                );
              }}
            ></input>
          </ListItem>
          {syncStore.useProxy ? (
            <ListItem
              title={Locale.Settings.Sync.Config.ProxyUrl.Title}
              subTitle={Locale.Settings.Sync.Config.ProxyUrl.SubTitle}
            >
              <input
                type="text"
                value={syncStore.proxyUrl}
                onChange={(e) => {
                  syncStore.update(
                    (config) => (config.proxyUrl = e.currentTarget.value),
                  );
                }}
              ></input>
            </ListItem>
          ) : null}
        </List>

        {syncStore.provider === ProviderType.WebDAV && (
          <>
            <List>
              <ListItem title={Locale.Settings.Sync.Config.WebDav.Endpoint}>
                <input
                  type="text"
                  value={syncStore.webdav.endpoint}
                  onChange={(e) => {
                    syncStore.update(
                      (config) =>
                        (config.webdav.endpoint = e.currentTarget.value),
                    );
                  }}
                ></input>
              </ListItem>

              <ListItem title={Locale.Settings.Sync.Config.WebDav.UserName}>
                <input
                  type="text"
                  value={syncStore.webdav.username}
                  onChange={(e) => {
                    syncStore.update(
                      (config) =>
                        (config.webdav.username = e.currentTarget.value),
                    );
                  }}
                ></input>
              </ListItem>
              <ListItem title={Locale.Settings.Sync.Config.WebDav.Password}>
                <PasswordInput
                  value={syncStore.webdav.password}
                  onChange={(e) => {
                    syncStore.update(
                      (config) =>
                        (config.webdav.password = e.currentTarget.value),
                    );
                  }}
                ></PasswordInput>
              </ListItem>
            </List>
          </>
        )}

        {syncStore.provider === ProviderType.UpStash && (
          <List>
            <ListItem title={Locale.Settings.Sync.Config.UpStash.Endpoint}>
              <input
                type="text"
                value={syncStore.upstash.endpoint}
                onChange={(e) => {
                  syncStore.update(
                    (config) =>
                      (config.upstash.endpoint = e.currentTarget.value),
                  );
                }}
              ></input>
            </ListItem>

            <ListItem title={Locale.Settings.Sync.Config.UpStash.UserName}>
              <input
                type="text"
                value={syncStore.upstash.username}
                placeholder={STORAGE_KEY}
                onChange={(e) => {
                  syncStore.update(
                    (config) =>
                      (config.upstash.username = e.currentTarget.value),
                  );
                }}
              ></input>
            </ListItem>
            <ListItem title={Locale.Settings.Sync.Config.UpStash.Password}>
              <PasswordInput
                value={syncStore.upstash.apiKey}
                onChange={(e) => {
                  syncStore.update(
                    (config) => (config.upstash.apiKey = e.currentTarget.value),
                  );
                }}
              ></PasswordInput>
            </ListItem>
          </List>
        )}

        {syncStore.provider === ProviderType.GoogleDrive && (
          <List>
            <ListItem
              title={Locale.Settings.Sync.Config.GoogleDrive.ClientId.Title}
              subTitle={
                Locale.Settings.Sync.Config.GoogleDrive.ClientId.SubTitle
              }
            >
              <input
                type="text"
                value={syncStore.gdrive.clientId}
                placeholder="xxx.apps.googleusercontent.com"
                onChange={(e) => {
                  syncStore.update(
                    (config) =>
                      (config.gdrive.clientId = e.currentTarget.value.trim()),
                  );
                }}
              ></input>
            </ListItem>
          </List>
        )}
      </Modal>
    </div>
  );
}

function SyncItems() {
  const syncStore = useSyncStore();
  const googleClientId = syncStore.gdrive.clientId.trim();
  const hasGoogleClientId = googleClientId.length > 0;
  const chatStore = useChatStore();
  const promptStore = usePromptStore();
  const maskStore = useMaskStore();
  const couldSync = useMemo(() => {
    return syncStore.cloudSync();
  }, [syncStore]);

  const [showSyncConfigModal, setShowSyncConfigModal] = useState(false);
  const [cloudAction, setCloudAction] = useState<
    | "sync"
    | "upload"
    | "download"
    | "pullOtherDevice"
    | "exportAIStudio"
    | "switchGoogleAccount"
    | null
  >(null);
  const cloudBusy = cloudAction !== null;
  const [googleAccount, setGoogleAccount] = useState<GoogleAccount | null>(
    null,
  );

  useEffect(() => {
    let stale = false;
    setGoogleAccount(null);
    if (hasGoogleClientId) {
      loadGoogleAccount(googleClientId)
        .then((account) => {
          if (!stale) setGoogleAccount(account);
        })
        .catch((e) => {
          if (!stale) console.error("[Sync] loadGoogleAccount", e);
        });
    }
    return () => {
      stale = true;
    };
  }, [googleClientId, hasGoogleClientId]);

  async function refreshGoogleAccount() {
    if (!hasGoogleClientId) return;
    try {
      setGoogleAccount(await loadGoogleAccount(googleClientId));
    } catch (e) {
      console.error("[Sync] loadGoogleAccount", e);
    }
  }

  async function runCloudAction(
    action: Exclude<NonNullable<typeof cloudAction>, "switchGoogleAccount">,
    success = Locale.Settings.Sync.Success,
    fail = Locale.Settings.Sync.Fail,
    empty = Locale.Settings.Sync.Download.Empty,
  ) {
    if (cloudBusy) return;
    setCloudAction(action);
    try {
      if (
        action === "upload" &&
        !(await showConfirm(Locale.Settings.Sync.Upload.Confirm))
      ) {
        return;
      }
      const found = await syncStore[action]();
      showToast(found === false ? empty : success);
      await refreshGoogleAccount();
    } catch (e) {
      showToast(fail);
      console.error(`[Sync] ${action}`, e);
    } finally {
      setCloudAction(null);
    }
  }

  async function exportAIStudio() {
    if (cloudBusy) return;
    const uploading = syncStore.gdrive.clientId.trim().length > 0;
    setCloudAction("exportAIStudio");
    try {
      const count = await syncStore.exportAIStudio();
      if (uploading && count > 0) {
        showToast(Locale.Settings.Sync.Upload.Success);
      }
      await refreshGoogleAccount();
    } catch (e) {
      showToast(
        uploading ? Locale.Settings.Sync.Upload.Fail : Locale.Download.Failed,
      );
      console.error("[Sync] exportAIStudio", e);
    } finally {
      setCloudAction(null);
    }
  }

  async function handleSwitchGoogleAccount() {
    if (cloudBusy || !hasGoogleClientId) return;
    setCloudAction("switchGoogleAccount");
    try {
      const account = await switchGoogleAccount(googleClientId);
      setGoogleAccount(account);
      if (account) {
        showToast(Locale.Settings.Sync.GoogleAccount.Switched(account.email));
      }
    } catch (e) {
      showToast(Locale.Settings.Sync.GoogleAccount.SwitchFailed);
      console.error("[Sync] switchGoogleAccount", e);
    } finally {
      setCloudAction(null);
    }
  }

  const useGoogleDrive =
    couldSync && syncStore.provider === ProviderType.GoogleDrive;
  useEffect(() => {
    if (hasGoogleClientId) loadGoogleSignIn().catch(() => {});
  }, [hasGoogleClientId]);

  const deviceBackup = useGoogleDrive
    ? isMobileDevice()
      ? Locale.Settings.Sync.DeviceBackup.Mobile
      : Locale.Settings.Sync.DeviceBackup.Desktop
    : "";

  const stateOverview = useMemo(() => {
    const sessions = chatStore.sessions;
    const messageCount = sessions.reduce((p, c) => p + c.messages.length, 0);

    return {
      chat: sessions.length,
      message: messageCount,
      prompt: Object.keys(promptStore.prompts).length,
      mask: Object.keys(maskStore.masks).length,
    };
  }, [chatStore.sessions, maskStore.masks, promptStore.prompts]);

  return (
    <>
      <List>
        <ListItem
          title={Locale.Settings.Sync.CloudState}
          subTitle={
            syncStore.lastProvider
              ? `${new Date(syncStore.lastSyncTime).toLocaleString()} [${
                  syncStore.lastProvider
                }]`
              : Locale.Settings.Sync.NotSyncYet
          }
        >
          <div style={{ display: "flex" }}>
            <IconButton
              aria={Locale.Settings.Sync.CloudState + Locale.UI.Config}
              icon={<ConfigIcon />}
              text={Locale.UI.Config}
              disabled={cloudBusy}
              onClick={() => {
                setShowSyncConfigModal(true);
              }}
            />
            {couldSync && (
              <IconButton
                icon={cloudAction === "sync" ? <LoadingIcon /> : <ResetIcon />}
                text={Locale.UI.Sync}
                disabled={cloudBusy}
                onClick={() => runCloudAction("sync")}
              />
            )}
          </div>
        </ListItem>

        {couldSync && (
          <>
            <ListItem
              title={Locale.Settings.Sync.Upload.Title}
              subTitle={[Locale.Settings.Sync.Upload.SubTitle, deviceBackup]
                .filter(Boolean)
                .join(" · ")}
            >
              <IconButton
                icon={
                  cloudAction === "upload" ? <LoadingIcon /> : <UploadIcon />
                }
                text={Locale.Settings.Sync.Upload.Action}
                disabled={cloudBusy}
                onClick={() =>
                  runCloudAction(
                    "upload",
                    Locale.Settings.Sync.Upload.Success,
                    Locale.Settings.Sync.Upload.Fail,
                  )
                }
              />
            </ListItem>
            <ListItem
              title={Locale.Settings.Sync.Download.Title}
              subTitle={[Locale.Settings.Sync.Download.SubTitle, deviceBackup]
                .filter(Boolean)
                .join(" · ")}
            >
              <IconButton
                icon={
                  cloudAction === "download" ? (
                    <LoadingIcon />
                  ) : (
                    <DownloadIcon />
                  )
                }
                text={Locale.Settings.Sync.Download.Action}
                disabled={cloudBusy}
                onClick={() =>
                  runCloudAction(
                    "download",
                    Locale.Settings.Sync.Download.Success,
                    Locale.Settings.Sync.Download.Fail,
                  )
                }
              />
            </ListItem>
          </>
        )}

        {useGoogleDrive && (
          <ListItem
            title={
              isMobileDevice()
                ? Locale.Settings.Sync.PullOther.Desktop
                : Locale.Settings.Sync.PullOther.Mobile
            }
            subTitle={Locale.Settings.Sync.PullOther.SubTitle}
          >
            <IconButton
              icon={
                cloudAction === "pullOtherDevice" ? (
                  <LoadingIcon />
                ) : (
                  <DownloadIcon />
                )
              }
              text={Locale.Settings.Sync.PullOther.Action}
              disabled={cloudBusy}
              onClick={() =>
                runCloudAction(
                  "pullOtherDevice",
                  Locale.Settings.Sync.Success,
                  Locale.Settings.Sync.Fail,
                  Locale.Settings.Sync.PullOther.Empty,
                )
              }
            />
          </ListItem>
        )}

        {hasGoogleClientId && (
          <ListItem
            title={Locale.Settings.Sync.GoogleAccount.Title}
            subTitle={
              googleAccount
                ? Locale.Settings.Sync.GoogleAccount.SignedIn(
                    googleAccount.email,
                  )
                : Locale.Settings.Sync.GoogleAccount.NotSignedIn
            }
          >
            <IconButton
              icon={
                cloudAction === "switchGoogleAccount" ? (
                  <LoadingIcon />
                ) : (
                  <ResetIcon />
                )
              }
              text={
                googleAccount
                  ? Locale.Settings.Sync.GoogleAccount.Switch
                  : Locale.Settings.Sync.GoogleAccount.SignIn
              }
              disabled={cloudBusy}
              onClick={handleSwitchGoogleAccount}
            />
          </ListItem>
        )}

        <ListItem
          title={Locale.Settings.Sync.LocalState}
          subTitle={Locale.Settings.Sync.Overview(stateOverview)}
        >
          <div style={{ display: "flex" }}>
            <IconButton
              aria={Locale.Settings.Sync.LocalState + Locale.UI.Export}
              icon={<UploadIcon />}
              text={Locale.UI.Export}
              onClick={() => {
                syncStore.export();
              }}
            />
            <IconButton
              aria={Locale.Settings.Sync.LocalState + Locale.UI.ExportAIStudio}
              icon={
                cloudAction === "exportAIStudio" ? (
                  <LoadingIcon />
                ) : (
                  <UploadIcon />
                )
              }
              text={Locale.UI.ExportAIStudio}
              disabled={cloudBusy}
              onClick={exportAIStudio}
            />
            <IconButton
              aria={Locale.Settings.Sync.LocalState + Locale.UI.Import}
              icon={<DownloadIcon />}
              text={Locale.UI.Import}
              disabled={cloudBusy}
              onClick={() => {
                syncStore.import();
              }}
            />
          </div>
        </ListItem>
      </List>

      {showSyncConfigModal && (
        <SyncConfigModal onClose={() => setShowSyncConfigModal(false)} />
      )}
    </>
  );
}

export function Settings() {
  const navigate = useNavigate();
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const config = useAppConfig();
  const updateConfig = config.update;
  const allModels = useAllModels();

  const updateStore = useUpdateStore();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const currentVersion = updateStore.formatVersion(updateStore.version);
  const remoteId = updateStore.formatVersion(updateStore.remoteVersion);
  const hasNewVersion = semverCompare(currentVersion, remoteId) === -1;
  const updateUrl = getClientConfig()?.isApp ? RELEASE_URL : UPDATE_URL;

  function checkUpdate(force = false) {
    setCheckingUpdate(true);
    updateStore.getLatestVersion(force).then(() => {
      setCheckingUpdate(false);
    });

    console.log("[Update] local version ", updateStore.version);
    console.log("[Update] remote version ", updateStore.remoteVersion);
  }

  const accessStore = useAccessStore();
  const shouldHideBalanceQuery = useMemo(() => {
    const isOpenAiUrl = accessStore.openaiUrl.includes(OPENAI_BASE_URL);

    return (
      accessStore.hideBalanceQuery ||
      isOpenAiUrl ||
      accessStore.provider === ServiceProvider.Azure
    );
  }, [
    accessStore.hideBalanceQuery,
    accessStore.openaiUrl,
    accessStore.provider,
  ]);

  const usage = {
    used: updateStore.used,
    subscription: updateStore.subscription,
  };
  const [loadingUsage, setLoadingUsage] = useState(false);
  function checkUsage(force = false) {
    if (shouldHideBalanceQuery) {
      return;
    }

    setLoadingUsage(true);
    updateStore.updateUsage(force).finally(() => {
      setLoadingUsage(false);
    });
  }

  const enabledAccessControl = useMemo(
    () => accessStore.enabledAccessControl(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const promptStore = usePromptStore();
  const builtinCount = SearchService.count.builtin;
  const customCount = promptStore.getUserPrompts().length ?? 0;
  const [shouldShowPromptModal, setShowPromptModal] = useState(false);
  const [shouldShowChannelModal, setShowChannelModal] = useState(false);
  const bgFileInputRef = useRef<HTMLInputElement>(null);

  const handleBackgroundUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast(Locale.Settings.Background.InvalidFile);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1920;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, width, height);
        const webp = canvas.toDataURL("image/webp", 0.84);
        const dataUrl = webp.startsWith("data:image/webp")
          ? webp
          : canvas.toDataURL("image/jpeg", 0.84);
        updateConfig((config) => {
          config.backgroundImage = dataUrl;
        });
      };
      img.onerror = () => showToast(Locale.Settings.Background.InvalidFile);
      img.src = String(reader.result || "");
    };
    reader.onerror = () => showToast(Locale.Settings.Background.InvalidFile);
    reader.readAsDataURL(file);
  };

  const showUsage = accessStore.isAuthorized();
  useEffect(() => {
    // checks per minutes
    checkUpdate();
    showUsage && checkUsage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const keydownEvent = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        navigate(Path.Home);
      }
    };
    if (clientConfig?.isApp) {
      // Force to set custom endpoint to true if it's app
      accessStore.update((state) => {
        state.useCustomConfig = true;
      });
    }
    document.addEventListener("keydown", keydownEvent);
    return () => {
      document.removeEventListener("keydown", keydownEvent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clientConfig = useMemo(() => getClientConfig(), []);
  const showAccessCode = enabledAccessControl && !clientConfig?.isApp;

  const accessCodeComponent = showAccessCode && (
    <ListItem
      title={Locale.Settings.Access.AccessCode.Title}
      subTitle={Locale.Settings.Access.AccessCode.SubTitle}
    >
      <PasswordInput
        value={accessStore.accessCode}
        type="text"
        placeholder={Locale.Settings.Access.AccessCode.Placeholder}
        onChange={(e) => {
          accessStore.update(
            (access) => (access.accessCode = e.currentTarget.value),
          );
        }}
      />
    </ListItem>
  );

  return (
    <ErrorBoundary>
      <div className="window-header" data-tauri-drag-region>
        <div className="window-header-title">
          <div className="window-header-main-title">
            {Locale.Settings.Title}
          </div>
          <div className="window-header-sub-title">
            {Locale.Settings.SubTitle}
          </div>
        </div>
        <div className="window-actions">
          <div className="window-action-button"></div>
          <div className="window-action-button"></div>
          <div className="window-action-button">
            <IconButton
              aria={Locale.UI.Close}
              icon={<CloseIcon />}
              onClick={() => navigate(Path.Home)}
              bordered
            />
          </div>
        </div>
      </div>
      <div className={styles["settings"]}>
        <List>
          <ListItem title={Locale.Settings.Avatar}>
            <Popover
              onClose={() => setShowEmojiPicker(false)}
              content={
                <AvatarPicker
                  onEmojiClick={(avatar: string) => {
                    updateConfig((config) => (config.avatar = avatar));
                    setShowEmojiPicker(false);
                  }}
                />
              }
              open={showEmojiPicker}
            >
              <div
                aria-label={Locale.Settings.Avatar}
                tabIndex={0}
                className={styles.avatar}
                onClick={() => {
                  setShowEmojiPicker(!showEmojiPicker);
                }}
              >
                <Avatar avatar={config.avatar} />
              </div>
            </Popover>
          </ListItem>

          <ListItem
            title={Locale.Settings.Update.Version(currentVersion ?? "unknown")}
            subTitle={
              checkingUpdate
                ? Locale.Settings.Update.IsChecking
                : hasNewVersion
                ? Locale.Settings.Update.FoundUpdate(remoteId ?? "ERROR")
                : Locale.Settings.Update.IsLatest
            }
          >
            {checkingUpdate ? (
              <LoadingIcon />
            ) : hasNewVersion ? (
              clientConfig?.isApp ? (
                <IconButton
                  icon={<ResetIcon></ResetIcon>}
                  text={Locale.Settings.Update.GoToUpdate}
                  onClick={() => clientUpdate()}
                />
              ) : (
                <Link href={updateUrl} target="_blank" className="link">
                  {Locale.Settings.Update.GoToUpdate}
                </Link>
              )
            ) : (
              <IconButton
                icon={<ResetIcon></ResetIcon>}
                text={Locale.Settings.Update.CheckUpdate}
                onClick={() => checkUpdate(true)}
              />
            )}
          </ListItem>

          <ListItem title={Locale.Settings.SendKey}>
            <Select
              aria-label={Locale.Settings.SendKey}
              value={config.submitKey}
              onChange={(e) => {
                updateConfig(
                  (config) =>
                    (config.submitKey = e.target.value as any as SubmitKey),
                );
              }}
            >
              {Object.values(SubmitKey).map((v) => (
                <option value={v} key={v}>
                  {v}
                </option>
              ))}
            </Select>
          </ListItem>

          <ListItem title={Locale.Settings.Theme}>
            <Select
              aria-label={Locale.Settings.Theme}
              value={config.theme}
              onChange={(e) => {
                updateConfig(
                  (config) => (config.theme = e.target.value as any as Theme),
                );
              }}
            >
              {Object.values(Theme).map((v) => (
                <option value={v} key={v}>
                  {v}
                </option>
              ))}
            </Select>
          </ListItem>

          <ListItem
            title={Locale.Settings.Background.Title}
            subTitle={Locale.Settings.Background.SubTitle}
          >
            <div className={styles["bg-upload-controls"]}>
              <input
                ref={bgFileInputRef}
                type="file"
                accept="image/*"
                style={{ display: "none" }}
                onChange={handleBackgroundUpload}
              />
              {config.backgroundImage && (
                <div
                  className={styles["bg-preview-thumb"]}
                  style={{ backgroundImage: `url(${config.backgroundImage})` }}
                >
                  <button
                    type="button"
                    className={styles["bg-preview-remove"]}
                    title={Locale.Settings.Background.Clear}
                    aria-label={Locale.Settings.Background.Clear}
                    onClick={() => {
                      updateConfig((config) => {
                        config.backgroundImage = "";
                      });
                      showToast(Locale.Settings.Background.Cleared);
                    }}
                  >
                    ×
                  </button>
                </div>
              )}
              <IconButton
                icon={<UploadIcon />}
                bordered
                text={
                  config.backgroundImage
                    ? Locale.Settings.Background.Change
                    : Locale.Settings.Background.Upload
                }
                onClick={() => bgFileInputRef.current?.click()}
              />
              {config.backgroundImage && (
                <IconButton
                  icon={<ClearIcon />}
                  type="danger"
                  bordered
                  text={Locale.Settings.Background.Clear}
                  onClick={() => {
                    updateConfig((config) => {
                      config.backgroundImage = "";
                    });
                    showToast(Locale.Settings.Background.Cleared);
                  }}
                />
              )}
            </div>
          </ListItem>

          <ListItem
            title={Locale.Settings.Interaction.Enable.Title}
            subTitle={Locale.Settings.Interaction.Enable.SubTitle}
          >
            <input
              aria-label={Locale.Settings.Interaction.Enable.Title}
              type="checkbox"
              checked={config.enableInteraction !== false}
              onChange={(e) =>
                updateConfig(
                  (config) =>
                    (config.enableInteraction = e.currentTarget.checked),
                )
              }
            ></input>
          </ListItem>

          {config.enableInteraction !== false && (
            <>
              <ListItem
                title={Locale.Settings.Interaction.Type.Title}
                subTitle={Locale.Settings.Interaction.Type.SubTitle}
              >
                <Select
                  aria-label={Locale.Settings.Interaction.Type.Title}
                  value={config.interactionType ?? "water"}
                  onChange={(e) => {
                    const nextType = e.target.value as any;
                    updateConfig((config) => {
                      config.interactionType = nextType;
                      if (nextType === "minesweeper") {
                        config.interactionMode = "waiting";
                      }
                    });
                  }}
                >
                  <option value="water">
                    {Locale.Settings.Interaction.Type.Water}
                  </option>
                  <option value="bubble">
                    {Locale.Settings.Interaction.Type.Bubble}
                  </option>
                  <option value="minesweeper">
                    {Locale.Settings.Interaction.Type.Minesweeper}
                  </option>
                </Select>
              </ListItem>

              {config.interactionType !== "minesweeper" && (
                <ListItem
                  title={Locale.Settings.Interaction.Mode.Title}
                  subTitle={Locale.Settings.Interaction.Mode.SubTitle}
                >
                  <Select
                    aria-label={Locale.Settings.Interaction.Mode.Title}
                    value={config.interactionMode ?? "always"}
                    onChange={(e) => {
                      updateConfig(
                        (config) =>
                          (config.interactionMode = e.target.value as any),
                      );
                    }}
                  >
                    <option value="always">
                      {Locale.Settings.Interaction.Mode.Always}
                    </option>
                    <option value="waiting">
                      {Locale.Settings.Interaction.Mode.Waiting}
                    </option>
                  </Select>
                </ListItem>
              )}
            </>
          )}

          <ListItem title={Locale.Settings.Lang.Name}>
            <Select
              aria-label={Locale.Settings.Lang.Name}
              value={getLang()}
              onChange={(e) => {
                changeLang(e.target.value as any);
              }}
            >
              {AllLangs.map((lang) => (
                <option value={lang} key={lang}>
                  {ALL_LANG_OPTIONS[lang]}
                </option>
              ))}
            </Select>
          </ListItem>

          <ListItem
            title={Locale.Settings.FontSize.Title}
            subTitle={Locale.Settings.FontSize.SubTitle}
          >
            <InputRange
              aria={Locale.Settings.FontSize.Title}
              title={`${config.fontSize ?? 14}px`}
              value={config.fontSize}
              min="12"
              max="40"
              step="1"
              onChange={(e) =>
                updateConfig(
                  (config) =>
                    (config.fontSize = Number.parseInt(e.currentTarget.value)),
                )
              }
            ></InputRange>
          </ListItem>

          <ListItem
            title={Locale.Settings.FontFamily.Title}
            subTitle={Locale.Settings.FontFamily.SubTitle}
          >
            <input
              aria-label={Locale.Settings.FontFamily.Title}
              type="text"
              value={config.fontFamily}
              placeholder={Locale.Settings.FontFamily.Placeholder}
              onChange={(e) =>
                updateConfig(
                  (config) => (config.fontFamily = e.currentTarget.value),
                )
              }
            ></input>
          </ListItem>

          <ListItem
            title={Locale.Settings.AutoGenerateTitle.Title}
            subTitle={Locale.Settings.AutoGenerateTitle.SubTitle}
          >
            <input
              aria-label={Locale.Settings.AutoGenerateTitle.Title}
              type="checkbox"
              checked={config.enableAutoGenerateTitle}
              onChange={(e) =>
                updateConfig(
                  (config) =>
                    (config.enableAutoGenerateTitle = e.currentTarget.checked),
                )
              }
            ></input>
          </ListItem>

          <ListItem
            title={Locale.Settings.WebPageMaxChars.Title}
            subTitle={Locale.Settings.WebPageMaxChars.SubTitle}
          >
            <input
              aria-label={Locale.Settings.WebPageMaxChars.Title}
              type="number"
              min={1000}
              value={config.webPageMaxChars}
              onChange={(e) =>
                updateConfig(
                  (config) =>
                    (config.webPageMaxChars =
                      e.currentTarget.valueAsNumber || 0),
                )
              }
            ></input>
          </ListItem>

          <ListItem
            title={Locale.Settings.DescribeModel.Title}
            subTitle={Locale.Settings.DescribeModel.SubTitle}
          >
            <Select
              className={styles["select-describe-model"]}
              aria-label={Locale.Settings.DescribeModel.Title}
              value={
                config.describeModel
                  ? `${config.describeModel}@${config.describeProviderName}`
                  : ""
              }
              onChange={(e) => {
                const [model, providerName] = e.currentTarget.value
                  ? getModelProvider(e.currentTarget.value)
                  : ["", ""];
                updateConfig((config) => {
                  config.describeModel = model;
                  config.describeProviderName = providerName ?? "";
                });
              }}
            >
              <option value="">{Locale.Settings.DescribeModel.Auto}</option>
              {allModels
                .filter((m) => m.available)
                .map((m) => (
                  <option
                    value={`${m.name}@${m.provider?.providerName}`}
                    key={`${m.name}@${m.provider?.providerName}`}
                  >
                    {m.displayName}({m.provider?.providerName})
                    {capsLabel(m.name, m.provider?.providerName) &&
                      ` · ${capsLabel(m.name, m.provider?.providerName)}`}
                  </option>
                ))}
            </Select>
          </ListItem>

          <ListItem
            title={Locale.Settings.SendPreviewBubble.Title}
            subTitle={Locale.Settings.SendPreviewBubble.SubTitle}
          >
            <input
              aria-label={Locale.Settings.SendPreviewBubble.Title}
              type="checkbox"
              checked={config.sendPreviewBubble}
              onChange={(e) =>
                updateConfig(
                  (config) =>
                    (config.sendPreviewBubble = e.currentTarget.checked),
                )
              }
            ></input>
          </ListItem>

          <ListItem
            title={Locale.Mask.Config.Artifacts.Title}
            subTitle={Locale.Mask.Config.Artifacts.SubTitle}
          >
            <input
              aria-label={Locale.Mask.Config.Artifacts.Title}
              type="checkbox"
              checked={config.enableArtifacts}
              onChange={(e) =>
                updateConfig(
                  (config) =>
                    (config.enableArtifacts = e.currentTarget.checked),
                )
              }
            ></input>
          </ListItem>
          <ListItem
            title={Locale.Mask.Config.CodeFold.Title}
            subTitle={Locale.Mask.Config.CodeFold.SubTitle}
          >
            <input
              aria-label={Locale.Mask.Config.CodeFold.Title}
              type="checkbox"
              checked={config.enableCodeFold}
              data-testid="enable-code-fold-checkbox"
              onChange={(e) =>
                updateConfig(
                  (config) => (config.enableCodeFold = e.currentTarget.checked),
                )
              }
            ></input>
          </ListItem>
        </List>

        <SyncItems />

        <List>
          <ListItem
            title={Locale.Settings.Mask.Splash.Title}
            subTitle={Locale.Settings.Mask.Splash.SubTitle}
          >
            <input
              aria-label={Locale.Settings.Mask.Splash.Title}
              type="checkbox"
              checked={!config.dontShowMaskSplashScreen}
              onChange={(e) =>
                updateConfig(
                  (config) =>
                    (config.dontShowMaskSplashScreen =
                      !e.currentTarget.checked),
                )
              }
            ></input>
          </ListItem>

          <ListItem
            title={Locale.Settings.Mask.Builtin.Title}
            subTitle={Locale.Settings.Mask.Builtin.SubTitle}
          >
            <input
              aria-label={Locale.Settings.Mask.Builtin.Title}
              type="checkbox"
              checked={config.hideBuiltinMasks}
              onChange={(e) =>
                updateConfig(
                  (config) =>
                    (config.hideBuiltinMasks = e.currentTarget.checked),
                )
              }
            ></input>
          </ListItem>
        </List>

        <List>
          <ListItem
            title={Locale.Settings.Prompt.Disable.Title}
            subTitle={Locale.Settings.Prompt.Disable.SubTitle}
          >
            <input
              aria-label={Locale.Settings.Prompt.Disable.Title}
              type="checkbox"
              checked={config.disablePromptHint}
              onChange={(e) =>
                updateConfig(
                  (config) =>
                    (config.disablePromptHint = e.currentTarget.checked),
                )
              }
            ></input>
          </ListItem>

          <ListItem
            title={Locale.Settings.Prompt.List}
            subTitle={Locale.Settings.Prompt.ListCount(
              builtinCount,
              customCount,
            )}
          >
            <IconButton
              aria={Locale.Settings.Prompt.List + Locale.Settings.Prompt.Edit}
              icon={<EditIcon />}
              text={Locale.Settings.Prompt.Edit}
              onClick={() => setShowPromptModal(true)}
            />
          </ListItem>
        </List>

        <List>
          <ListItem
            title={Locale.Settings.Channel.Title}
            subTitle={Locale.Settings.Channel.SubTitle}
          >
            <IconButton
              icon={<EditIcon />}
              text={Locale.Settings.Channel.Edit}
              onClick={() => setShowChannelModal(true)}
            />
          </ListItem>
        </List>
        {shouldShowChannelModal && (
          <ChannelConfigModal onClose={() => setShowChannelModal(false)} />
        )}

        <List id={SlotID.CustomModel}>
          {accessCodeComponent}

          {!shouldHideBalanceQuery && !clientConfig?.isApp ? (
            <ListItem
              title={Locale.Settings.Usage.Title}
              subTitle={
                showUsage
                  ? loadingUsage
                    ? Locale.Settings.Usage.IsChecking
                    : Locale.Settings.Usage.SubTitle(
                        usage?.used ?? "[?]",
                        usage?.subscription ?? "[?]",
                      )
                  : Locale.Settings.Usage.NoAccess
              }
            >
              {!showUsage || loadingUsage ? (
                <div />
              ) : (
                <IconButton
                  icon={<ResetIcon></ResetIcon>}
                  text={Locale.Settings.Usage.Check}
                  onClick={() => checkUsage(true)}
                />
              )}
            </ListItem>
          ) : null}
        </List>

        <List>
          <ModelConfigList
            modelConfig={config.modelConfig}
            updateConfig={(updater) => {
              const modelConfig = { ...config.modelConfig };
              updater(modelConfig);
              config.update((config) => (config.modelConfig = modelConfig));
            }}
          />
        </List>

        {shouldShowPromptModal && (
          <UserPromptModal onClose={() => setShowPromptModal(false)} />
        )}
        <List>
          <RealtimeConfigList
            realtimeConfig={config.realtimeConfig}
            updateConfig={(updater) => {
              const realtimeConfig = { ...config.realtimeConfig };
              updater(realtimeConfig);
              config.update(
                (config) => (config.realtimeConfig = realtimeConfig),
              );
            }}
          />
        </List>
        <List>
          <TTSConfigList
            ttsConfig={config.ttsConfig}
            updateConfig={(updater) => {
              const ttsConfig = { ...config.ttsConfig };
              updater(ttsConfig);
              config.update((config) => (config.ttsConfig = ttsConfig));
            }}
          />
        </List>

        <DangerItems />
      </div>
    </ErrorBoundary>
  );
}
