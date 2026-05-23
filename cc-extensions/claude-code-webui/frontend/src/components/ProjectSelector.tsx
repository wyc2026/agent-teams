import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { FolderIcon } from "@heroicons/react/24/outline";
import type { ProjectsResponse, ProjectInfo } from "../types";
import { getProjectsUrl } from "../config/api";
import { SettingsButton } from "./SettingsButton";
import { SettingsModal } from "./SettingsModal";

export function ProjectSelector() {
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [quickPath, setQuickPath] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch(getProjectsUrl());
        if (!res.ok) throw new Error(res.statusText);
        setProjects((await res.json()).projects);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load");
      } finally { setLoading(false); }
    };
    load();
  }, []);

  const handleProjectSelect = (path: string) => {
    navigate(`/projects${path.startsWith("/") ? path : `/${path}`}`);
  };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (quickPath.trim()) {
      navigate(`/projects${quickPath.startsWith("/") ? quickPath : `/${quickPath}`}`);
    } else {
      navigate("/projects/.");
    }
  };

  if (loading) return (
    <div className="h-full flex items-center justify-center bg-white dark:bg-gray-900">
      <div className="w-5 h-5 border border-gray-400 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (error) return (
    <div className="h-full flex items-center justify-center bg-white dark:bg-gray-900">
      <p className="text-sm text-red-600">Error: {error}</p>
    </div>
  );

  return (
    <div className="h-full flex flex-col bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200">
      {/* Header */}
      <div className="flex items-center justify-between px-6 h-12 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800">
        <h1 className="text-base font-medium">Select a Project</h1>
        <SettingsButton onClick={() => setIsSettingsOpen(true)} />
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {/* Quick input */}
        <form onSubmit={handleQuickSubmit} className="mb-6">
          <label className="text-xs text-gray-500 dark:text-gray-400 mb-1.5 block">Or enter a path:</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={quickPath}
              onChange={(e) => setQuickPath(e.target.value)}
              placeholder="e.g. /Users/name/my-project or . for current dir"
              className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 rounded text-sm text-gray-800 dark:text-gray-200 placeholder-gray-400 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm rounded transition-colors"
            >
              Open
            </button>
          </div>
        </form>

        {projects.length > 0 && (
          <>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">Recent Projects</p>
            <div className="space-y-1">
              {projects.map((project) => (
                <button
                  key={project.path}
                  onClick={() => handleProjectSelect(project.path)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors text-left"
                >
                  <FolderIcon className="h-4 w-4 text-gray-400 flex-shrink-0" />
                  <span className="text-sm font-mono text-gray-700 dark:text-gray-300 truncate">{project.path}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
    </div>
  );
}
