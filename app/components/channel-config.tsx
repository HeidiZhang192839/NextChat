import { useMemo, useState } from "react";
import { nanoid } from "nanoid";
import clsx from "clsx";

import {
  DragDropContext,
  Droppable,
  Draggable,
  DraggableProvided,
  OnDragEndResponder,
} from "@hello-pangea/dnd";

import styles from "./channel-config.module.scss";

import AddIcon from "../icons/add.svg";
import ClearIcon from "../icons/clear.svg";
import DragIcon from "../icons/drag.svg";
import EditIcon from "../icons/edit.svg";
import ConfirmIcon from "../icons/confirm.svg";
import DownloadIcon from "../icons/download.svg";
import ResetIcon from "../icons/reload.svg";

import { IconButton } from "./button";
import {
  List,
  ListItem,
  Modal,
  PasswordInput,
  Select,
  showConfirm,
  showToast,
} from "./ui-lib";
import Locale from "../locales";
import { useAccessStore, useAppConfig } from "../store";
import { Channel, ChannelType, ChannelSpoofPreset } from "../store/config";
import { ApiPath, OPENAI_BASE_URL, OpenaiPath } from "../constant";
import { getClientConfig } from "../config/client";
import { collectModels } from "../utils/model";
import { capsLabel, queueModelTest } from "../utils/model-caps";
import { getModelCaps } from "../utils";
import { fetch } from "../utils/stream";
import { checkApiResponse } from "../utils/api-page";
import { showApiPageError } from "./api-page-modal";
import {
  AZURE_DEFAULT_API_VERSION,
  channelHeaders,
  channelPath,
  channelUsesProxy,
  validateChannelName,
} from "../utils/channel";
import { OpenAIListModelResponse } from "../client/platforms/openai";

import {
  isPromptCacheEnabled,
  validateCustomHeaders,
  validateCustomBody,
} from "../utils/channel-spoof";

type GeminiListModelResponse = {
  models: { name: string; supportedGenerationMethods?: string[] }[];
};

const DEFAULT_CHANNEL_ID = "default";

const CHANNEL_TYPES: { type: ChannelType; label: () => string; url: string }[] =
  [
    {
      type: "openai",
      label: () => Locale.Settings.Channel.EditModal.OpenAICompatible,
      url: "https://api.example.com",
    },
    {
      type: "anthropic",
      label: () => "Anthropic (Claude)",
      url: "https://api.anthropic.com",
    },
    {
      type: "google",
      label: () => "Google Gemini",
      url: "https://generativelanguage.googleapis.com",
    },
    {
      type: "azure",
      label: () => "Azure OpenAI",
      url: "https://{resource}.openai.azure.com",
    },
  ];

const channelTypeInfo = (channel: Channel) =>
  CHANNEL_TYPES.find((t) => t.type === (channel.type ?? "openai"))!;
const SITE_OPENAI_URL = getClientConfig()?.isApp
  ? OPENAI_BASE_URL
  : ApiPath.OpenAI;

