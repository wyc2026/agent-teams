import { Cog8ToothIcon } from "@heroicons/react/24/outline";

interface SettingsButtonProps { onClick: () => void; }

export function SettingsButton({ onClick }: SettingsButtonProps) {
  return (
    <button
      onClick={onClick}
      className="p-1.5 rounded hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors"
      aria-label="Settings"
    >
      <Cog8ToothIcon className="w-4 h-4" />
    </button>
  );
}
