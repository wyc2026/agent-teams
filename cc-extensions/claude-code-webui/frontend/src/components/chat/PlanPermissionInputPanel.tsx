import { useState, useEffect, useCallback } from "react";

interface PlanPermissionInputPanelProps {
  onAcceptWithEdits: () => void; onAcceptDefault: () => void; onKeepPlanning: () => void;
  getButtonClassName?: (t: "acceptWithEdits" | "acceptDefault" | "keepPlanning", d: string) => string;
  onSelectionChange?: (s: "acceptWithEdits" | "acceptDefault" | "keepPlanning") => void;
  externalSelectedOption?: "acceptWithEdits" | "acceptDefault" | "keepPlanning" | null;
}

export function PlanPermissionInputPanel({
  onAcceptWithEdits, onAcceptDefault, onKeepPlanning,
  getButtonClassName = (_, d) => d, onSelectionChange, externalSelectedOption,
}: PlanPermissionInputPanelProps) {
  const [selectedOption, setSelectedOption] = useState<"acceptWithEdits" | "acceptDefault" | "keepPlanning" | null>("acceptWithEdits");
  const isExternallyControlled = externalSelectedOption !== undefined;
  const effective = externalSelectedOption ?? selectedOption;

  const update = useCallback((o: "acceptWithEdits" | "acceptDefault" | "keepPlanning") => {
    if (externalSelectedOption === undefined) setSelectedOption(o);
    onSelectionChange?.(o);
  }, [onSelectionChange, externalSelectedOption]);

  useEffect(() => {
    if (externalSelectedOption !== undefined) return;
    const opts = ["acceptWithEdits", "acceptDefault", "keepPlanning"] as const;
    const h = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") { e.preventDefault(); update(opts[(opts.indexOf(effective!) + 1) % 3]); }
      else if (e.key === "ArrowUp") { e.preventDefault(); update(opts[(opts.indexOf(effective!) - 1 + 3) % 3]); }
      else if (e.key === "Enter" && effective) {
        e.preventDefault();
        if (effective === "acceptWithEdits") onAcceptWithEdits();
        else if (effective === "acceptDefault") onAcceptDefault();
        else onKeepPlanning();
      } else if (e.key === "Escape") { e.preventDefault(); onKeepPlanning(); }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [effective, onAcceptDefault, onAcceptWithEdits, onKeepPlanning, update, externalSelectedOption]);

  return (
    <div className="flex-shrink-0 border-t border-gray-200 dark:border-gray-700 px-4 py-4 bg-gray-50 dark:bg-gray-900">
      <div className="mb-4">
        <p className="text-xs text-gray-500 dark:text-gray-400">Choose how to proceed</p>
      </div>
      <div className="space-y-2">
        <button onClick={() => { update("acceptWithEdits"); onAcceptWithEdits(); }}
          onFocus={() => update("acceptWithEdits")} onMouseEnter={() => update("acceptWithEdits")}
          className={getButtonClassName("acceptWithEdits",
            `w-full p-2.5 rounded cursor-pointer text-left transition-all duration-200 ${
              effective === "acceptWithEdits"
                ? "bg-green-50 dark:bg-green-900/20 border border-green-500 dark:border-green-400"
                : "border border-transparent"
            }`)}>
          <span className={`text-sm font-medium ${effective === "acceptWithEdits" ? "text-green-700 dark:text-green-300" : "text-gray-700 dark:text-gray-300"}`}>Yes, and auto-accept edits</span>
        </button>
        <button onClick={() => { update("acceptDefault"); onAcceptDefault(); }}
          onFocus={() => update("acceptDefault")} onMouseEnter={() => update("acceptDefault")}
          className={getButtonClassName("acceptDefault",
            `w-full p-2.5 rounded cursor-pointer text-left transition-all duration-200 ${
              effective === "acceptDefault"
                ? "bg-blue-50 dark:bg-blue-900/20 border border-blue-500 dark:border-blue-400"
                : "border border-transparent"
            }`)}>
          <span className={`text-sm font-medium ${effective === "acceptDefault" ? "text-blue-700 dark:text-blue-300" : "text-gray-700 dark:text-gray-300"}`}>Yes, and manually approve edits</span>
        </button>
        <button onClick={() => { update("keepPlanning"); onKeepPlanning(); }}
          onFocus={() => update("keepPlanning")} onMouseEnter={() => update("keepPlanning")}
          className={getButtonClassName("keepPlanning",
            `w-full p-2.5 rounded cursor-pointer text-left transition-all duration-200 ${
              effective === "keepPlanning"
                ? "bg-gray-100 dark:bg-gray-800 border border-gray-400 dark:border-gray-500"
                : "border border-transparent"
            }`)}>
          <span className={`text-sm font-medium ${effective === "keepPlanning" ? "text-gray-800 dark:text-gray-200" : "text-gray-700 dark:text-gray-300"}`}>No, keep planning</span>
        </button>
      </div>
    </div>
  );
}
