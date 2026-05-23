import React, { useState } from "react";
import { createContentPreview, createMoreLinesIndicator } from "../../utils/contentUtils";

interface CollapsibleDetailsProps {
  label: string; details: string;
  colorScheme: { header: string; content: string; border: string; bg: string; };
  icon?: React.ReactNode; badge?: string; defaultExpanded?: boolean;
  maxPreviewLines?: number; showPreview?: boolean; previewContent?: string; previewSummary?: string;
}

export function CollapsibleDetails({
  label, details, colorScheme, icon, badge, defaultExpanded = false,
  maxPreviewLines = 5, showPreview = true, previewContent, previewSummary,
}: CollapsibleDetailsProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const hasDetails = details.trim().length > 0;
  const isCollapsible = hasDetails && !defaultExpanded;

  const cp = React.useMemo(() => {
    const total = details.split("\n").length;
    if (previewContent !== undefined) return { preview: previewContent, hasMore: true, totalLines: total, previewLines: previewContent.split("\n").length };
    if (showPreview) return createContentPreview(details, maxPreviewLines);
    return { preview: "", hasMore: false, totalLines: total, previewLines: 0 };
  }, [details, maxPreviewLines, previewContent, showPreview]);

  const showPreviewBlock = showPreview && !isExpanded && hasDetails && cp.hasMore;

  return (
    <div className={`px-4 py-2 ${colorScheme.bg}`}>
      <div
        className={`${colorScheme.header} text-xs font-medium flex items-center gap-2 ${isCollapsible ? "cursor-pointer hover:opacity-80 select-none" : ""}`}
        role={isCollapsible ? "button" : undefined}
        tabIndex={isCollapsible ? 0 : undefined}
        aria-expanded={isCollapsible ? isExpanded : undefined}
        onClick={isCollapsible ? () => setIsExpanded(!isExpanded) : undefined}
        onKeyDown={isCollapsible ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setIsExpanded(!isExpanded); } } : undefined}
      >
        <span>{label}</span>
        {badge && <span className="opacity-60">({badge})</span>}
        {previewSummary && <span className="opacity-50 text-xs ml-1">{previewSummary}</span>}
        {isCollapsible && <span className="ml-auto opacity-60 text-[10px]">{isExpanded ? "▼" : "▶"}</span>}
      </div>
      {showPreviewBlock && (
        <div className="mt-1">
          <pre className={`whitespace-pre-wrap ${colorScheme.content} text-xs font-mono leading-relaxed`}>{cp.preview}</pre>
          <div className={`${colorScheme.content} text-xs opacity-60 mt-0.5 italic`}>{createMoreLinesIndicator(cp.totalLines, cp.previewLines)}</div>
        </div>
      )}
      {hasDetails && isExpanded && (
        <pre className={`whitespace-pre-wrap ${colorScheme.content} text-xs font-mono leading-relaxed mt-1`}>{details}</pre>
      )}
    </div>
  );
}
