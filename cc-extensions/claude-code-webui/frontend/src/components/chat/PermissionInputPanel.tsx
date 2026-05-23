import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import type { JSX } from "react";
import { useState, useEffect, useCallback } from "react";

function extractCommandName(pattern: string): string {
  if (!pattern) return "Unknown";
  const match = pattern.match(/Bash\(([^:]+):/);
  return match ? match[1] : pattern;
}

function renderPermissionContent(patterns: string[]): JSX.Element {
  if (patterns.length === 0) {
    return <p className="text-gray-600 dark:text-gray-300 mb-3">Claude wants to use bash commands, but the specific commands could not be determined.</p>;
  }
  const isMultipleCommands = patterns.length > 1;
  if (isMultipleCommands) {
    const commandNames = patterns.map(extractCommandName);
    return (
      <>
        <p className="text-gray-600 dark:text-gray-300 mb-2">Claude wants to use the following commands:</p>
        <div className="flex flex-wrap gap-2 mb-3">
          {commandNames.map((cmd, i) => (
            <span key={i} className="font-mono bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded text-sm text-gray-700 dark:text-gray-300">{cmd}</span>
          ))}
        </div>
      </>
    );
  } else {
    const commandName = extractCommandName(patterns[0]);
    return (
      <p className="text-gray-600 dark:text-gray-300 mb-3">
        Claude wants to use the{" "}
        <span className="font-mono bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded text-sm">{commandName}</span> command.
      </p>
    );
  }
}

function renderPermanentButtonText(patterns: string[]): string {
  if (patterns.length === 0) return "Yes, and don't ask again for bash commands";
  const commandNames = patterns.map(extractCommandName);
  return patterns.length > 1
    ? `Yes, and don't ask again for ${commandNames.join(" and ")} commands`
    : `Yes, and don't ask again for ${commandNames[0]} command`;
}

interface PermissionInputPanelProps {
  patterns: string[]; onAllow: () => void; onAllowPermanent: () => void; onDeny: () => void;
  getButtonClassName?: (t: "allow" | "allowPermanent" | "deny", d: string) => string;
  onSelectionChange?: (s: "allow" | "allowPermanent" | "deny") => void;
  externalSelectedOption?: "allow" | "allowPermanent" | "deny" | null;
}

export function PermissionInputPanel({
  patterns, onAllow, onAllowPermanent, onDeny,
  getButtonClassName = (_, d) => d,
  onSelectionChange, externalSelectedOption,
}: PermissionInputPanelProps) {
  const [selectedOption, setSelectedOption] = useState<"allow" | "allowPermanent" | "deny" | null>("allow");
  const isExternallyControlled = externalSelectedOption !== undefined;
  const effectiveSelectedOption = externalSelectedOption ?? selectedOption;

  const updateSelectedOption = useCallback((option: "allow" | "allowPermanent" | "deny") => {
    if (externalSelectedOption === undefined) setSelectedOption(option);
    onSelectionChange?.(option);
  }, [onSelectionChange, externalSelectedOption]);

  useEffect(() => {
    if (externalSelectedOption !== undefined) return;
    const options = ["allow", "allowPermanent", "deny"] as const;
    const h = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") { e.preventDefault(); updateSelectedOption(options[(options.indexOf(effectiveSelectedOption!) + 1) % 3]); }
      else if (e.key === "ArrowUp") { e.preventDefault(); updateSelectedOption(options[(options.indexOf(effectiveSelectedOption!) - 1 + 3) % 3]); }
      else if (e.key === "Enter" && effectiveSelectedOption) {
        e.preventDefault();
        if (effectiveSelectedOption === "allow") onAllow();
        else if (effectiveSelectedOption === "allowPermanent") onAllowPermanent();
        else onDeny();
      } else if (e.key === "Escape") { e.preventDefault(); onDeny(); }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [effectiveSelectedOption, onAllow, onAllowPermanent, onDeny, updateSelectedOption, externalSelectedOption]);

  return (
    <div className="flex-shrink-0 border-t border-gray-200 dark:border-gray-700 px-4 py-4 bg-gray-50 dark:bg-gray-900">
      <div className="flex items-center gap-3 mb-4">
        <div className="p-1.5 bg-amber-100 dark:bg-amber-900/30 rounded">
          <ExclamationTriangleIcon className="w-5 h-5 text-amber-600 dark:text-amber-400" />
        </div>
        <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-200">Permission Required</h3>
      </div>
      <div className="mb-4">
        {renderPermissionContent(patterns)}
        <p className="text-xs text-gray-500 dark:text-gray-400">Do you want to proceed?</p>
      </div>
      <div className="space-y-2">
        <button
          onClick={() => { updateSelectedOption("allow"); onAllow(); }}
          onFocus={() => updateSelectedOption("allow")}
          onMouseEnter={() => updateSelectedOption("allow")}
          className={getButtonClassName("allow",
            `w-full p-2.5 rounded cursor-pointer text-left transition-all duration-200 ${
              effectiveSelectedOption === "allow"
                ? "bg-blue-50 dark:bg-blue-900/20 border border-blue-500 dark:border-blue-400"
                : "border border-transparent"
            }`)}
        >
          <span className={`text-sm font-medium ${effectiveSelectedOption === "allow" ? "text-blue-700 dark:text-blue-300" : "text-gray-700 dark:text-gray-300"}`}>Yes</span>
        </button>
        <button
          onClick={() => { updateSelectedOption("allowPermanent"); onAllowPermanent(); }}
          onFocus={() => updateSelectedOption("allowPermanent")}
          onMouseEnter={() => updateSelectedOption("allowPermanent")}
          className={getButtonClassName("allowPermanent",
            `w-full p-2.5 rounded cursor-pointer text-left transition-all duration-200 ${
              effectiveSelectedOption === "allowPermanent"
                ? "bg-green-50 dark:bg-green-900/20 border border-green-500 dark:border-green-400"
                : "border border-transparent"
            }`)}
        >
          <span className={`text-sm font-medium ${effectiveSelectedOption === "allowPermanent" ? "text-green-700 dark:text-green-300" : "text-gray-700 dark:text-gray-300"}`}>{renderPermanentButtonText(patterns)}</span>
        </button>
        <button
          onClick={() => { updateSelectedOption("deny"); onDeny(); }}
          onFocus={() => updateSelectedOption("deny")}
          onMouseEnter={() => updateSelectedOption("deny")}
          className={getButtonClassName("deny",
            `w-full p-2.5 rounded cursor-pointer text-left transition-all duration-200 ${
              effectiveSelectedOption === "deny"
                ? "bg-gray-100 dark:bg-gray-800 border border-gray-400 dark:border-gray-500"
                : "border border-transparent"
            }`)}
        >
          <span className={`text-sm font-medium ${effectiveSelectedOption === "deny" ? "text-gray-800 dark:text-gray-200" : "text-gray-700 dark:text-gray-300"}`}>No</span>
        </button>
      </div>
    </div>
  );
}
