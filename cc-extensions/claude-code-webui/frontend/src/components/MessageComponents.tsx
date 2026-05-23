import type {
  ChatMessage,
  SystemMessage,
  ToolMessage,
  ToolResultMessage,
  PlanMessage,
  ThinkingMessage,
  TodoMessage,
  TodoItem,
  HooksMessage,
} from "../types";
import { TimestampComponent } from "./TimestampComponent";
import { MessageContainer } from "./messages/MessageContainer";
import { CollapsibleDetails } from "./messages/CollapsibleDetails";
import { MESSAGE_CONSTANTS } from "../utils/constants";
import {
  createEditResult,
  createBashPreview,
  createContentPreview,
  isEditToolUseResult,
  isBashToolUseResult,
} from "../utils/contentUtils";

const ANSI_REGEX = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

function isHooksMessage(msg: SystemMessage): msg is HooksMessage & { timestamp: number } {
  return msg.type === "system" && "content" in msg && typeof msg.content === "string" && !("subtype" in msg);
}

interface ChatMessageComponentProps { message: ChatMessage }

export function ChatMessageComponent({ message }: ChatMessageComponentProps) {
  const isUser = message.role === "user";
  return (
    <MessageContainer alignment={isUser ? "right" : "left"}>
      <div className={`px-4 py-3 border-b border-gray-100 dark:border-gray-800 ${isUser ? "bg-gray-50/60 dark:bg-gray-900/40" : ""}`}>
        <div className="flex items-center gap-2 mb-0.5">
          <span className={`text-xs font-medium ${isUser ? "text-blue-600 dark:text-blue-400" : "text-gray-700 dark:text-gray-300"}`}>
            {isUser ? "You" : "Claude"}
          </span>
          <TimestampComponent timestamp={message.timestamp} className="text-[10px] text-gray-400 dark:text-gray-500" />
        </div>
        <pre className="whitespace-pre-wrap text-sm leading-relaxed text-gray-800 dark:text-gray-200 font-sans">
          {message.content}
        </pre>
      </div>
    </MessageContainer>
  );
}

interface SystemMessageComponentProps { message: SystemMessage }

export function SystemMessageComponent({ message }: SystemMessageComponentProps) {
  const getDetails = () => {
    if (message.type === "system" && "subtype" in message && message.subtype === "init") {
      return [
        `Model: ${message.model}`,
        `Session: ${message.session_id.substring(0, MESSAGE_CONSTANTS.SESSION_ID_DISPLAY_LENGTH)}`,
        `Tools: ${message.tools.length} available`,
        `CWD: ${message.cwd}`,
        `Permission Mode: ${message.permissionMode}`,
        `API Key Source: ${message.apiKeySource}`,
      ].join("\n");
    } else if (message.type === "result") {
      return [
        `Duration: ${message.duration_ms}ms`,
        `Cost: $${message.total_cost_usd.toFixed(4)}`,
        `Tokens: ${message.usage.input_tokens} in, ${message.usage.output_tokens} out`,
      ].join("\n");
    } else if (message.type === "error") {
      return message.message;
    } else if (isHooksMessage(message)) {
      return message.content.replace(ANSI_REGEX, "");
    }
    return JSON.stringify(message, null, 2);
  };

  const getLabel = () => {
    if (message.type === "system" && "subtype" in message && message.subtype === "init") return "System Init";
    if (message.type === "system") return "System";
    if (message.type === "result") return "Result";
    if (message.type === "error") return "Error";
    return "Message";
  };

  return (
    <CollapsibleDetails
      label={getLabel()}
      details={getDetails()}
      badge={"subtype" in message ? message.subtype : undefined}
      colorScheme={{
        header: "text-blue-600 dark:text-blue-400",
        content: "text-blue-700 dark:text-blue-300",
        border: "border-blue-200 dark:border-blue-800",
        bg: "bg-blue-50/60 dark:bg-blue-950/20 border-t border-b border-l-0 border-r-0 border-blue-100 dark:border-blue-900",
      }}
    />
  );
}

interface ToolMessageComponentProps { message: ToolMessage }

export function ToolMessageComponent({ message }: ToolMessageComponentProps) {
  return (
    <MessageContainer alignment="left">
      <div className="px-4 py-2 border-b border-gray-100 dark:border-gray-800 bg-gray-50/30 dark:bg-gray-900/20">
        <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
          <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor">
            <path d="M14.5 2H13V.5a.5.5 0 0 0-.5-.5h-9a.5.5 0 0 0-.5.5V2H1.5a.5.5 0 0 0-.5.5v3a2.5 2.5 0 0 0 2.5 2.5h.5v5.5a.5.5 0 0 0 .5.5h8a.5.5 0 0 0 .5-.5V8h.5a2.5 2.5 0 0 0 2.5-2.5v-3a.5.5 0 0 0-.5-.5zM4 1h8v1H4V1zm8 12H4V8h8v5zm2.5-6.5A1.5 1.5 0 0 1 13 8h-.5V5H14v1.5z"/>
          </svg>
          {message.content}
        </div>
      </div>
    </MessageContainer>
  );
}

interface ToolResultMessageComponentProps { message: ToolResultMessage }

