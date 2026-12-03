import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import type { Context, Interrupt, Message } from "@ag-ui/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WfoChat, type WfoChatAction, type WfoChatAsk, type WfoChatProps } from "./WfoChat";

/** A run the fake agent was asked for: the thread it ran on and the messages it carried. */
interface Run {
  threadId: string;
  messages: Message[];
  context: Context[];
  resume?: unknown;
}

interface Subscriber {
  onMessagesChanged?: (p: { messages: Message[] }) => void;
  onRunFinishedEvent?: (p: { outcome?: string; interrupts?: Interrupt[] }) => void;
}

const fake = vi.hoisted(() => ({
  agents: [] as { threadId: string }[],
  runs: [] as Run[],
  /** How the next run ends; `hold` keeps it going until `release` is called. */
  next: "done" as "done" | "hold" | "interrupt",
  release: null as (() => void) | null,
}));

vi.mock("@ag-ui/client", () => ({
  HttpAgent: class {
    threadId: string;
    url: string;
    messages: Message[] = [];
    pendingInterrupts: Interrupt[] = [];
    headers: Record<string, string> = {};
    private subscriber: Subscriber = {};

    constructor({ url, threadId }: { url: string; threadId: string }) {
      this.url = url;
      this.threadId = threadId;
      fake.agents.push(this);
    }
    subscribe(subscriber: Subscriber) {
      this.subscriber = subscriber;
      return { unsubscribe() {} };
    }
    abortRun() {
      fake.release?.();
    }
    setMessages(messages: Message[]) {
      this.messages = messages;
    }
    async runAgent({ context, resume }: { context: Context[]; resume?: unknown }) {
      fake.runs.push({ threadId: this.threadId, messages: [...this.messages], context, resume });
      const how = fake.next;
      fake.next = "done";
      if (how === "hold") await new Promise<void>((resolve) => (fake.release = resolve));
      if (how === "interrupt") {
        const interrupt = { id: "form-1", reason: "input_required", message: "A form" } as Interrupt;
        this.pendingInterrupts = [interrupt];
        this.subscriber.onRunFinishedEvent?.({ outcome: "interrupt", interrupts: [interrupt] });
      } else {
        this.pendingInterrupts = [];
        this.subscriber.onRunFinishedEvent?.({ outcome: "success" });
      }
      return { result: undefined, newMessages: [] };
    }
  },
}));

/** The chats API: no chats, and every thread new to the agent. */
function fetchStub(input: RequestInfo | URL): Promise<Response> {
  const url = String(input);
  if (url.includes("?limit=")) return Promise.resolve(Response.json([]));
  return Promise.resolve(Response.json({ detail: "Not found" }, { status: 404 }));
}

/** The popup renders into a shadow root; the queries look inside it. */
function popup(container: HTMLElement) {
  const root = container.querySelector(".wfo-chat-host")?.shadowRoot;
  if (!root) throw new Error("no shadow root");
  return within(root as unknown as HTMLElement);
}

const userTexts = (run: Run) => run.messages.filter((m) => m.role === "user").map((m) => m.content);

const workflowContext = (workflow: string): Context[] => [
  { description: "wfo_page", value: JSON.stringify({ v: 1, page: "new_workflow", form: { workflow } }) },
];

