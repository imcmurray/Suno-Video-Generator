import React, { createContext, useContext, useState, ReactNode } from "react";
import { ProjectData, SceneData, SceneGroup, OutroConfig, SongInfoConfig } from "../types";
import { APIProvider, DEFAULT_OPENAI_IMAGE_MODEL, OpenAIImageModel } from "./image-api";
import { revokeAllBlobURLs } from "./blob-manager";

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
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export const ProjectProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [project, setProjectState] = useState<ProjectState | null>(null);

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
