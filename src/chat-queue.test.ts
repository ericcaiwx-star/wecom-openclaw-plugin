import { afterEach, describe, expect, it, vi } from "vitest";
import {
  _resetChatQueueState,
  enqueueWeComChatTask,
  type WeComChatTaskAdoptionLifecycle,
} from "./chat-queue.js";

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

afterEach(() => {
  _resetChatQueueState();
});

describe("WeCom chat queue", () => {
  it("releases the chat lane when core adopts a turn that is still running", async () => {
    const firstCompletion = createDeferred();
    const started: string[] = [];
    let adoption: WeComChatTaskAdoptionLifecycle | undefined;
    let firstSettled = false;

    enqueueWeComChatTask({
      accountId: "work",
      chatId: "alice",
      task: async (candidate) => {
        adoption = candidate;
        started.push("ask_user");
        try {
          await firstCompletion.promise;
        } finally {
          firstSettled = true;
        }
      },
    });
    const answer = enqueueWeComChatTask({
      accountId: "work",
      chatId: "alice",
      task: async () => {
        started.push("answer");
      },
    });

    try {
      await vi.waitFor(() => expect(started).toEqual(["ask_user"]));
      expect(answer.status).toBe("queued");
      expect(adoption).toBeDefined();

      await adoption?.onAdopted();

      await vi.waitFor(() => expect(started).toEqual(["ask_user", "answer"]));
      expect(firstSettled).toBe(false);
      await answer.promise;
    } finally {
      firstCompletion.resolve();
    }
  });

  it("falls back to settlement when a task fails before core adoption", async () => {
    const started: string[] = [];

    const failed = enqueueWeComChatTask({
      accountId: "work",
      chatId: "alice",
      task: async () => {
        started.push("failed");
        throw new Error("dispatch failed before adoption");
      },
    });
    const next = enqueueWeComChatTask({
      accountId: "work",
      chatId: "alice",
      task: async () => {
        started.push("next");
      },
    });

    await expect(failed.promise).rejects.toThrow("dispatch failed before adoption");
    await next.promise;

    expect(started).toEqual(["failed", "next"]);
  });

  it("keeps different chats independent", async () => {
    const firstCompletion = createDeferred();
    const started: string[] = [];

    enqueueWeComChatTask({
      accountId: "work",
      chatId: "alice",
      task: async () => {
        started.push("alice");
        await firstCompletion.promise;
      },
    });
    const bob = enqueueWeComChatTask({
      accountId: "work",
      chatId: "bob",
      task: async () => {
        started.push("bob");
      },
    });

    try {
      await bob.promise;
      expect(started).toEqual(["alice", "bob"]);
    } finally {
      firstCompletion.resolve();
    }
  });
});