// overrides the site endpoint in this browser via the existing custom endpoint config
function EditDefaultChannelModal(props: { onClose: () => void }) {
  const accessStore = useAccessStore();
  const custom = accessStore.useCustomConfig;
  const [url, setUrl] = useState(
    custom && accessStore.openaiUrl !== SITE_OPENAI_URL
      ? accessStore.openaiUrl
      : "",
  );
  const [apiKey, setApiKey] = useState(custom ? accessStore.openaiApiKey : "");

  const save = () => {
    accessStore.update((access) => {
      access.useCustomConfig = true;
      access.openaiUrl = url.trim() || SITE_OPENAI_URL;
      access.openaiApiKey = apiKey.trim();
    });
    props.onClose();
  };
  const reset = () => {
    accessStore.update((access) => {
      access.openaiUrl = SITE_OPENAI_URL;
      access.openaiApiKey = "";
    });
    props.onClose();
  };

  return (
    <div className="modal-mask">
      <Modal
        title={Locale.Settings.Channel.DefaultModal.Title}
        onClose={props.onClose}
        actions={[
          <IconButton
            key="reset"
            icon={<ResetIcon />}
            text={Locale.Settings.Channel.DefaultModal.Reset}
            bordered
            onClick={reset}
          />,
          <IconButton
            key="save"
            icon={<ConfirmIcon />}
            text={Locale.Settings.Channel.EditModal.Save}
            type="primary"
            bordered
            onClick={save}
          />,
        ]}
      >
        <List>
          <ListItem
            title={Locale.Settings.Channel.EditModal.Url}
            subTitle={Locale.Settings.Channel.DefaultModal.UrlSubTitle}
          >
            <input
              type="text"
              value={url}
              placeholder={location.origin + ApiPath.OpenAI}
              onChange={(e) => setUrl(e.currentTarget.value)}
            ></input>
          </ListItem>
          <ListItem
            title={Locale.Settings.Channel.EditModal.ApiKey}
            subTitle={Locale.Settings.Channel.DefaultModal.ApiKeySubTitle}
          >
            <PasswordInput
              aria={Locale.Settings.Channel.EditModal.ApiKey}
              value={apiKey}
              type="text"
              placeholder="sk-..."
              onChange={(e) => setApiKey(e.currentTarget.value)}
            />
          </ListItem>
        </List>
      </Modal>
    </div>
  );
}

