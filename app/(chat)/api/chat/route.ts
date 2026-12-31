import { chatRequest } from "@/ai/messages";
import { customModel } from "@/ai";
import { auth } from "@/app/(auth)/auth";
import { createMessage, getChatById } from "@/app/db";
import { streamText } from "ai";

export async function POST(request: Request) {
  const session = await auth();
  const author = session?.user?.email;
  if (!author) return new Response("Unauthorized", { status: 401 });

  const parsed = chatRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response("Invalid chat", { status: 400 });
  const { id, messages, selectedFilePathnames } = parsed.data;
  const chat = await getChatById({ id });
  if (chat && chat.author !== author)
    return new Response("Not found", { status: 404 });

  const result = streamText({
    model: customModel,
    system:
      "you are a friendly assistant! keep your responses concise and helpful.",
    messages,
    providerOptions: {
      files: {
        selection: selectedFilePathnames,
      },
    },
    onFinish: async ({ text }) => {
      await createMessage({
        id,
        messages: [...messages, { role: "assistant", content: text }],
        author,
      });
    },
    experimental_telemetry: {
      isEnabled: true,
      functionId: "stream-text",
    },
  });

  return result.toUIMessageStreamResponse();
}
