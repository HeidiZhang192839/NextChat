/**
 * @jest-environment node
 */
test("Branching copies messages up to the chosen one into a new chat", async () => {
  const { useChatStore } = await import("../app/store");
  const { createMessage } = await import("../app/store/chat");

  const store = useChatStore.getState();
  const msgs = ["q1", "a1", "q2", "a2"].map((content, i) =>
    createMessage({ role: i % 2 ? "assistant" : "user", content }),
  );
  store.updateTargetSession(store.currentSession(), (session) => {
    session.messages = msgs;
  });
  const original = store.currentSession();

  useChatStore.getState().forkSession(msgs[1].id);

  const branch = useChatStore.getState().currentSession();
  expect(branch.id).not.toBe(original.id);
  expect(branch.messages.map((m) => m.content)).toEqual(["q1", "a1"]);
  expect(branch.messages[0].id).not.toBe(msgs[0].id);
  // the original chat is untouched
  const kept = useChatStore
    .getState()
    .sessions.find((s) => s.id === original.id)!;
  expect(kept.messages.map((m) => m.content)).toEqual(["q1", "a1", "q2", "a2"]);
});