function EditChannelModal(props: { channel: Channel; onClose: () => void }) {
  const config = useAppConfig();
  const [draft, setDraft] = useState(props.channel);
  const others = config.channels.filter((c) => c.id !== draft.id);

  const save = () => {
    const name = draft.name.trim();
    const url = draft.url.trim();
    const nameError = validateChannelName(name, others);
    if (nameError) {
      return showToast(Locale.Settings.Channel.EditModal.NameError[nameError]);
    }
    if (!url) {
      return showToast(Locale.Settings.Channel.EditModal.UrlError);
    }
    if (draft.spoofPreset && draft.spoofPreset !== "none") {
      if (validateCustomHeaders(draft.customHeaders)) {
        return showToast(Locale.Settings.Channel.EditModal.CustomHeadersError);
      }
      if (validateCustomBody(draft.customBody)) {
        return showToast(Locale.Settings.Channel.EditModal.CustomBodyError);
      }
    }
    const channel = { ...draft, name, url };
    const exists = others.length < config.channels.length;
    config.update((config) => {
      config.channels = exists
        ? config.channels.map((c) => (c.id === channel.id ? channel : c))
        : config.channels.concat(channel);
    });
    props.onClose();
  };

  return (
    <div className="modal-mask">
      <Modal
        title={Locale.Settings.Channel.EditModal.Title}
        onClose={props.onClose}
        actions={[
          <IconButton
            key="save"
            icon={<ConfirmIcon />}
            text={Locale.Settings.Channel.EditModal.Save}
            type="primary"
            bordered
            onClick={save}
          />,
        ]}
      >
        <List>
          <ListItem title={Locale.Settings.Channel.EditModal.Name}>
            <input
              type="text"
              value={draft.name}
              placeholder="My Channel"
              onChange={(e) =>
                setDraft({ ...draft, name: e.currentTarget.value })
              }
            ></input>
          </ListItem>
          <ListItem title={Locale.Settings.Channel.EditModal.Type}>
            <Select
              aria-label={Locale.Settings.Channel.EditModal.Type}
              value={draft.type ?? "openai"}
              onChange={(e) =>
                setDraft({ ...draft, type: e.target.value as ChannelType })
              }
            >
              {CHANNEL_TYPES.map((t) => (
                <option value={t.type} key={t.type}>
                  {t.label()}
                </option>
              ))}
            </Select>
          </ListItem>
          <ListItem
            title={Locale.Settings.Channel.EditModal.Url}
            subTitle={Locale.Settings.Channel.EditModal.UrlSubTitle}
          >
            <input
              type="text"
              value={draft.url}
              placeholder={channelTypeInfo(draft).url}
              onChange={(e) =>
                setDraft({ ...draft, url: e.currentTarget.value })
              }
            ></input>
          </ListItem>
          {draft.type === "azure" && (
            <ListItem title={Locale.Settings.Channel.EditModal.ApiVersion}>
              <input
                type="text"
                value={draft.apiVersion ?? ""}
                placeholder={AZURE_DEFAULT_API_VERSION}
                onChange={(e) =>
                  setDraft({ ...draft, apiVersion: e.currentTarget.value })
                }
              ></input>
            </ListItem>
          )}
          <ListItem title={Locale.Settings.Channel.EditModal.ApiKey}>
            <PasswordInput
              aria={Locale.Settings.Channel.EditModal.ApiKey}
              value={draft.apiKey}
              type="text"
              placeholder="sk-..."
              onChange={(e) =>
                setDraft({ ...draft, apiKey: e.currentTarget.value })
              }
            />
          </ListItem>
          <ListItem
            title={Locale.Settings.Channel.EditModal.SpoofPreset}
            subTitle={
              !getClientConfig()?.isApp &&
              !channelUsesProxy(draft) &&
              draft.spoofPreset &&
              draft.spoofPreset !== "none"
                ? Locale.Settings.Channel.EditModal.SpoofProxyHint
                : undefined
            }
          >
            <Select
              aria-label={Locale.Settings.Channel.EditModal.SpoofPreset}
              value={draft.spoofPreset ?? "none"}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  spoofPreset: e.target.value as ChannelSpoofPreset,
                })
              }
            >
              <option value="none">
                {Locale.Settings.Channel.EditModal.SpoofNone}
              </option>
              <option value="antigravity">Antigravity (agy)</option>
              <option value="claude-code">Claude Code</option>
              <option value="custom">
                {Locale.Settings.Channel.EditModal.SpoofCustom}
              </option>
            </Select>
          </ListItem>
          <ListItem title={Locale.Settings.Channel.EditModal.PromptCache}>
            <input
              type="checkbox"
              checked={isPromptCacheEnabled(draft)}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  enablePromptCache: e.currentTarget.checked,
                })
              }
            />
          </ListItem>
          {draft.spoofPreset && draft.spoofPreset !== "none" && (
            <>
              <ListItem
                title={Locale.Settings.Channel.EditModal.CustomHeaders}
                subTitle={Locale.Settings.Channel.EditModal.CustomHeadersHint}
              >
                <textarea
                  className={styles["channel-json"]}
                  aria-label={Locale.Settings.Channel.EditModal.CustomHeaders}
                  value={draft.customHeaders ?? ""}
                  placeholder={
                    "User-Agent: my-client\nx-client-name: my-client"
                  }
                  onChange={(e) =>
                    setDraft({ ...draft, customHeaders: e.currentTarget.value })
                  }
                />
              </ListItem>
              <ListItem
                title={Locale.Settings.Channel.EditModal.CustomBody}
                subTitle={Locale.Settings.Channel.EditModal.CustomBodyHint}
              >
                <textarea
                  className={styles["channel-json"]}
                  aria-label={Locale.Settings.Channel.EditModal.CustomBody}
                  value={draft.customBody ?? ""}
                  placeholder="{}"
                  onChange={(e) =>
                    setDraft({ ...draft, customBody: e.currentTarget.value })
                  }
                />
              </ListItem>
            </>
          )}
          {!getClientConfig()?.isApp && (
            <ListItem
              title={Locale.Settings.Channel.EditModal.UseProxy}
              subTitle={Locale.Settings.Channel.EditModal.UseProxySubTitle}
            >
              <input
                type="checkbox"
                checked={channelUsesProxy(draft)}
                onChange={(e) =>
                  setDraft({ ...draft, useProxy: e.currentTarget.checked })
                }
              ></input>
            </ListItem>
          )}
        </List>
      </Modal>
    </div>
  );
}

