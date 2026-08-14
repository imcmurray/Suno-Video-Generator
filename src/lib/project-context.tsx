import React, { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { ProjectData, SceneData, SceneGroup, OutroConfig, SongInfoConfig } from "../types";
import { APIProvider, DEFAULT_OPENAI_IMAGE_MODEL, OpenAIImageModel } from "./image-api";
import { revokeAllBlobURLs } from "./blob-manager";
import { clearSavedProject, isStorageAvailable, saveProjectToDB } from "./project-db";

/** How long to wait after the last change before writing to IndexedDB. */
const AUTOSAVE_DEBOUNCE_MS = 1500;

export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

export interface AutosaveState {
  status: AutosaveStatus;
  /** Timestamp of the last successful save */
  savedAt?: number;
  error?: string;
}

// Default outro configuration
export const DEFAULT_OUTRO_CONFIG: OutroConfig = {
  enabled: false,
  duration: 20,
  appName: "Suno Video Generator",
  githubUrl: "github.com/imcmurray/Suno-Video-Generator",
  aiCredits: "Videos by Grok • Music by Suno AI • Lyrics by Claude, Grok & ChatGPT",
};

// Default song info overlay configuration
export const DEFAULT_SONG_INFO_CONFIG: SongInfoConfig = {
  enabled: false,
  songTitle: "",
  artistName: "",
  showStyle: true,
  style: "",
  displayDuration: 5,
};

export interface ProjectState extends ProjectData {
  audioFile?: File;
  srtFile?: File;
  sunoStyleFile?: File;
  apiProvider?: APIProvider;
  apiKey?: string;
  imageModel?: OpenAIImageModel; // OpenAI only; Grok has a single image model
  imageGenerationProgress: {
    total: number;
    completed: number;
    failed: number;
    current?: number;
  };
}

interface ProjectContextType {
  project: ProjectState | null;
  setProject: (project: ProjectState | null) => void;
  /**
   * Functional update against the *latest* state.
   * Use this from async loops - spreading the `project` captured in a closure
   * silently discards everything that changed while the loop was awaiting.
   */
  patchProject: (updater: (prev: ProjectState) => ProjectState) => void;
  /** Functional update of sceneGroups only (safe inside async loops). */
  updateSceneGroups: (updater: (groups: SceneGroup[]) => SceneGroup[]) => void;
  updateScene: (sequence: number, updates: Partial<SceneData>) => void;
  updateScenes: (scenes: SceneData[]) => void;
  setApiConfig: (provider: APIProvider, apiKey: string) => void;
  updateImageProgress: (progress: Partial<ProjectState["imageGenerationProgress"]>) => void;
  updateOutroConfig: (updates: Partial<OutroConfig>) => void;
  updateSongInfoConfig: (updates: Partial<SongInfoConfig>) => void;
  /** Autosave progress, for the header indicator */
  autosave: AutosaveState;
  /** Drop the autosaved copy (used when starting a fresh project) */
  discardSavedProject: () => Promise<void>;
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export const ProjectProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [project, setProjectState] = useState<ProjectState | null>(null);
  const [autosave, setAutosave] = useState<AutosaveState>({ status: "idle" });

  // Autosave to IndexedDB so a refresh (or a crash) doesn't lose the project.
  // Debounced: image generation updates state once per image, and each save
  // only writes media it hasn't stored yet.
  const saveGeneration = useRef(0);
  useEffect(() => {
    if (!project || !isStorageAvailable()) return;

    setAutosave((prev) => ({ ...prev, status: "pending" }));
    const generation = ++saveGeneration.current;

    const timer = window.setTimeout(async () => {
      setAutosave((prev) => ({ ...prev, status: "saving" }));
      try {
        const summary = await saveProjectToDB(project);
        // A newer change landed while we were writing - it owns the status
        if (generation !== saveGeneration.current) return;
        setAutosave({ status: "saved", savedAt: summary.savedAt });
      } catch (error) {
        if (generation !== saveGeneration.current) return;
        const message = error instanceof Error ? error.message : String(error);
        console.error("[Autosave] Failed to save project:", error);
        setAutosave({
          status: "error",
          error: message.includes("Quota")
            ? "Browser storage is full - export the project to keep it safe"
            : message,
        });
      }
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [project]);

  const discardSavedProject = async () => {
    saveGeneration.current++; // cancel any in-flight save's status update
    await clearSavedProject();
    setAutosave({ status: "idle" });
  };

  const setProject = (newProject: ProjectState | null) => {
    // Detect if we're switching to a completely different project
    const isSwitchingProjects =
      // Case 1: Clearing the project (null)
      newProject === null ||
      // Case 2: Starting a new project when none exists
      (project === null && newProject !== null) ||
      // Case 3: Loading a different project (different SRT file name or no previous project)
      (project !== null && newProject !== null &&
       project.metadata.srtFile !== newProject.metadata.srtFile);

    // Revoke all blob URLs when switching to a different project
    if (isSwitchingProjects && project !== null) {
      console.log('[ProjectContext] Switching projects - revoking all blob URLs');
      revokeAllBlobURLs();
    }

    setProjectState(newProject);
  };

  const patchProject = (updater: (prev: ProjectState) => ProjectState) => {
    setProjectState((prev) => (prev ? updater(prev) : prev));
  };

  const updateSceneGroups = (updater: (groups: SceneGroup[]) => SceneGroup[]) => {
    setProjectState((prev) =>
      prev ? { ...prev, sceneGroups: updater(prev.sceneGroups || []) } : prev
    );
  };

  const updateScene = (sequence: number, updates: Partial<SceneData>) => {
    setProjectState((prev) =>
      prev
        ? {
            ...prev,
            scenes: prev.scenes.map((scene) =>
              scene.sequence === sequence ? { ...scene, ...updates } : scene
            ),
          }
        : prev
    );
  };

  const updateScenes = (scenes: SceneData[]) => {
    setProjectState((prev) => (prev ? { ...prev, scenes } : prev));
  };

  const setApiConfig = (provider: APIProvider, apiKey: string) => {
    setProjectState((prev) =>
      prev ? { ...prev, apiProvider: provider, apiKey } : prev
    );
  };

  const updateImageProgress = (progress: Partial<ProjectState["imageGenerationProgress"]>) => {
    setProjectState((prev) =>
      prev
        ? {
            ...prev,
            imageGenerationProgress: { ...prev.imageGenerationProgress, ...progress },
          }
        : prev
    );
  };

  const updateOutroConfig = (updates: Partial<OutroConfig>) => {
    setProjectState((prev) =>
      prev
        ? { ...prev, outroConfig: { ...(prev.outroConfig || DEFAULT_OUTRO_CONFIG), ...updates } }
        : prev
    );
  };

  const updateSongInfoConfig = (updates: Partial<SongInfoConfig>) => {
    setProjectState((prev) =>
      prev
        ? {
            ...prev,
            songInfoConfig: { ...(prev.songInfoConfig || DEFAULT_SONG_INFO_CONFIG), ...updates },
          }
        : prev
    );
  };

  return (
    <ProjectContext.Provider
      value={{
        project,
        setProject,
        patchProject,
        updateSceneGroups,
        updateScene,
        updateScenes,
        setApiConfig,
        updateImageProgress,
        updateOutroConfig,
        updateSongInfoConfig,
        autosave,
        discardSavedProject,
      }}
    >
      {children}
    </ProjectContext.Provider>
  );
};

export const useProject = () => {
  const context = useContext(ProjectContext);
  if (context === undefined) {
    throw new Error("useProject must be used within a ProjectProvider");
  }
  return context;
};
