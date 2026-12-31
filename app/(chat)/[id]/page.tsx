import { readHistory } from "@/ai/messages";
import { getChatById } from "@/app/db";
import { notFound } from "next/navigation";
import { Chat as PreviewChat } from "@/components/chat";
import { auth } from "@/app/(auth)/auth";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.email) notFound();
  const chat = await getChatById({ id });
  if (!chat || chat.author !== session.user.email) notFound();

  return (
    <PreviewChat
      id={chat.id}
      initialMessages={readHistory(chat.messages)}
      session={session}
    />
  );
}