async function settle() {
  // Let the fetches, the runs and the effects they set off run out.
  for (let i = 0; i < 5; i++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function renderChat(props: WfoChatProps) {
  const result = render(<WfoChat {...props} />);
  await settle();
  return result;
}

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}; // jsdom has no layout
  sessionStorage.clear();
  fake.agents.length = 0;
  fake.runs.length = 0;
  fake.next = "done";
  fake.release = null;
  vi.stubGlobal("fetch", vi.fn(fetchStub));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ask", () => {
  it("opens the popup on the chat and sends the text", async () => {
    const { container, rerender } = await renderChat({});
    expect(popup(container).queryByRole("dialog")).toBeNull();

    rerender(<WfoChat ask={{ id: "a1", text: "What is on this page?" }} />);
    await settle();

    const view = popup(container);
    expect(view.getByRole("dialog")).toBeTruthy();
    expect(view.getByTitle("Your chats")).toBeTruthy(); // the back button: the chat view, not the list
    expect(fake.runs.map(userTexts)).toEqual([["What is on this page?"]]);
  });

  it("asks in a new chat, sending only after the new thread's agent exists", async () => {
    const { rerender } = await renderChat({});
    const before = sessionStorage.getItem("wfo-chat:default:thread");
    expect(fake.agents.map((a) => a.threadId)).toEqual([before]);

    rerender(<WfoChat ask={{ id: "a1", text: "Fill this form", newChat: true }} />);
    await settle();

    const after = sessionStorage.getItem("wfo-chat:default:thread");
    expect(after).not.toEqual(before);
    expect(fake.agents.map((a) => a.threadId)).toEqual([before, after]);
    expect(fake.runs).toHaveLength(1);
    expect(fake.runs[0].threadId).toEqual(after);
    expect(userTexts(fake.runs[0])).toEqual(["Fill this form"]);
  });

  it("waits out a reply in progress before asking in a new chat", async () => {
    const { rerender } = await renderChat({ ask: { id: "a1", text: "First" } });
    const first = fake.runs[0].threadId;
    fake.next = "hold";
    rerender(<WfoChat ask={{ id: "a2", text: "Second" }} />);
    await settle();
    expect(fake.runs).toHaveLength(2); // held: the reply is on its way

    rerender(<WfoChat ask={{ id: "a3", text: "Third", newChat: true }} />);
    await settle(); // the switch stops the held reply, then the question goes out

    expect(fake.runs.map(userTexts)).toEqual([["First"], ["Second"], ["Third"]]);
    expect(fake.runs[1].threadId).toEqual(first);
    expect(fake.runs[2].threadId).not.toEqual(first);
    expect(fake.runs[2].threadId).toEqual(sessionStorage.getItem("wfo-chat:default:thread"));
  });

  it("sends once per id, across renders and remounts", async () => {
    const ask: WfoChatAsk = { id: "a1", text: "Once" };
    const { rerender, unmount } = await renderChat({ ask });
    rerender(<WfoChat ask={ask} />);
    rerender(<WfoChat ask={{ ...ask }} title="Another title" />);
    await settle();
    expect(fake.runs).toHaveLength(1);

    unmount();
    await renderChat({ ask });
    expect(fake.runs).toHaveLength(1);

    cleanup();
    await renderChat({ ask: { id: "a2", text: "Again" } });
    expect(fake.runs.map(userTexts)).toEqual([["Once"], ["Again"]]);
  });

  it("sends an ask present at the first mount", async () => {
    const { container } = await renderChat({ ask: { id: "a1", text: "Hello", newChat: true } });
    expect(popup(container).getByRole("dialog")).toBeTruthy();
    expect(fake.runs.map(userTexts)).toEqual([["Hello"]]);
    expect(fake.runs[0].threadId).toEqual(sessionStorage.getItem("wfo-chat:default:thread"));
  });
  it("waits for a stored chat's history before it sends an ask present at the first mount", async () => {
    sessionStorage.setItem("wfo-chat:default:thread", "old-thread");
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        String(input).includes("old-thread")
          ? new Promise<Response>((resolve) => (answer = resolve))
          : fetchStub(input),
      ),
    );
    render(<WfoChat ask={{ id: "a1", text: "Hello" }} />);
    await settle();
    expect(fake.runs).toEqual([]); // the history has not arrived
    await act(async () => answer(Response.json({ thread_id: "old-thread", messages: [], pending: null })));
    await settle();
    expect(fake.runs.map((r) => [r.threadId, userTexts(r)])).toEqual([["old-thread", ["Hello"]]]);
  });

  it("keeps the original form context when the page changes while a new-chat ask is queued", async () => {
    sessionStorage.setItem("wfo-chat:default:thread", "old-thread");
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) =>
        String(input).includes("old-thread")
          ? new Promise<Response>((resolve) => (answer = resolve))
          : fetchStub(input),
      ),
    );
    const ask = { id: "fill", text: "Help me fill this form", newChat: true };
    const first = workflowContext("create_alpha");
    const second = workflowContext("create_beta");
    const actions = [{ id: "page", label: "Ask about this page", text: "Help me with this page" }];
    const { container, rerender } = await renderChat({ ask, context: first, actions });
    expect(fake.runs).toEqual([]);

    rerender(<WfoChat ask={ask} context={second} actions={actions} />);
    await act(async () => answer(Response.json({ thread_id: "old-thread", messages: [], pending: null })));
    await settle();
    expect(fake.runs.map((run) => run.context)).toEqual([first]);

    fireEvent.click(popup(container).getByRole("button", { name: "Ask about this page" }));
    await settle();
    expect(fake.runs.map((run) => run.context)).toEqual([first, second]);
  });

  it("uses the context captured by the host before the popup receives the ask", async () => {
    const first = workflowContext("create_alpha");
    const second = workflowContext("create_beta");
    await renderChat({ context: second, ask: { id: "fill", text: "Help me fill this form", context: first } });
    expect(fake.runs.map((run) => run.context)).toEqual([first]);
  });
});

describe("actions", () => {
  const actions: WfoChatAction[] = [{ id: "page", label: "Ask about this page", text: "Help me with this page" }];

  it("sends an action's text into the chat on screen", async () => {
    const { container } = await renderChat({ defaultOpen: true, actions });
    const view = popup(container);
    expect(view.queryByRole("button", { name: "Ask about this page" })).toBeNull(); // the chats list has none

    fireEvent.click(view.getByRole("button", { name: "New chat" }));
    await settle();
    const thread = sessionStorage.getItem("wfo-chat:default:thread");

    fireEvent.click(view.getByRole("button", { name: "Ask about this page" }));
    await settle();
    expect(fake.runs).toHaveLength(1);
    expect(fake.runs[0].threadId).toEqual(thread);
    expect(userTexts(fake.runs[0])).toEqual(["Help me with this page"]);
    expect(sessionStorage.getItem("wfo-chat:default:thread")).toEqual(thread); // no new chat
  });

  it("is disabled while a reply is on its way", async () => {
    fake.next = "hold";
    const { container } = await renderChat({ ask: { id: "a1", text: "Working" }, actions });
    const chip = popup(container).getByRole("button", { name: "Ask about this page" }) as HTMLButtonElement;
    expect(chip.disabled).toBe(true);

    fireEvent.click(chip);
    await act(async () => fake.release?.());
    await settle();
    expect(chip.disabled).toBe(false);
    expect(fake.runs).toHaveLength(1);
  });

  it("is disabled while a form waits for an answer, and leaves the form open", async () => {
    fake.next = "interrupt";
    const { container } = await renderChat({ ask: { id: "a1", text: "Start a workflow" }, actions });
    const view = popup(container);
    expect(view.getByText("Waiting for your answer")).toBeTruthy();
    const chip = view.getByRole("button", { name: "Ask about this page" }) as HTMLButtonElement;
    expect(chip.disabled).toBe(true);

    fireEvent.click(chip);
    await settle();
    expect(fake.runs).toHaveLength(1); // no cancel run, no message
    expect(view.getByText("Waiting for your answer")).toBeTruthy();
  });
});
