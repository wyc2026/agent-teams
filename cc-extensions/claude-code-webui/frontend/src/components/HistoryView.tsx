import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import type { ConversationSummary } from "../../../shared/types";
import { getHistoriesUrl } from "../config/api";

interface HistoryViewProps {
  workingDirectory: string; encodedName: string | null; onBack: () => void;
}

export function HistoryView({ encodedName }: HistoryViewProps) {
  const navigate = useNavigate();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!encodedName) return;
    const load = async () => {
      try {
        setLoading(true);
        const res = await fetch(getHistoriesUrl(encodedName));
        if (!res.ok) throw new Error(res.statusText);
        setConversations((await res.json()).conversations || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load");
      } finally { setLoading(false); }
    };
    load();
  }, [encodedName]);

  if (loading || !encodedName) return (
    <div className="flex-1 flex items-center justify-center">
      <div className="w-5 h-5 border border-gray-400 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (error) return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="text-center">
        <p className="text-sm text-red-600 mb-2">{error}</p>
      </div>
    </div>
  );

  if (conversations.length === 0) return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-center">
        <p className="text-sm text-gray-500">No conversations yet</p>
        <p className="text-xs text-gray-400 mt-1">Start chatting to see your history here.</p>
      </div>
    </div>
  );

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="space-y-2">
        {conversations.map((c) => (
          <div
            key={c.sessionId}
            onClick={() => navigate({ search: `sessionId=${c.sessionId}` })}
            className="p-3 rounded hover:bg-gray-100 dark:hover:bg-gray-800 border border-gray-200 dark:border-gray-700 cursor-pointer transition-colors"
          >
            <div className="text-xs font-medium text-gray-700 dark:text-gray-300">
              Session: {c.sessionId.substring(0, 8)}...
            </div>
            <div className="text-xs text-gray-400 mt-0.5">
              {new Date(c.startTime).toLocaleString()} &middot; {c.messageCount} messages
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-400 mt-1 line-clamp-2">{c.lastMessagePreview}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
