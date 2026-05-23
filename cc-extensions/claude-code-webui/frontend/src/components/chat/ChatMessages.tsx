import { useRef, useEffect } from "react";
import type { AllMessage } from "../../types";
import {
  isChatMessage, isSystemMessage, isToolMessage, isToolResultMessage,
  isPlanMessage, isThinkingMessage, isTodoMessage,
} from "../../types";
import {
  ChatMessageComponent, SystemMessageComponent, ToolMessageComponent,
  ToolResultMessageComponent, PlanMessageComponent, ThinkingMessageComponent,
  TodoMessageComponent, LoadingComponent,
} from "../MessageComponents";

interface ChatMessagesProps { messages: AllMessage[]; isLoading: boolean }

export function ChatMessages({ messages, isLoading }: ChatMessagesProps) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const renderMessage = (msg: AllMessage, i: number) => {
    const key = `${msg.timestamp}-${i}`;
    if (isSystemMessage(msg)) return <SystemMessageComponent key={key} message={msg} />;
    if (isToolMessage(msg)) return <ToolMessageComponent key={key} message={msg} />;
    if (isToolResultMessage(msg)) return <ToolResultMessageComponent key={key} message={msg} />;
    if (isPlanMessage(msg)) return <PlanMessageComponent key={key} message={msg} />;
    if (isThinkingMessage(msg)) return <ThinkingMessageComponent key={key} message={msg} />;
    if (isTodoMessage(msg)) return <TodoMessageComponent key={key} message={msg} />;
    if (isChatMessage(msg)) return <ChatMessageComponent key={key} message={msg} />;
    return null;
  };

  return (
    <div className="flex-1 overflow-y-auto">
      {messages.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-center p-8">
          <div>
            <svg className="w-10 h-10 mx-auto mb-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
            <p className="text-sm text-gray-500">Start a conversation with Claude</p>
            <p className="text-xs text-gray-400 mt-1">Type your message below to begin</p>
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1" />
          {messages.map(renderMessage)}
          {isLoading && <LoadingComponent />}
          <div ref={endRef} />
        </>
      )}
    </div>
  );
}
