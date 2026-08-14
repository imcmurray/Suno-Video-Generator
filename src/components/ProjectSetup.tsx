import React, { useEffect, useState } from "react";
import { Upload, FileAudio, FileText, Sparkles, FileJson, FileArchive, History, Trash2 } from "lucide-react";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { FileInput } from "./ui/file-input";
import { Label } from "./ui/label";
import { useProject } from "../lib/project-context";
import { srtToProjectData } from "../lib/srt-parser";
import { createOptimizedSceneGroups } from "../lib/scene-grouper";
import { formatTime } from "../lib/utils";
import {
  estimateCost,
  APIProvider,
  OpenAIImageModel,
  OPENAI_IMAGE_MODELS,
  DEFAULT_OPENAI_IMAGE_MODEL,
} from "../lib/image-api";
import { loadProject, importCompleteProject } from "../lib/project-storage";
import {
  getSavedProjectSummary,
  getSavedStep,
  loadProjectFromDB,
  ProjectSummary,
} from "../lib/project-db";
import { AppStep } from "../types";

const formatSavedAt = (timestamp: number): string => {
  const minutesAgo = Math.round((Date.now() - timestamp) / 60000);
  if (minutesAgo < 1) return "just now";
  if (minutesAgo < 60) return `${minutesAgo} minute${minutesAgo === 1 ? "" : "s"} ago`;
  return new Date(timestamp).toLocaleString();
};

