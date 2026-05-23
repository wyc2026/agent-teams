import { ClockIcon } from "@heroicons/react/24/outline";

interface HistoryButtonProps { onClick: () => void; }

export function HistoryButton({ onClick }: HistoryButtonProps) {
  return (
    <button
      onClick={onClick}
      className="p-1.5 rounded hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors"
      aria-label="History"
    >
      <ClockIcon className="w-4 h-4" />
    </button>
  );
}
