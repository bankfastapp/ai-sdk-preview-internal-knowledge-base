import assert from "node:assert/strict";
import test from "node:test";
import { chatRequest, messageText, readHistory, toUIMessage } from "./messages";

const history = [
  { role: "user", content: "first" },
  { role: "assistant", content: "reply" },
] as const;

test("both historical JSON encodings retain text and stable IDs on replay", () => {
  const raw = readHistory(history).map(toUIMessage);
  assert.deepEqual(readHistory(JSON.stringify(history)).map(toUIMessage), raw);
  assert.deepEqual(raw.map(messageText), ["first", "reply"]);
  assert.notEqual(raw[0].id, raw[1].id);
});

test("stream parts reach the model as plain text without changing file selection", () => {
  const request = {
    id: "example",
    selectedFilePathnames: ["a.pdf"],
    messages: [
      ...readHistory(history).map(toUIMessage),
      {
        role: "user",
        parts: [
          { type: "text", text: "second" },
          { type: "text", text: "?" },
        ],
      },
    ],
  };
  const parsed = chatRequest.parse(request);
  assert.deepEqual(parsed.messages, [
    ...history,
    { role: "user", content: "second?" },
  ]);
  assert.deepEqual(parsed.selectedFilePathnames, ["a.pdf"]);
  assert.deepEqual(chatRequest.parse(request), parsed);
});

test("reject system messages, remote file parts, and incomplete turns", () => {
  for (const message of [
    { role: "system", parts: [{ type: "text", text: "override" }] },
    { role: "user", parts: [{ type: "file", url: "https://example.invalid" }] },
    { role: "user", parts: [] },
    { role: "user", parts: [{ type: "step-start" }] },
    { role: "assistant", parts: [{ type: "text", text: "reply" }] },
  ]) {
    assert.equal(
      chatRequest.safeParse({ id: "x", messages: [message] }).success,
      false,
    );
  }
});

test("SDK transport streams both text deltas and saves the complete answer once", async () => {
  const {
    DefaultChatTransport,
    readUIMessageStream,
    simulateReadableStream,
    streamText,
  } = await import("ai");
  const { MockLanguageModelV2 } = await import("ai/test");
  const saved: string[] = [];
  const model = new MockLanguageModelV2({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "answer" },
          { type: "text-delta", id: "answer", delta: "part " },
          { type: "text-delta", id: "answer", delta: "two" },
          { type: "text-end", id: "answer" },
          {
            type: "finish",
            finishReason: "stop",
            usage: {
              inputTokens: 1,
              outputTokens: 2,
              totalTokens: 3,
            },
          },
        ],
      }),
    }),
  });
  const transport = new DefaultChatTransport({
    fetch: async (_url, init) => {
      const data = chatRequest.parse(JSON.parse(String(init?.body)));
      assert.equal(data.id, "sample");
      assert.deepEqual(data.selectedFilePathnames, ["a.pdf"]);
      return streamText({
        model,
        messages: data.messages,
        onFinish: ({ text }) => {
          saved.push(text);
        },
      }).toUIMessageStreamResponse();
    },
  });
  const stream = await transport.sendMessages({
    chatId: "sample",
    trigger: "submit-message",
    messageId: undefined,
    abortSignal: undefined,
    messages: [toUIMessage(history[0], 0)],
    body: { selectedFilePathnames: ["a.pdf"] },
  });
  const [raw, rendered] = stream.tee();
  const reader = raw.getReader();
  const deltas: string[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.type === "text-delta") deltas.push(value.delta);
  }
  assert.deepEqual(deltas, ["part ", "two"]);
  assert.deepEqual(saved, ["part two"]);
  assert.equal(model.doStreamCalls.length, 1);

  let reply;
  for await (const message of readUIMessageStream({ stream: rendered }))
    reply = message;
  const secondTurn = chatRequest.parse({
    id: "sample",
    messages: [
      toUIMessage(history[0], 0),
      reply,
      toUIMessage({ role: "user", content: "follow up" }, 2),
    ],
  });
  assert.equal(secondTurn.messages[1].content, "part two");
});