export const ProjectSetup: React.FC<{ onComplete: (step?: AppStep) => void }> = ({
  onComplete,
}) => {
  const { setProject, setApiConfig, discardSavedProject } = useProject();
  const [mode, setMode] = useState<"create" | "import" | "import-complete">("create");
  const [files, setFiles] = useState<{
    srt?: File;
    audio?: File;
    sunoStyle?: File;
    project?: File;
    completeProject?: File;
  }>({});
  const [apiProvider, setApiProvider] = useState<APIProvider>("openai");
  const [imageModel, setImageModel] = useState<OpenAIImageModel>(DEFAULT_OPENAI_IMAGE_MODEL);
  const [apiKey, setApiKey] = useState("");
  const [baseStyle, setBaseStyle] = useState("photorealistic, cinematic");
  const [loading, setLoading] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  // Autosaved session from a previous visit, if there is one
  const [savedSummary, setSavedSummary] = useState<ProjectSummary | null>(null);
  const [restoring, setRestoring] = useState(false);
  // Parsed straight from the chosen SRT so the cost shown is the real one
  const [srtPreview, setSrtPreview] = useState<{
    lines: number;
    groups: number;
    uniqueImages: number;
    durationSeconds: number;
  } | null>(null);

  const handleFileChange = (type: "srt" | "audio" | "sunoStyle" | "project" | "completeProject") => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFiles((prev) => ({ ...prev, [type]: file }));

    if (type === "srt") {
      previewSrt(file);
    }
  };

  /**
   * Parse the SRT up front (no API calls) so the user sees the real line count,
   * song length and image count before spending anything.
   */
  const previewSrt = async (file: File) => {
    try {
      const projectData = srtToProjectData(await file.text(), "", baseStyle);
      const { sceneGroups, stats } = createOptimizedSceneGroups(
        projectData.scenes,
        projectData.metadata.extractedStyleElements,
        baseStyle
      );

      setSrtPreview({
        lines: projectData.scenes.length,
        groups: sceneGroups.length,
        uniqueImages: stats.uniqueImageCount,
        durationSeconds: projectData.scenes[projectData.scenes.length - 1]?.end ?? 0,
      });
      setError(null);
    } catch (err) {
      setSrtPreview(null);
      setError(err instanceof Error ? `Could not read SRT: ${err.message}` : "Could not read SRT");
    }
  };

  useEffect(() => {
    getSavedProjectSummary().then(setSavedSummary);
  }, []);

  const handleResume = async () => {
    setRestoring(true);
    setError(null);

    try {
      const [restored, step] = await Promise.all([loadProjectFromDB(), getSavedStep()]);

      if (!restored) {
        setError("The saved project could not be read - it may have been cleared.");
        setSavedSummary(null);
        return;
      }

      // The API key is never stored; carry over whatever is typed here
      setProject({
        ...restored,
        apiProvider: restored.apiProvider || apiProvider,
        imageModel: restored.imageModel || imageModel,
        apiKey: apiKey || undefined,
      });

      onComplete(step ?? "grouping");
    } catch (err) {
      setError(err instanceof Error ? `Could not resume: ${err.message}` : "Could not resume");
    } finally {
      setRestoring(false);
    }
  };

  const handleDiscardSaved = async () => {
    await discardSavedProject();
    setSavedSummary(null);
  };

  const handleCreateProject = async () => {
    if (!files.srt || !files.audio) {
      setError("Please upload both SRT and audio files");
      return;
    }

    if (!apiKey) {
      setError("Please enter your API key");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Read SRT file
      setLoadingStatus("Reading files...");
      const srtText = await files.srt.text();

      // Read Suno style file if provided
      let sunoStyleText = "";
      if (files.sunoStyle) {
        sunoStyleText = await files.sunoStyle.text();
      }

      // Parse SRT and generate basic prompts
      setLoadingStatus("Generating basic prompts...");
      const projectData = srtToProjectData(srtText, sunoStyleText, baseStyle);

      // NOTE: prompts are enhanced in Step 3 (Edit Prompts), not here.
      // Enhancement is per scene *group*, and groups don't exist until the
      // user has confirmed the grouping in Step 2.

      setLoadingStatus("Creating project...");

      // Create project state
      setProject({
        ...projectData,
        metadata: {
          ...projectData.metadata,
          srtFile: files.srt.name,
          audioFile: files.audio.name,
          sunoStyleFile: files.sunoStyle?.name,
        },
        audioFile: files.audio,
        srtFile: files.srt,
        sunoStyleFile: files.sunoStyle,
        apiProvider,
        apiKey,
        imageModel,
        imageGenerationProgress: {
          total: projectData.scenes.length,
          completed: 0,
          failed: 0,
        },
      });

      setApiConfig(apiProvider, apiKey);

      // Move to next step
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setLoading(false);
      setLoadingStatus("");
    }
  };

  const handleImportProject = async () => {
    if (!files.project || !files.audio) {
      setError("Please upload both project JSON and audio files");
      return;
    }

    if (!apiKey) {
      setError("Please enter your API key");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Load JSON
      setLoadingStatus("Loading project file...");
      const importedData = await loadProject(files.project);

      // Validate structure
      if (!importedData.metadata || !importedData.scenes) {
        throw new Error("Invalid project file - missing required data");
      }

      setLoadingStatus("Restoring project...");

      // Transform imported data based on format
      // exportPrompts() creates "groups" with snake_case fields
      // saveProject() creates "sceneGroups" with camelCase fields
      let sceneGroups = importedData.sceneGroups;

      if (importedData.groups && !importedData.sceneGroups) {
        // Transform exportPrompts format to internal format
        sceneGroups = importedData.groups.map((group: any) => ({
          id: group.id,
          lyricLineIds: group.lyric_line_ids || group.lyricLineIds,
          start: group.start,
          end: group.end,
          duration: group.duration,
          combinedLyrics: group.combined_lyrics || group.combinedLyrics,
          prompt: group.prompt_basic || group.prompt,
          enhancedPrompt: group.prompt_enhanced || group.enhancedPrompt,
          customPrompt: group.prompt_custom || group.customPrompt,
          selectedPromptType: group.selected_prompt_type || group.selectedPromptType || "basic",
          filename: group.filename,
          isReusedGroup: group.is_reused_group || group.isReusedGroup,
          originalGroupId: group.original_group_id || group.originalGroupId,
          isInstrumental: group.is_instrumental || group.isInstrumental,
          isGap: group.is_gap || group.isGap,
          // Image/media data
          imagePath: group.image_path || group.imagePath,
          mediaVersions: group.media_versions ? group.media_versions.map((v: any) => ({
            id: v.id,
            type: v.type,
            path: v.path,
            createdAt: v.created_at || v.createdAt,
            label: v.label,
            quality: v.quality,
            exported: v.exported,
          })) : group.mediaVersions,
          activeMediaId: group.active_media_id || group.activeMediaId,
          // Display configuration
          displayMode: group.display_mode || group.displayMode,
          kenBurnsPreset: group.ken_burns_preset || group.kenBurnsPreset,
          coverVerticalPosition: group.cover_vertical_position || group.coverVerticalPosition,
        }));
      }

      // Create project state from imported data
      setProject({
        metadata: importedData.metadata,
        scenes: importedData.scenes || [],
        lyricLines: importedData.lyricLines,
        sceneGroups: sceneGroups,
        useGrouping: importedData.useGrouping,
        audioFile: files.audio, // User must provide audio
        srtFile: files.project, // Use project file as placeholder
        apiProvider: apiProvider, // User can override
        apiKey, // User must provide API key
        imageModel,
        imageGenerationProgress: importedData.imageGenerationProgress || {
          total: importedData.scenes?.length || 0,
          completed: 0,
          failed: 0,
        },
      });

      setApiConfig(apiProvider, apiKey);

      console.log("Project imported successfully!");
      console.log(`Loaded ${importedData.scenes?.length || 0} scenes`);
      console.log(`Loaded ${importedData.sceneGroups?.length || 0} scene groups`);

      // Move to next step
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import project");
    } finally {
      setLoading(false);
      setLoadingStatus("");
    }
  };

  const handleImportCompleteProject = async () => {
    if (!files.completeProject) {
      setError("Please upload a complete project ZIP file");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Load complete project ZIP
      setLoadingStatus("Loading complete project...");
      const { project: importedData, audioFile, srtFile, sunoStyleFile } = await importCompleteProject(files.completeProject);

      // Validate structure
      if (!importedData.metadata || !importedData.scenes) {
        throw new Error("Invalid project file - missing required data");
      }

      setLoadingStatus("Restoring project...");

      // Create project state from imported data
      setProject({
        metadata: importedData.metadata,
        scenes: importedData.scenes || [],
        lyricLines: importedData.lyricLines,
        sceneGroups: importedData.sceneGroups,
        useGrouping: importedData.useGrouping,
        audioFile: audioFile, // Audio from ZIP
        srtFile: srtFile, // Restored SRT file from ZIP
        sunoStyleFile: sunoStyleFile, // Restored style file from ZIP
        apiProvider: apiProvider, // User can override
        apiKey, // User must provide API key
        imageModel,
        imageGenerationProgress: importedData.imageGenerationProgress || {
          total: importedData.scenes?.length || 0,
          completed: 0,
          failed: 0,
        },
        // Restore Step 6 (Intro & Outro) settings
        outroConfig: importedData.outroConfig,
        songInfoConfig: importedData.songInfoConfig,
      });

      setApiConfig(apiProvider, apiKey);

      console.log("Complete project imported successfully!");
      console.log(`Loaded ${importedData.scenes?.length || 0} scenes`);
      console.log(`Loaded ${importedData.sceneGroups?.length || 0} scene groups`);

      // Move to next step
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import complete project");
    } finally {
      setLoading(false);
      setLoadingStatus("");
    }
  };

  const estimatedCost = srtPreview
    ? estimateCost(srtPreview.uniqueImages, apiProvider, imageModel)
    : 0;

  return (
    <div className="container max-w-4xl mx-auto py-8 px-4">
      <div className="mb-8">
        <h1 className="text-4xl font-bold mb-2">Suno Video Generator</h1>
        <p className="text-muted-foreground">
          Create professional music videos from your Suno AI-generated songs
        </p>
      </div>

      <div className="grid gap-6">
        {/* Autosaved session from a previous visit */}
        {savedSummary && (
          <Card className="border-primary/50 bg-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History className="w-5 h-5" />
                Resume your last project
              </CardTitle>
              <CardDescription>
                {savedSummary.songTitle || savedSummary.srtFile} · {savedSummary.groupCount} scenes ·{" "}
                {savedSummary.mediaCount} media file{savedSummary.mediaCount === 1 ? "" : "s"} ·
                autosaved {formatSavedAt(savedSummary.savedAt)}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <Button onClick={handleResume} disabled={restoring}>
                <History className="w-4 h-4 mr-2" />
                {restoring ? "Restoring..." : "Resume"}
              </Button>
              <Button variant="outline" onClick={handleDiscardSaved} disabled={restoring}>
                <Trash2 className="w-4 h-4 mr-2" />
                Discard
              </Button>
              <p className="text-xs text-muted-foreground">
                Everything is restored except your API key - enter it below first if you plan to
                generate more images.
              </p>
            </CardContent>
          </Card>
        )}

        {/* Mode Selection */}
        <Card>
          <CardContent className="pt-6">
            <div className="grid grid-cols-3 gap-4">
              <Button
                variant={mode === "create" ? "default" : "outline"}
                onClick={() => setMode("create")}
                className="flex-1"
              >
                <Upload className="w-4 h-4 mr-2" />
                Create New
              </Button>
              <Button
                variant={mode === "import" ? "default" : "outline"}
                onClick={() => setMode("import")}
                className="flex-1"
              >
                <FileJson className="w-4 h-4 mr-2" />
                Import Project
              </Button>
              <Button
                variant={mode === "import-complete" ? "default" : "outline"}
                onClick={() => setMode("import-complete")}
                className="flex-1"
              >
                <FileArchive className="w-4 h-4 mr-2" />
                Import Complete
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* File Upload Section */}
        <Card>
          <CardHeader>
            <CardTitle>
              {mode === "create" ? "Upload Files" : mode === "import" ? "Import Project Files" : "Import Complete Project"}
            </CardTitle>
            <CardDescription>
              {mode === "create"
                ? "Upload your SRT lyrics file and audio from Suno"
                : mode === "import"
                ? "Upload your exported project JSON and audio file"
                : "Upload your complete project ZIP file (includes audio and media)"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {mode === "import" && (
              /* Project JSON File */
              <div className="space-y-2">
                <Label htmlFor="project-file" className="flex items-center gap-2">
                  <FileJson className="w-4 h-4" />
                  Project JSON File *
                </Label>
                <FileInput
                  id="project-file"
                  accept=".json"
                  onChange={handleFileChange("project")}
                />
                {files.project && (
                  <p className="text-sm text-muted-foreground">
                    Selected: {files.project.name}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Previously exported project file (*_suno-video.json)
                </p>
              </div>
            )}

            {mode === "import-complete" && (
              /* Complete Project ZIP File */
              <div className="space-y-2">
                <Label htmlFor="complete-project-file" className="flex items-center gap-2">
                  <FileArchive className="w-4 h-4" />
                  Complete Project ZIP File *
                </Label>
                <FileInput
                  id="complete-project-file"
                  accept=".zip"
                  onChange={handleFileChange("completeProject")}
                />
                {files.completeProject && (
                  <p className="text-sm text-muted-foreground">
                    Selected: {files.completeProject.name}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Complete project ZIP file (*_complete.zip) - includes project data, audio, and all media
                </p>
              </div>
            )}

            {mode === "create" && (
              <>
                {/* SRT File */}
                <div className="space-y-2">
                  <Label htmlFor="srt-file" className="flex items-center gap-2">
                    <FileText className="w-4 h-4" />
                    SRT Subtitle File *
                  </Label>
                  <FileInput
                    id="srt-file"
                    accept=".srt"
                    onChange={handleFileChange("srt")}
                  />
                  {files.srt && (
                    <p className="text-sm text-muted-foreground">
                      Selected: {files.srt.name}
                    </p>
                  )}
                </div>
              </>
            )}

            {/* Audio File - Required in create and import modes, but not import-complete */}
            {mode !== "import-complete" && (
              <div className="space-y-2">
                <Label htmlFor="audio-file" className="flex items-center gap-2">
                  <FileAudio className="w-4 h-4" />
                  Audio File (WAV/MP3) *
                </Label>
                <FileInput
                  id="audio-file"
                  accept=".wav,.mp3,.m4a"
                  onChange={handleFileChange("audio")}
                />
                {files.audio && (
                  <p className="text-sm text-muted-foreground">
                    Selected: {files.audio.name}
                  </p>
                )}
                {mode === "import" && (
                  <p className="text-xs text-muted-foreground">
                    Audio file is required for video rendering
                  </p>
                )}
              </div>
            )}

            {mode === "create" && (
              /* Suno Style File (Optional) */
              <div className="space-y-2">
                <Label htmlFor="style-file" className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4" />
                  Suno Style Prompt (Optional)
                </Label>
                <FileInput
                  id="style-file"
                  accept=".txt"
                  onChange={handleFileChange("sunoStyle")}
                />
                {files.sunoStyle && (
                  <p className="text-sm text-muted-foreground">
                    Selected: {files.sunoStyle.name}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  The prompt you used to generate the song in Suno
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* API Configuration */}
        <Card>
          <CardHeader>
            <CardTitle>AI Image Generation Settings</CardTitle>
            <CardDescription>
              Configure your AI provider and visual style
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* API Provider */}
            <div className="space-y-2">
              <Label htmlFor="api-provider">API Provider</Label>
              <select
                id="api-provider"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                value={apiProvider}
                onChange={(e) => setApiProvider(e.target.value as APIProvider)}
              >
                <option value="openai">OpenAI</option>
                <option value="grok">Grok (xAI)</option>
              </select>
            </div>

            {/* Image model (OpenAI only - Grok exposes a single image model) */}
            {apiProvider === "openai" && (
              <div className="space-y-2">
                <Label htmlFor="image-model">Image Model</Label>
                <select
                  id="image-model"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  value={imageModel}
                  onChange={(e) => setImageModel(e.target.value as OpenAIImageModel)}
                >
                  {(Object.keys(OPENAI_IMAGE_MODELS) as OpenAIImageModel[]).map((id) => (
                    <option key={id} value={id}>
                      {OPENAI_IMAGE_MODELS[id].label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">
                  {OPENAI_IMAGE_MODELS[imageModel].description} · ~$
                  {OPENAI_IMAGE_MODELS[imageModel].costPerImage.toFixed(2)} per image
                </p>
              </div>
            )}

            {/* API Key */}
            <div className="space-y-2">
              <Label htmlFor="api-key">
                API Key {mode === "import-complete" ? "(optional)" : "*"}
              </Label>
              <Input
                id="api-key"
                type="password"
                placeholder="sk-..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Kept in memory for this session only - never written to disk or into exports.
                {mode === "import-complete" &&
                  " A complete project already contains its media, so a key is only needed if you want to generate or enhance more."}
              </p>
            </div>

            {mode === "create" && (
              <>
                {/* Base Style */}
                <div className="space-y-2">
                  <Label htmlFor="base-style">Base Visual Style</Label>
                  <Input
                    id="base-style"
                    type="text"
                    value={baseStyle}
                    onChange={(e) => setBaseStyle(e.target.value)}
                    placeholder="photorealistic, cinematic"
                  />
                  <p className="text-xs text-muted-foreground">
                    Applied to all scenes (e.g., "photorealistic", "anime", "oil painting")
                  </p>
                </div>

                {/* Cost Estimate - computed from the actual SRT */}
                {srtPreview && (
                  <div className="p-4 bg-muted rounded-lg space-y-1">
                    <p className="text-sm font-medium">Estimated Cost</p>
                    <p className="text-2xl font-bold">${estimatedCost.toFixed(2)}</p>
                    <p className="text-xs text-muted-foreground">
                      {srtPreview.lines} lyric lines · {formatTime(srtPreview.durationSeconds)} ·{" "}
                      {srtPreview.groups} scenes, {srtPreview.uniqueImages} images to generate
                      {srtPreview.groups > srtPreview.uniqueImages &&
                        ` (${srtPreview.groups - srtPreview.uniqueImages} reused)`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      You can regroup scenes in the next step, which changes this number.
                    </p>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* Error Message */}
        {error && (
          <div className="p-4 bg-destructive/10 text-destructive rounded-lg">
            {error}
          </div>
        )}

        {/* Action Button */}
        <Button
          onClick={
            mode === "create"
              ? handleCreateProject
              : mode === "import"
              ? handleImportProject
              : handleImportCompleteProject
          }
          disabled={
            loading ||
            (mode === "create" && (!apiKey || !files.srt || !files.audio)) ||
            (mode === "import" && (!apiKey || !files.project || !files.audio)) ||
            (mode === "import-complete" && !files.completeProject)
          }
          size="lg"
          className="w-full"
        >
          {loading ? (
            loadingStatus ||
            (mode === "create"
              ? "Creating Project..."
              : mode === "import"
              ? "Importing Project..."
              : "Importing Complete Project...")
          ) : (
            <>
              {mode === "create" ? (
                <>
                  <Upload className="w-4 h-4 mr-2" />
                  Create Project & Generate Prompts
                </>
              ) : mode === "import" ? (
                <>
                  <FileJson className="w-4 h-4 mr-2" />
                  Import Project
                </>
              ) : (
                <>
                  <FileArchive className="w-4 h-4 mr-2" />
                  Import Complete Project
                </>
              )}
            </>
          )}
        </Button>
      </div>
    </div>
  );
};
