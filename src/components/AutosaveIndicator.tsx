import React, { useEffect, useState } from "react";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { useProject } from "../lib/project-context";

const formatClock = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/**
 * Header status for the IndexedDB autosave.
 * Silent until there is a project, so the setup screen stays uncluttered.
 */
export const AutosaveIndicator: React.FC = () => {
  const { project, autosave } = useProject();
  // Re-render every so often so "saved 10:32" doesn't look frozen mid-session
  const [, setTick] = useState(0);

  useEffect(() => {
    const interval = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => window.clearInterval(interval);
  }, []);

  if (!project || autosave.status === "idle") return null;

  if (autosave.status === "error") {
    return (
      <span
        className="flex items-center gap-1.5 text-xs text-destructive"
        title={autosave.error}
      >
        <AlertTriangle className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Not saved</span>
      </span>
    );
  }

  if (autosave.status === "saving" || autosave.status === "pending") {
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span className="hidden sm:inline">Saving…</span>
      </span>
    );
  }

  return (
    <span
      className="flex items-center gap-1.5 text-xs text-muted-foreground"
      title="Autosaved to this browser - your work survives a refresh"
    >
      <Check className="w-3.5 h-3.5 text-green-600" />
      <span className="hidden sm:inline">
        Saved{autosave.savedAt ? ` ${formatClock(autosave.savedAt)}` : ""}
      </span>
    </span>
  );
};
