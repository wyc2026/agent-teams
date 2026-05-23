import React, { useRef, useEffect, useState } from "react";
import { StopIcon } from "@heroicons/react/24/solid";
import { ArrowUpIcon } from "@heroicons/react/24/outline";
import { UI_CONSTANTS, KEYBOARD_SHORTCUTS } from "../../utils/constants";
import { useEnterBehavior } from "../../hooks/useSettings";
import { PermissionInputPanel } from "./PermissionInputPanel";
import { PlanPermissionInputPanel } from "./PlanPermissionInputPanel";
import type { PermissionMode } from "../../types";

interface PermissionData {
  patterns: string[]; onAllow: () => void; onAllowPermanent: () => void; onDeny: () => void;
  getButtonClassName?: (t: "allow" | "allowPermanent" | "deny", d: string) => string;
  onSelectionChange?: (s: "allow" | "allowPermanent" | "deny") => void;
  externalSelectedOption?: "allow" | "allowPermanent" | "deny" | null;
}
interface PlanPermissionData {
  onAcceptWithEdits: () => void; onAcceptDefault: () => void; onKeepPlanning: () => void;
  getButtonClassName?: (t: "acceptWithEdits" | "acceptDefault" | "keepPlanning", d: string) => string;
  onSelectionChange?: (s: "acceptWithEdits" | "acceptDefault" | "keepPlanning") => void;
  externalSelectedOption?: "acceptWithEdits" | "acceptDefault" | "keepPlanning" | null;
}
interface ChatInputProps {
  input: string; isLoading: boolean; currentRequestId: string | null;
  onInputChange: (v: string) => void; onSubmit: () => void; onAbort: () => void;
  permissionMode: PermissionMode; onPermissionModeChange: (m: PermissionMode) => void;
  showPermissions?: boolean; permissionData?: PermissionData; planPermissionData?: PlanPermissionData;
}

export function ChatInput({
  input, isLoading, currentRequestId, onInputChange, onSubmit, onAbort,
  permissionMode, onPermissionModeChange, showPermissions, permissionData, planPermissionData,
}: ChatInputProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [isComposing, setIsComposing] = useState(false);
  const { enterBehavior } = useEnterBehavior();

  useEffect(() => { if (!isLoading && !showPermissions) inputRef.current?.focus(); }, [isLoading, showPermissions]);
  useEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
  }, [input]);

  const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); onSubmit(); };
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === KEYBOARD_SHORTCUTS.PERMISSION_MODE_TOGGLE && e.shiftKey && e.ctrlKey && !e.metaKey && !isComposing) {
      e.preventDefault(); onPermissionModeChange(getNext(permissionMode)); return;
    }
    if (e.key === KEYBOARD_SHORTCUTS.SUBMIT && !isComposing) {
      if (enterBehavior === "newline" ? e.shiftKey : !e.shiftKey) { e.preventDefault(); onSubmit(); }
    }
  };

  const getNext = (c: PermissionMode): PermissionMode => (["default", "plan", "acceptEdits"][(["default", "plan", "acceptEdits"].indexOf(c) + 1) % 3] as PermissionMode);
  const getLabel = (m: PermissionMode) => m === "default" ? "normal" : m === "plan" ? "plan" : "accept edits";

  if (showPermissions && planPermissionData) return <PlanPermissionInputPanel {...planPermissionData} />;
  if (showPermissions && permissionData) return <PermissionInputPanel {...permissionData} />;

  const canSubmit = input.trim().length > 0;

  return (
    <div className="flex-shrink-0 border-t border-gray-200 dark:border-gray-700">
      <form onSubmit={handleSubmit}>
        <div className="flex items-end px-4 py-3 gap-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onCompositionStart={() => setIsComposing(true)}
            onCompositionEnd={() => setTimeout(() => setIsComposing(false), 0)}
            placeholder="Type a message..."
            rows={1}
            className="flex-1 px-3 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-200 placeholder-gray-400 dark:placeholder-gray-500 rounded-lg focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 resize-none overflow-hidden min-h-[36px] max-h-[200px] transition-colors"
            disabled={isLoading}
          />
          {isLoading && currentRequestId ? (
            <button type="button" onClick={onAbort} className="flex-shrink-0 p-2 rounded-lg bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/30 text-red-600 dark:text-red-400 transition-colors" title="Stop (ESC)">
              <StopIcon className="w-4 h-4" />
            </button>
          ) : (
            <button type="submit" disabled={!canSubmit} className={`flex-shrink-0 p-2 rounded-lg transition-colors ${canSubmit ? "bg-blue-600 hover:bg-blue-700 text-white" : "bg-gray-200 dark:bg-gray-700 text-gray-400 dark:text-gray-500 cursor-not-allowed"}`}>
              <ArrowUpIcon className="w-4 h-4" />
            </button>
          )}
        </div>
      </form>
      <div className="px-4 pb-2">
        <button type="button" onClick={() => onPermissionModeChange(getNext(permissionMode))} className="text-xs text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors cursor-pointer">
          {getLabel(permissionMode)} mode
        </button>
      </div>
    </div>
  );
}
