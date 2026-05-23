import { useEffect, useCallback, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeftIcon } from "@heroicons/react/24/outline";
import type {
  ChatRequest,
  ChatMessage,
  ProjectInfo,
  PermissionMode,
} from "../types";
import { useClaudeStreaming } from "../hooks/useClaudeStreaming";
import { useChatState } from "../hooks/chat/useChatState";
import { usePermissions } from "../hooks/chat/usePermissions";
import { usePermissionMode } from "../hooks/chat/usePermissionMode";
import { useAbortController } from "../hooks/chat/useAbortController";
import { useAutoHistoryLoader } from "../hooks/useHistoryLoader";
import { SettingsButton } from "./SettingsButton";
import { SettingsModal } from "./SettingsModal";
import { HistoryButton } from "./chat/HistoryButton";
import { ChatInput } from "./chat/ChatInput";
import { ChatMessages } from "./chat/ChatMessages";
import { HistoryView } from "./HistoryView";
import { getChatUrl, getProjectsUrl } from "../config/api";
import { KEYBOARD_SHORTCUTS } from "../utils/constants";
import { normalizeWindowsPath } from "../utils/pathUtils";
import type { StreamingContext } from "../hooks/streaming/useMessageProcessor";

export function ChatPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [projectInput, setProjectInput] = useState("");
  const [showProjectInput, setShowProjectInput] = useState(false);

  const workingDirectory = (() => {
    const rawPath = location.pathname.replace("/projects", "");
    if (!rawPath) return "";
    const decodedPath = decodeURIComponent(rawPath);
    return normalizeWindowsPath(decodedPath);
  })();

  const currentView = searchParams.get("view");
  const sessionId = searchParams.get("sessionId");
  const isHistoryView = currentView === "history";
  const isLoadedConversation = !!sessionId && !isHistoryView;

  const { processStreamLine } = useClaudeStreaming();
  const { abortRequest, createAbortHandler } = useAbortController();
  const { permissionMode, setPermissionMode } = usePermissionMode();

  const getEncodedName = useCallback(() => {
    if (!workingDirectory || !projects.length) return null;
    const project = projects.find((p) => p.path === workingDirectory);
    const normalizedWorking = normalizeWindowsPath(workingDirectory);
    const normalizedProject = projects.find(
      (p) => normalizeWindowsPath(p.path) === normalizedWorking,
    );
    return (project || normalizedProject)?.encodedName || null;
  }, [workingDirectory, projects]);

  const {
    messages: historyMessages,
    loading: historyLoading,
    error: historyError,
    sessionId: loadedSessionId,
  } = useAutoHistoryLoader(
    getEncodedName() || undefined,
    sessionId || undefined,
  );

  const {
    messages,
    input,
    isLoading,
    currentSessionId,
    currentRequestId,
    hasShownInitMessage,
    currentAssistantMessage,
    setInput,
    setCurrentSessionId,
    setHasShownInitMessage,
    setHasReceivedInit,
    setCurrentAssistantMessage,
    addMessage,
    updateLastMessage,
    clearInput,
    generateRequestId,
    resetRequestState,
    startRequest,
  } = useChatState({
    initialMessages: historyMessages,
    initialSessionId: loadedSessionId || undefined,
  });

  const {
    allowedTools,
    permissionRequest,
    showPermissionRequest,
    closePermissionRequest,
    allowToolTemporary,
    allowToolPermanent,
    isPermissionMode,
    planModeRequest,
    showPlanModeRequest,
    closePlanModeRequest,
    updatePermissionMode,
  } = usePermissions({
    onPermissionModeChange: setPermissionMode,
  });

  const handlePermissionError = useCallback(
    (toolName: string, patterns: string[], toolUseId: string) => {
      if (patterns.includes("ExitPlanMode")) {
        showPlanModeRequest("");
      } else {
        showPermissionRequest(toolName, patterns, toolUseId);
      }
    },
    [showPermissionRequest, showPlanModeRequest],
  );

  const sendMessage = useCallback(
    async (
      messageContent?: string,
      tools?: string[],
      hideUserMessage = false,
      overridePermissionMode?: PermissionMode,
    ) => {
      const content = messageContent || input.trim();
      if (!content || isLoading) return;

      const requestId = generateRequestId();

      if (!hideUserMessage) {
        addMessage({
          type: "chat",
          role: "user",
          content,
          timestamp: Date.now(),
        });
      }

      if (!messageContent) clearInput();
      startRequest();

      try {
        const response = await fetch(getChatUrl(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: content,
            requestId,
            ...(currentSessionId ? { sessionId: currentSessionId } : {}),
            allowedTools: tools || allowedTools,
            ...(workingDirectory ? { workingDirectory } : {}),
            permissionMode: overridePermissionMode || permissionMode,
          } as ChatRequest),
        });

        if (!response.body) throw new Error("No response body");

        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        let localHasReceivedInit = false;
        let shouldAbort = false;

        const streamingContext: StreamingContext = {
          currentAssistantMessage,
          setCurrentAssistantMessage,
          addMessage, updateLastMessage,
          onSessionId: setCurrentSessionId,
          shouldShowInitMessage: () => !hasShownInitMessage,
          onInitMessageShown: () => setHasShownInitMessage(true),
          get hasReceivedInit() { return localHasReceivedInit; },
          setHasReceivedInit: (received: boolean) => {
            localHasReceivedInit = received;
            setHasReceivedInit(received);
          },
          onPermissionError: handlePermissionError,
          onAbortRequest: async () => {
            shouldAbort = true;
            await createAbortHandler(requestId)();
          },
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done || shouldAbort) break;
          const chunk = decoder.decode(value);
          const lines = chunk.split("\n").filter((l) => l.trim());
          for (const line of lines) {
            if (shouldAbort) break;
            processStreamLine(line, streamingContext);
          }
          if (shouldAbort) break;
        }
      } catch {
        addMessage({
          type: "chat", role: "assistant",
          content: "Error: Failed to get response", timestamp: Date.now(),
        });
      } finally {
        resetRequestState();
      }
    },
    [
      input, isLoading, currentSessionId, allowedTools, hasShownInitMessage,
      currentAssistantMessage, workingDirectory, permissionMode,
      generateRequestId, clearInput, startRequest, addMessage, updateLastMessage,
      setCurrentSessionId, setHasShownInitMessage, setHasReceivedInit,
      setCurrentAssistantMessage, resetRequestState, processStreamLine,
      handlePermissionError, createAbortHandler,
    ],
  );

  const handleAbort = useCallback(() => {
    abortRequest(currentRequestId, isLoading, resetRequestState);
  }, [abortRequest, currentRequestId, isLoading, resetRequestState]);

  const handlePermissionAllow = useCallback(() => {
    if (!permissionRequest) return;
    let updated = allowedTools;
    permissionRequest.patterns.forEach((p) => { updated = allowToolTemporary(p, updated); });
    closePermissionRequest();
    if (currentSessionId) sendMessage("continue", updated, true);
  }, [permissionRequest, currentSessionId, sendMessage, allowedTools, allowToolTemporary, closePermissionRequest]);

  const handlePermissionAllowPermanent = useCallback(() => {
    if (!permissionRequest) return;
    let updated = allowedTools;
    permissionRequest.patterns.forEach((p) => { updated = allowToolPermanent(p, updated); });
    closePermissionRequest();
    if (currentSessionId) sendMessage("continue", updated, true);
  }, [permissionRequest, currentSessionId, sendMessage, allowedTools, allowToolPermanent, closePermissionRequest]);

  const handlePermissionDeny = useCallback(() => closePermissionRequest(), [closePermissionRequest]);
  const handlePlanAcceptWithEdits = useCallback(() => {
    updatePermissionMode("acceptEdits");
    closePlanModeRequest();
    if (currentSessionId) sendMessage("accept", allowedTools, true, "acceptEdits");
  }, [updatePermissionMode, closePlanModeRequest, currentSessionId, sendMessage, allowedTools]);
  const handlePlanAcceptDefault = useCallback(() => {
    updatePermissionMode("default");
    closePlanModeRequest();
    if (currentSessionId) sendMessage("accept", allowedTools, true, "default");
  }, [updatePermissionMode, closePlanModeRequest, currentSessionId, sendMessage, allowedTools]);
  const handlePlanKeepPlanning = useCallback(() => {
    updatePermissionMode("plan");
    closePlanModeRequest();
  }, [updatePermissionMode, closePlanModeRequest]);

  const permissionData = permissionRequest ? {
    patterns: permissionRequest.patterns,
    onAllow: handlePermissionAllow,
    onAllowPermanent: handlePermissionAllowPermanent,
    onDeny: handlePermissionDeny,
  } : undefined;

  const planPermissionData = planModeRequest ? {
    onAcceptWithEdits: handlePlanAcceptWithEdits,
    onAcceptDefault: handlePlanAcceptDefault,
    onKeepPlanning: handlePlanKeepPlanning,
  } : undefined;

  const handleProjectSubmit = useCallback((path: string) => {
    navigate(`/projects${path.startsWith("/") ? path : `/${path}`}`);
    setShowProjectInput(false);
    setProjectInput("");
  }, [navigate]);

  const handleBackToProjects = useCallback(() => navigate("/"), [navigate]);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch(getProjectsUrl());
        if (res.ok) setProjects((await res.json()).projects || []);
      } catch {}
    };
    load();
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === KEYBOARD_SHORTCUTS.ABORT && isLoading && currentRequestId) {
        e.preventDefault();
        handleAbort();
      }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [isLoading, currentRequestId, handleAbort]);

  useEffect(() => {
    if (workingDirectory && !projectInput) setProjectInput(workingDirectory);
  }, [workingDirectory]);

  return (
    <div className="h-full flex flex-col bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200">
      {/* Header */}
      <div className="flex items-center justify-between px-4 h-10 border-b border-gray-200 dark:border-gray-700 flex-shrink-0 bg-gray-50 dark:bg-gray-800">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={handleBackToProjects}
            className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400"
          >
            <ChevronLeftIcon className="w-4 h-4" />
          </button>
          <span className="text-sm font-medium select-none">Claude</span>
          {workingDirectory && (
            <span className="text-xs text-gray-500 dark:text-gray-400 truncate max-w-[200px] sm:max-w-[400px] font-mono">
              {workingDirectory}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {!isHistoryView && <HistoryButton onClick={() => navigate({ search: "view=history" })} />}
          <SettingsButton onClick={() => setIsSettingsOpen(true)} />
        </div>
      </div>

      {/* Quick Project Select */}
      {showProjectInput && (
        <div className="px-4 py-2 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
          <div className="flex gap-2">
            <input
              type="text"
              value={projectInput}
              onChange={(e) => setProjectInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && projectInput.trim()) handleProjectSubmit(projectInput.trim());
                if (e.key === "Escape") { setShowProjectInput(false); setProjectInput(workingDirectory || ""); }
              }}
              placeholder="Enter project path (default: current directory)"
              className="flex-1 px-3 py-1.5 text-sm bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200 placeholder-gray-400 dark:placeholder-gray-500 rounded focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              autoFocus
            />
            <button
              onClick={() => setShowProjectInput(false)}
              className="px-3 py-1.5 text-sm rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {isHistoryView ? (
        <HistoryView
          workingDirectory={workingDirectory || ""}
          encodedName={getEncodedName()}
          onBack={() => navigate({ search: "" })}
        />
      ) : historyLoading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="w-5 h-5 border border-gray-400 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : historyError ? (
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="text-center">
            <p className="text-sm text-red-600 mb-2">{historyError}</p>
            <button onClick={() => navigate({ search: "" })} className="text-xs text-blue-600 hover:underline">
              Start New Conversation
            </button>
          </div>
        </div>
      ) : (
        <>
          <ChatMessages messages={messages} isLoading={isLoading} />
          <ChatInput
            input={input}
            isLoading={isLoading}
            currentRequestId={currentRequestId}
            onInputChange={setInput}
            onSubmit={() => sendMessage()}
            onAbort={handleAbort}
            permissionMode={permissionMode}
            onPermissionModeChange={setPermissionMode}
            showPermissions={isPermissionMode}
            permissionData={permissionData}
            planPermissionData={planPermissionData}
          />
        </>
      )}

      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
    </div>
  );
}
