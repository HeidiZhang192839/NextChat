import DeleteIcon from "../icons/delete.svg";
import PinIcon from "../icons/pin.svg";

import styles from "./home.module.scss";
import {
  DragDropContext,
  Droppable,
  Draggable,
  OnDragEndResponder,
} from "@hello-pangea/dnd";

import { useChatStore } from "../store";

import Locale from "../locales";
import { useLocation, useNavigate } from "react-router-dom";
import { Path } from "../constant";
import { MaskAvatar } from "./mask";
import { Mask } from "../store/mask";
import { useRef, useEffect, useState } from "react";
import { ActionMenu, ActionMenuItem } from "./ui-lib";
import clsx from "clsx";

function MoreHorizIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  );
}

export function ChatItem(props: {
  onClick?: () => void;
  onDelete?: () => void;
  onTogglePin?: () => void;
  pinned?: boolean;
  title: string;
  count: number;
  time: string;
  selected: boolean;
  id: string;
  index: number;
  narrow?: boolean;
  mask: Mask;
}) {
  const draggableRef = useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (props.selected && draggableRef.current) {
      draggableRef.current?.scrollIntoView({
        block: "center",
      });
    }
  }, [props.selected]);

  const { pathname: currentPath } = useLocation();

  const menuItems: ActionMenuItem[] = [
    {
      key: "pin",
      label: props.pinned ? Locale.ChatItem.Unpin : Locale.ChatItem.Pin,
      icon: <PinIcon />,
      onClick: () => props.onTogglePin?.(),
    },
    ...(!props.pinned
      ? [
          {
            key: "delete",
            label: Locale.Chat.Actions.Delete,
            icon: <DeleteIcon />,
            danger: true,
            dividerBefore: true,
            onClick: () => props.onDelete?.(),
          },
        ]
      : []),
  ];

  return (
    <Draggable draggableId={`${props.id}`} index={props.index}>
      {(provided) => (
        <div
          className={clsx(styles["chat-item"], {
            [styles["chat-item-selected"]]:
              props.selected &&
              (currentPath === Path.Chat || currentPath === Path.Home),
          })}
          onClick={props.onClick}
          ref={(ele) => {
            draggableRef.current = ele;
            provided.innerRef(ele);
          }}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          title={`${props.title}\n${Locale.ChatItem.ChatItemCount(
            props.count,
          )}`}
        >
          {props.narrow ? (
            <div className={styles["chat-item-narrow"]}>
              <div className={clsx(styles["chat-item-avatar"], "no-dark")}>
                <MaskAvatar
                  avatar={props.mask.avatar}
                  model={props.mask.modelConfig.model}
                />
              </div>
              <div className={styles["chat-item-narrow-count"]}>
                {props.count}
              </div>
            </div>
          ) : (
            <>
              <div className={styles["chat-item-main"]}>
                {props.pinned && (
                  <span className={styles["chat-item-pin-badge"]}>
                    <PinIcon />
                  </span>
                )}
                <div className={styles["chat-item-title"]}>{props.title}</div>
              </div>
              <button
                type="button"
                className={clsx(styles["chat-item-more-btn"], "no-dark")}
                aria-label="More"
                aria-expanded={menuOpen}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setMenuOpen(true);
                }}
              >
                <MoreHorizIcon />
              </button>
            </>
          )}
          {menuOpen && (
            <ActionMenu
              title={props.title}
              items={menuItems}
              onClose={() => setMenuOpen(false)}
            />
          )}
        </div>
      )}
    </Draggable>
  );
}

export function ChatList(props: { narrow?: boolean }) {
  const [sessions, selectedIndex, selectSession, moveSession] = useChatStore(
    (state) => [
      state.sessions,
      state.currentSessionIndex,
      state.selectSession,
      state.moveSession,
    ],
  );
  const chatStore = useChatStore();
  const navigate = useNavigate();

  const onDragEnd: OnDragEndResponder = (result) => {
    const { destination, source } = result;
    if (!destination) {
      return;
    }

    if (
      destination.droppableId === source.droppableId &&
      destination.index === source.index
    ) {
      return;
    }

    // keep pinned sessions above unpinned ones
    const pinnedCount = chatStore.pinnedCount();
    if (
      sessions[source.index].pinned
        ? destination.index >= pinnedCount
        : destination.index < pinnedCount
    ) {
      return;
    }

    moveSession(source.index, destination.index);
  };

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <Droppable droppableId="chat-list">
        {(provided) => (
          <div
            className={styles["chat-list"]}
            ref={provided.innerRef}
            {...provided.droppableProps}
          >
            {sessions.map((item, i) => (
              <ChatItem
                title={item.topic}
                time={new Date(item.lastUpdate).toLocaleString()}
                count={item.messages.length}
                key={item.id}
                id={item.id}
                index={i}
                selected={i === selectedIndex}
                onClick={() => {
                  navigate(Path.Chat);
                  selectSession(i);
                }}
                onDelete={() => {
                  chatStore.deleteSession(i);
                }}
                pinned={item.pinned}
                onTogglePin={() => chatStore.togglePinSession(i)}
                narrow={props.narrow}
                mask={item.mask}
              />
            ))}
            {provided.placeholder}
          </div>
        )}
      </Droppable>
    </DragDropContext>
  );
}
