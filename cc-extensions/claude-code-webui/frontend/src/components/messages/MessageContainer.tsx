import React from "react";

interface MessageContainerProps {
  alignment: "left" | "right" | "center";
  colorScheme?: string;
  children: React.ReactNode;
}

export function MessageContainer({
  alignment,
  children,
}: MessageContainerProps) {
  const justifyClass =
    alignment === "right"
      ? "justify-end"
      : alignment === "center"
        ? "justify-center"
        : "justify-start";

  return (
    <div className={`flex ${justifyClass}`}>
      <div className="w-full">
        {children}
      </div>
    </div>
  );
}
