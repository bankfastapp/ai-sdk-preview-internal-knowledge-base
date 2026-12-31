import type { UIMessage } from "ai";
import { z } from "zod";

const role = z.enum(["user", "assistant"]);
const savedMessage = z.object({
  role,
  id: z.string().optional(),
  content: z.string(),
});

export type SavedMessage = z.infer<typeof savedMessage>;

// Older versions wrote a serialized JSON string to the JSON column.
export function readHistory(value: unknown): SavedMessage[] {
  return z
    .array(savedMessage)
    .parse(typeof value === "string" ? JSON.parse(value) : value);
}

export function toUIMessage(message: SavedMessage, index: number): UIMessage {
  return {
    role: message.role,
    id: message.id ?? `history-${index}`,
    parts: [{ type: "text", text: message.content }],
  };
}

export function messageText(message: Pick<UIMessage, "parts">): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

// Keep the persisted, text-only contract for history and question retrieval.
export const chatRequest = z.object({
  id: z.string().min(1),
  selectedFilePathnames: z.array(z.string()).default([]),
  messages: z
    .array(
      z
        .object({
          role,
          parts: z
            .array(
              z.discriminatedUnion("type", [
                z.object({ type: z.literal("text"), text: z.string() }),
                // The SDK inserts this marker before streamed assistant text.
                z.object({ type: z.literal("step-start") }),
              ]),
            )
            .refine((parts) =>
              parts.some((part) => part.type === "text" && part.text.trim()),
            ),
        })
        .transform(({ role, parts }) => ({
          role,
          content: messageText({ parts }),
        })),
    )
    .min(1)
    .refine((messages) => messages.at(-1)?.role === "user"),
});