function ChannelRow(props: {
  name: string;
  url: string;
  onEdit: () => void;
  onDelete?: () => void;
  drag?: DraggableProvided;
  dragging?: boolean;
}) {
  return (
    <div
      className={clsx(styles["channel-item"], {
        [styles["channel-item-dragging"]]: props.dragging,
      })}
      ref={props.drag?.innerRef}
      {...props.drag?.draggableProps}
      {...props.drag?.dragHandleProps}
    >
      {props.drag && (
        <div className={styles["channel-drag"]}>
          <DragIcon />
        </div>
      )}
      <div className={styles["channel-header"]}>
        <div className={styles["channel-name"]}>{props.name}</div>
        <div className={styles["channel-url"]}>{props.url}</div>
      </div>
      <div className={styles["channel-buttons"]}>
        {props.onDelete && (
          <IconButton
            icon={<ClearIcon />}
            text={Locale.Settings.Channel.Modal.Delete}
            onClick={props.onDelete}
          />
        )}
        <IconButton
          icon={<EditIcon />}
          text={Locale.Settings.Channel.Modal.Edit}
          onClick={props.onEdit}
        />
      </div>
    </div>
  );
}

function ModelChecklist(props: {
  items: {
    key: string;
    name: string;
    hint?: string;
    checked: boolean;
    // tested capabilities, see model-caps.ts
    model: string;
    providerName: string;
  }[];
  onToggle: (key: string, checked: boolean) => void;
  onAdd: (name: string) => void;
  actions?: JSX.Element;
}) {
  const [input, setInput] = useState("");
  const name = input.trim();
  const shown = props.items.filter((i) =>
    i.name.toLowerCase().includes(name.toLowerCase()),
  );
  const canAdd =
    name.length > 0 &&
    !/[,=]/.test(name) &&
    !props.items.some((i) => i.name === name);
  const add = () => {
    if (!canAdd) return;
    props.onAdd(name);
    setInput("");
  };

  return (
    <>
      <div className={styles["model-toolbar"]}>
        <input
          type="text"
          className={styles["model-search"]}
          placeholder={Locale.Settings.Channel.Models.Search}
          value={input}
          onChange={(e) => setInput(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        ></input>
        <IconButton
          icon={<AddIcon />}
          text={Locale.Settings.Channel.Models.Add}
          bordered
          disabled={!canAdd}
          onClick={add}
        />
        {props.actions}
        <IconButton
          icon={<ResetIcon />}
          text={Locale.Settings.Channel.Models.RetestAll}
          bordered
          onClick={() =>
            props.items
              .filter((i) => i.checked)
              .forEach((i) => queueModelTest(i.model, i.providerName))
          }
        />
      </div>
      <div className={styles.list}>
        {shown.length === 0 ? (
          <div className={styles.empty}>
            {Locale.Settings.Channel.Models.Empty}
          </div>
        ) : (
          shown.map((i) => (
            <label key={i.key} className={styles["model-item"]}>
              <input
                type="checkbox"
                checked={i.checked}
                onChange={(e) => props.onToggle(i.key, e.currentTarget.checked)}
              ></input>
              <span className={styles["model-name"]}>{i.name}</span>
              {i.hint && <span className={styles["model-hint"]}>{i.hint}</span>}
              {i.checked && capsLabel(i.model, i.providerName) && (
                <>
                  <span
                    className={styles["model-caps"]}
                    title={
                      getModelCaps(i.model, i.providerName)?.error ?? undefined
                    }
                  >
                    {capsLabel(i.model, i.providerName)}
                  </span>
                  <span
                    className={styles["model-retest"]}
                    title={Locale.Settings.Channel.Models.Retest}
                    onClick={(e) => {
                      // the row is a label, don't toggle the checkbox
                      e.preventDefault();
                      queueModelTest(i.model, i.providerName);
                    }}
                  >
                    <ResetIcon />
                  </span>
                </>
              )}
            </label>
          ))
        )}
      </div>
    </>
  );
}

// default channel visibility is stored as +/- entries in config.customModels,
// the same string as the "custom models" setting
function setModelToken(customModels: string, fullName: string, on: boolean) {
  return customModels
    .split(",")
    .filter((t) => t && t.replace(/^[+-]/, "") !== fullName)
    .concat(`${on ? "+" : "-"}${fullName}`)
    .join(",");
}

function DefaultChannelModels() {
  const config = useAppConfig();
  const accessStore = useAccessStore();
  const models = useMemo(
    () =>
      collectModels(
        config.models,
        [config.customModels, accessStore.customModels].join(","),
      ),
    [accessStore.customModels, config.customModels, config.models],
  );

  return (
    <ModelChecklist
      items={models.map((m) => ({
        key: `${m.name}@${m.provider?.id}`,
        name: m.displayName,
        hint: m.provider?.providerName,
        checked: m.available,
        model: m.name,
        providerName: m.provider?.providerName ?? "",
      }))}
      onToggle={(key, checked) =>
        config.update(
          (config) =>
            (config.customModels = setModelToken(
              config.customModels,
              key,
              checked,
            )),
        )
      }
      onAdd={(name) =>
        config.update(
          (config) =>
            (config.customModels = [config.customModels, `+${name}`]
              .filter((v) => v)
              .join(",")),
        )
      }
    />
  );
}

function ChannelModels(props: { channel: Channel }) {
  const config = useAppConfig();
  const { channel } = props;
  const [fetched, setFetched] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);

  const setModels = (models: string[]) =>
    config.update((config) => {
      const c = config.channels.find((c) => c.id === channel.id);
      if (c) c.models = models;
    });

  const isGoogle = channel.type === "google";
  const fetchModels = async () => {
    setFetching(true);
    try {
      const modelPath = isGoogle
        ? "v1beta/models?pageSize=1000"
        : OpenaiPath.ListModelPath; // anthropic uses the same path and shape
      const path = channelPath(channel, modelPath);
      const headers = channelHeaders(channel);
      const res = await fetch(path, {
        method: "GET",
        headers,
      });
      await checkApiResponse(res, path, headers);
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
      const json = await res.json();
      setFetched(
        isGoogle
          ? (json as GeminiListModelResponse).models
              .filter(
                (m) =>
                  m.supportedGenerationMethods?.includes("generateContent"),
              )
              .map((m) => m.name.replace(/^models\//, ""))
          : (json as OpenAIListModelResponse).data.map((m) => m.id),
      );
    } catch (e) {
      if (!showApiPageError(e)) {
        showToast(
          Locale.Settings.Channel.Models.FetchFailed((e as Error).message),
        );
      }
    } finally {
      setFetching(false);
    }
  };

  const names = Array.from(new Set([...channel.models, ...fetched]));

  return (
    <ModelChecklist
      items={names.map((n) => ({
        key: n,
        name: n,
        checked: channel.models.includes(n),
        model: n,
        providerName: channel.name,
      }))}
      onToggle={(name, checked) =>
        setModels(
          checked
            ? channel.models.concat(name)
            : channel.models.filter((m) => m !== name),
        )
      }
      onAdd={(name) => setModels(channel.models.concat(name))}
      actions={
        // azure has no api to list deployments, they are typed in by name
        channel.type === "azure" ? undefined : (
          <IconButton
            icon={<DownloadIcon />}
            text={
              fetching
                ? Locale.Settings.Channel.Models.Fetching
                : Locale.Settings.Channel.Models.Fetch
            }
            bordered
            disabled={fetching}
            onClick={fetchModels}
          />
        )
      }
    />
  );
}

export function ChannelConfigModal(props: { onClose: () => void }) {
  const config = useAppConfig();
  const accessStore = useAccessStore();
  const [tab, setTab] = useState<"channel" | "model">("channel");
  const [modelChannelId, setModelChannelId] = useState(DEFAULT_CHANNEL_ID);
  const [editingChannel, setEditingChannel] = useState<Channel>();
  const [editingDefault, setEditingDefault] = useState(false);

  const defaultUrl =
    accessStore.useCustomConfig && accessStore.openaiUrl
      ? accessStore.openaiUrl
      : SITE_OPENAI_URL;
  const modelChannel = config.channels.find((c) => c.id === modelChannelId);

  const deleteChannel = async (channel: Channel) => {
    if (
      await showConfirm(
        Locale.Settings.Channel.Modal.ConfirmDelete(channel.name),
      )
    ) {
      config.update(
        (config) =>
          (config.channels = config.channels.filter(
            (c) => c.id !== channel.id,
          )),
      );
    }
  };

  const onDragEnd: OnDragEndResponder = ({ source, destination }) => {
    if (!destination || destination.index === source.index) return;
    config.update((config) => {
      const [moved] = config.channels.splice(source.index, 1);
      config.channels.splice(destination.index, 0, moved);
    });
  };

  return (
    <div className="modal-mask">
      <Modal
        title={Locale.Settings.Channel.Modal.Title}
        onClose={props.onClose}
        actions={[
          <IconButton
            key="add"
            icon={<AddIcon />}
            text={Locale.Settings.Channel.Modal.Add}
            bordered
            onClick={() =>
              setEditingChannel({
                id: nanoid(),
                name: "",
                url: "",
                apiKey: "",
                models: [],
                type: "openai",
              })
            }
          />,
        ]}
      >
        <div className={styles["channel-modal"]}>
          <div className={styles.tabs}>
            {(["channel", "model"] as const).map((t) => (
              <div
                key={t}
                className={clsx(styles.tab, {
                  [styles["tab-active"]]: tab === t,
                })}
                onClick={() => setTab(t)}
              >
                {t === "channel"
                  ? Locale.Settings.Channel.Modal.ChannelTab
                  : Locale.Settings.Channel.Modal.ModelTab}
              </div>
            ))}
          </div>

          {tab === "channel" ? (
            <div className={styles.list}>
              <ChannelRow
                name={Locale.Settings.Channel.Modal.Default}
                url={
                  defaultUrl.startsWith("/")
                    ? location.origin + defaultUrl
                    : defaultUrl
                }
                onEdit={() => {
                  if (!accessStore.hideUserApiKey)
                    return setEditingDefault(true);
                  setModelChannelId(DEFAULT_CHANNEL_ID);
                  setTab("model");
                }}
              />
              {config.channels.length > 0 && (
                <DragDropContext onDragEnd={onDragEnd}>
                  <Droppable droppableId="channel-list">
                    {(provided) => (
                      <div ref={provided.innerRef} {...provided.droppableProps}>
                        {config.channels.map((c, i) => (
                          <Draggable draggableId={c.id} index={i} key={c.id}>
                            {(provided, snapshot) => (
                              <ChannelRow
                                name={`${c.name} · ${channelTypeInfo(
                                  c,
                                ).label()}`}
                                url={c.url}
                                onEdit={() => setEditingChannel(c)}
                                onDelete={() => deleteChannel(c)}
                                drag={provided}
                                dragging={snapshot.isDragging}
                              />
                            )}
                          </Draggable>
                        ))}
                        {provided.placeholder}
                      </div>
                    )}
                  </Droppable>
                </DragDropContext>
              )}
            </div>
          ) : (
            <>
              <List>
                <ListItem title={Locale.Settings.Channel.Models.Channel}>
                  <Select
                    aria-label={Locale.Settings.Channel.Models.Channel}
                    value={modelChannel?.id ?? DEFAULT_CHANNEL_ID}
                    onChange={(e) => setModelChannelId(e.target.value)}
                  >
                    <option value={DEFAULT_CHANNEL_ID}>
                      {Locale.Settings.Channel.Modal.Default}
                    </option>
                    {config.channels.map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </ListItem>
              </List>
              {modelChannel ? (
                <ChannelModels key={modelChannel.id} channel={modelChannel} />
              ) : (
                <DefaultChannelModels />
              )}
            </>
          )}
        </div>
      </Modal>

      {editingChannel && (
        <EditChannelModal
          channel={editingChannel}
          onClose={() => setEditingChannel(undefined)}
        />
      )}
      {editingDefault && (
        <EditDefaultChannelModal onClose={() => setEditingDefault(false)} />
      )}
    </div>
  );
}