export function ToolResultMessageComponent({ message }: ToolResultMessageComponentProps) {
  const toolUseResult = message.toolUseResult;
  let previewContent: string | undefined;
  let previewSummary: string | undefined;
  let maxPreviewLines = 5;
  let displayContent = message.content;
  let defaultExpanded = false;

  if (message.toolName === "Edit" && isEditToolUseResult(toolUseResult)) {
    const editResult = createEditResult(toolUseResult.structuredPatch, message.content, 20);
    displayContent = editResult.details;
    previewSummary = editResult.summary;
    previewContent = editResult.previewContent;
    defaultExpanded = editResult.defaultExpanded;
    maxPreviewLines = 20;
  } else if (message.toolName === "Bash" && isBashToolUseResult(toolUseResult)) {
    const isError = Boolean(toolUseResult.stderr?.trim());
    const bashPreview = createBashPreview(toolUseResult.stdout || "", toolUseResult.stderr || "", isError, 5);
    if (bashPreview.hasMore) previewContent = bashPreview.preview;
  } else if (message.toolName === "Grep" && message.content.trim().length > 0) {
    const cp = createContentPreview(message.content, 5);
    if (cp.hasMore) previewContent = cp.preview;
  }

  const shouldShowPreview = message.toolName === "Bash" || message.toolName === "Edit" || message.toolName === "Grep";

  return (
    <CollapsibleDetails
      label={message.toolName}
      details={displayContent}
      badge={message.toolName === "Edit" ? undefined : message.summary}
      colorScheme={{
        header: "text-emerald-600 dark:text-emerald-400",
        content: "text-emerald-700 dark:text-emerald-300",
        border: "border-emerald-200 dark:border-emerald-800",
        bg: "bg-emerald-50/50 dark:bg-emerald-950/15 border-t border-b border-l-0 border-r-0 border-emerald-100 dark:border-emerald-900",
      }}
      previewContent={previewContent}
      previewSummary={previewSummary}
      maxPreviewLines={maxPreviewLines}
      showPreview={shouldShowPreview}
      defaultExpanded={defaultExpanded}
    />
  );
}

interface PlanMessageComponentProps { message: PlanMessage }

export function PlanMessageComponent({ message }: PlanMessageComponentProps) {
  return (
    <MessageContainer alignment="left">
      <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-xs font-medium text-blue-600 dark:text-blue-400">Plan</span>
          <TimestampComponent timestamp={message.timestamp} className="text-[10px] text-gray-400 dark:text-gray-500" />
        </div>
        <div className="text-xs text-gray-500 dark:text-gray-400 mb-2">Here is Claude's plan:</div>
        <pre className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap font-mono leading-relaxed bg-gray-100 dark:bg-gray-800 p-3 rounded">{message.plan}</pre>
      </div>
    </MessageContainer>
  );
}

interface ThinkingMessageComponentProps { message: ThinkingMessage }

export function ThinkingMessageComponent({ message }: ThinkingMessageComponentProps) {
  return (
    <CollapsibleDetails
      label="Reasoning"
      details={message.content}
      badge="thinking"
      colorScheme={{
        header: "text-purple-600 dark:text-purple-400",
        content: "text-purple-700 dark:text-purple-300 italic",
        border: "border-purple-200 dark:border-purple-800",
        bg: "bg-purple-50/50 dark:bg-purple-950/15 border-t border-b border-l-0 border-r-0 border-purple-100 dark:border-purple-900",
      }}
      defaultExpanded={true}
    />
  );
}

interface TodoMessageComponentProps { message: TodoMessage }

export function TodoMessageComponent({ message }: TodoMessageComponentProps) {
  const getStatusIcon = (s: TodoItem["status"]) => s === "completed" ? "✓" : s === "in_progress" ? "●" : "○";
  const getStatusColor = (s: TodoItem["status"]) =>
    s === "completed" ? "text-green-600 dark:text-green-400" :
    s === "in_progress" ? "text-blue-600 dark:text-blue-400" :
    "text-gray-500 dark:text-gray-400";

  return (
    <MessageContainer alignment="left">
      <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
        <div className="text-xs font-medium text-amber-600 dark:text-amber-400 mb-2">Todo List Updated</div>
        <div className="space-y-1">
          {message.todos.map((todo, i) => (
            <div key={i} className="flex items-start gap-2 text-sm">
              <span className={`flex-shrink-0 ${getStatusColor(todo.status)}`}>{getStatusIcon(todo.status)}</span>
              <span className={getStatusColor(todo.status)}>{todo.content}</span>
              {todo.status === "in_progress" && <span className="text-xs text-gray-400 dark:text-gray-500 italic">({todo.activeForm})</span>}
            </div>
          ))}
        </div>
        <div className="mt-2 text-xs text-gray-400 dark:text-gray-500">
          {message.todos.filter((t) => t.status === "completed").length} of {message.todos.length} completed
        </div>
      </div>
    </MessageContainer>
  );
}

export function LoadingComponent() {
  return (
    <MessageContainer alignment="left">
      <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
        <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
          <div className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin" />
          <span>Thinking...</span>
        </div>
      </div>
    </MessageContainer>
  );
}
