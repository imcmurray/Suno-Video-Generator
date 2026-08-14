import JSZip from "jszip";
import { saveAs } from "file-saver";
import { ProjectState } from "./project-context";
import { SceneGroup, OutroConfig } from "../types";
import { createBlobURL, revokeGroupBlobURLs } from "./blob-manager";
import { detectVideoFPS, detectVideoDuration } from "./media-utils";

/**
 * Save project state to JSON file
 */
export async function saveProject(project: ProjectState): Promise<void> {
  const projectData = {
    metadata: project.metadata,
    scenes: project.scenes.map((scene) => ({
      ...scene,
      // Don't save blob URLs, they won't work after reload
      imagePath: scene.imagePath?.startsWith("blob:") ? undefined : scene.imagePath,
    })),
    lyricLines: project.lyricLines,
    useGrouping: project.useGrouping,
    sceneGroups: project.sceneGroups?.map((group) => ({
      ...group, // Preserves displayMode, kenBurnsPreset, coverVerticalPosition, videoStartOffset
      // Don't save blob URLs, they won't work after reload
      imagePath: group.imagePath?.startsWith("blob:") ? undefined : group.imagePath,
      // Save mediaVersions with file references (no blob URLs)
      mediaVersions: group.mediaVersions?.map((version) => ({
        id: version.id,
        type: version.type,
        path: version.path.startsWith("blob:") ? `${group.filename.replace('.jpg', '')}_${version.label.replace(/\s+/g, '_').toLowerCase()}.${version.type === 'video' ? 'mp4' : 'jpg'}` : version.path,
        createdAt: version.createdAt,
        label: version.label,
        quality: version.quality,
        exported: version.exported,
      })),
      activeMediaId: group.activeMediaId,
    })),
    apiProvider: project.apiProvider,
    imageModel: project.imageModel,
    imageGenerationProgress: project.imageGenerationProgress,
    // Save outro config (without blob URLs)
    outroConfig: project.outroConfig ? {
      ...project.outroConfig,
      githubQrImage: undefined, // Blob URLs won't work after reload
      bitcoinQrImage: undefined,
    } : undefined,
  };

  const json = JSON.stringify(projectData, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const filename = `${project.metadata.srtFile?.replace(".srt", "") || "project"}_suno-video.json`;

  saveAs(blob, filename);
}

/**
 * Export all generated images and videos as a ZIP file with manifest
 */
export async function exportImages(project: ProjectState): Promise<void> {
  const zip = new JSZip();
  const manifest: any = { groups: {} };

  // Handle sceneGroups (current mode)
  if (project.sceneGroups && project.sceneGroups.length > 0) {
    const mediaPromises = project.sceneGroups
      .filter((group) => group.mediaVersions && group.mediaVersions.length > 0)
      .map(async (group) => {
        const groupManifest: any = { mediaVersions: [] };

        for (const version of group.mediaVersions || []) {
          try {
            // Fetch the media blob
            const response = await fetch(version.path);
            const blob = await response.blob();

            // Generate filename
            const groupNum = String(project.sceneGroups!.indexOf(group) + 1).padStart(3, '0');
            const extension = version.type === 'video' ? 'mp4' : 'jpg';
            const qualitySuffix = version.quality ? `_${version.quality}` : '';
            const filename = `group_${groupNum}_${version.label.replace(/\s+/g, '_').toLowerCase()}${qualitySuffix}.${extension}`;

            // Add to ZIP
            zip.file(filename, blob);

            // Add to manifest (including fps and duration for videos)
            groupManifest.mediaVersions.push({
              filename,
              id: version.id,
              type: version.type,
              label: version.label,
              quality: version.quality,
              createdAt: version.createdAt,
              exported: version.exported,
              fps: version.fps,
              duration: version.duration,
            });
          } catch (error) {
            console.error(`Failed to add media ${version.label} for group ${group.id}:`, error);
          }
        }

        manifest.groups[group.id] = groupManifest;
      });

    await Promise.all(mediaPromises);
  } else {
    // Legacy: Handle scenes
    const imagePromises = project.scenes
      .filter((scene) => scene.imagePath)
      .map(async (scene) => {
        try {
          const response = await fetch(scene.imagePath!);
          const blob = await response.blob();
          zip.file(scene.filename, blob);
        } catch (error) {
          console.error(`Failed to add image ${scene.filename}:`, error);
        }
      });

    await Promise.all(imagePromises);
  }

  // Add manifest to ZIP
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));

  // Generate ZIP file
  const zipBlob = await zip.generateAsync({ type: "blob" });
  const filename = `${project.metadata.srtFile?.replace(".srt", "") || "project"}_media.zip`;

  saveAs(zipBlob, filename);
}

/**
 * Export SRT file for YouTube upload
 */
export function exportSRT(project: ProjectState): void {
  // Generate SRT content from scenes
  const srtContent = project.scenes
    .map((scene) => {
      // Format: HH:MM:SS,mmm
      const formatTime = (seconds: number): string => {
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        const ms = Math.floor((seconds % 1) * 1000);

        return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
      };

      return [
        scene.sequence,
        `${formatTime(scene.start)} --> ${formatTime(scene.end)}`,
        scene.lyric,
        "", // Empty line between entries
      ].join("\n");
    })
    .join("\n");

  const blob = new Blob([srtContent], { type: "text/plain;charset=utf-8" });
  const filename = `${project.metadata.srtFile?.replace(".srt", "") || "project"}.srt`;

  saveAs(blob, filename);
}

/**
 * Export only prompts (all variations) for sharing or external use
 * Does not include project structure, media, or other settings
 */
export function exportPrompts(project: ProjectState): void {
  // Helper to get the active prompt based on user's selection
  const getActivePrompt = (group: SceneGroup): string => {
    if (group.selectedPromptType === "custom" && group.customPrompt) {
      return group.customPrompt;
    } else if (group.selectedPromptType === "enhanced" && group.enhancedPrompt) {
      return group.enhancedPrompt;
    }
    return group.prompt; // Default to basic
  };

  // Export prompts only
  const promptsData = {
    version: "1.0", // For future compatibility
    title: project.metadata.srtFile?.replace(".srt", "") || "Untitled Project",
    groups: project.sceneGroups?.map((group) => ({
      id: group.id,
      sequence: project.sceneGroups!.indexOf(group) + 1,
      combined_lyrics: group.combinedLyrics,

      // All prompt variations
      prompt_basic: group.prompt,
      prompt_enhanced: group.enhancedPrompt || null,
      prompt_custom: group.customPrompt || null,
      selected_prompt_type: group.selectedPromptType || "basic",

      // Convenience field: the actual active prompt being used
      active_prompt: getActivePrompt(group),
    })) || [],
  };

  const json = JSON.stringify(promptsData, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const filename = `${project.metadata.srtFile?.replace(".srt", "") || "project"}_prompts.json`;

  saveAs(blob, filename);
}

/**
 * Load project from JSON file.
 *
 * The extra index signature covers older/alternate export shapes (e.g. the
 * `groups` array written by exportPrompts) that the importer normalizes.
 */
export async function loadProject(
  file: File
): Promise<Partial<ProjectState> & Record<string, any>> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const json = e.target?.result as string;
        const data = JSON.parse(json);
        resolve(data);
      } catch (error) {
        reject(new Error("Failed to parse project file"));
      }
    };

    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsText(file);
  });
}

/**
 * Export complete project as a ZIP file
 * Includes project.json, audio file, and all media (images/videos)
 */
export async function exportCompleteProject(project: ProjectState): Promise<void> {
  const zip = new JSZip();
  const manifest: any = { version: 1, groups: {} };

  // 1. Add project.json with updated media paths
  const projectData = {
    metadata: project.metadata,
    scenes: project.scenes,
    lyricLines: project.lyricLines,
    useGrouping: project.useGrouping,
    // Sort groups by start time for consistent chronological order
    sceneGroups: [...(project.sceneGroups || [])].sort((a, b) => a.start - b.start).map((group) => ({
      ...group, // Preserves displayMode, kenBurnsPreset, coverVerticalPosition, videoStartOffset
      imagePath: undefined, // Will be restored from manifest
      mediaVersions: group.mediaVersions?.map((version) => ({
        ...version,
        path: undefined, // Will be restored from manifest
      })),
    })),
    apiProvider: project.apiProvider,
    imageModel: project.imageModel,
    imageGenerationProgress: project.imageGenerationProgress,
    // Save outro config (QR image paths will be set from manifest)
    outroConfig: project.outroConfig ? {
      ...project.outroConfig,
      githubQrImage: undefined, // Will be restored from manifest
      bitcoinQrImage: undefined,
    } : undefined,
    // Save song info config (simple JSON, no binary files)
    songInfoConfig: project.songInfoConfig,
  };

  zip.file("project.json", JSON.stringify(projectData, null, 2));

  // 2. Add audio file
  if (project.audioFile) {
    const audioExtension = project.audioFile.name.split('.').pop() || 'wav';
    zip.file(`audio.${audioExtension}`, project.audioFile);
    manifest.audioFilename = `audio.${audioExtension}`;
  }

  // 2b. Add SRT file if available
  if (project.srtFile) {
    zip.file("lyrics.srt", project.srtFile);
    manifest.srtFilename = "lyrics.srt";
  }

  // 2c. Add Suno style file if available
  if (project.sunoStyleFile) {
    zip.file("style.txt", project.sunoStyleFile);
    manifest.styleFilename = "style.txt";
  }

  // 3. Add all media files
  if (project.sceneGroups && project.sceneGroups.length > 0) {
    const mediaPromises = project.sceneGroups
      .filter((group) => group.mediaVersions && group.mediaVersions.length > 0)
      .map(async (group) => {
        const groupManifest: any = { mediaVersions: [], activeMediaId: group.activeMediaId };

        for (const version of group.mediaVersions || []) {
          try {
            // Fetch the media blob
            const response = await fetch(version.path);
            const blob = await response.blob();

            // Generate filename
            const groupNum = String(project.sceneGroups!.indexOf(group) + 1).padStart(3, '0');
            const extension = version.type === 'video' ? 'mp4' : 'jpg';
            const qualitySuffix = version.quality ? `_${version.quality}` : '';
            const filename = `group_${groupNum}_${version.label.replace(/\s+/g, '_').toLowerCase()}${qualitySuffix}.${extension}`;

            // Add to ZIP in media folder
            zip.file(`media/${filename}`, blob);

            // Add to manifest (including fps and duration for videos)
            groupManifest.mediaVersions.push({
              filename,
              id: version.id,
              type: version.type,
              label: version.label,
              quality: version.quality,
              createdAt: version.createdAt,
              exported: version.exported,
              fps: version.fps,
              duration: version.duration,
            });
          } catch (error) {
            console.error(`Failed to add media ${version.label} for group ${group.id}:`, error);
          }
        }

        manifest.groups[group.id] = groupManifest;
      });

    await Promise.all(mediaPromises);
  }

  // 4. Add QR code images if present
  if (project.outroConfig?.githubQrImage) {
    try {
      const response = await fetch(project.outroConfig.githubQrImage);
      const blob = await response.blob();
      zip.file("qr_github.png", blob);
      manifest.githubQrFilename = "qr_github.png";
    } catch (error) {
      console.error("Failed to add GitHub QR image:", error);
    }
  }

  if (project.outroConfig?.bitcoinQrImage) {
    try {
      const response = await fetch(project.outroConfig.bitcoinQrImage);
      const blob = await response.blob();
      zip.file("qr_bitcoin.png", blob);
      manifest.bitcoinQrFilename = "qr_bitcoin.png";
    } catch (error) {
      console.error("Failed to add Bitcoin QR image:", error);
    }
  }

  // 5. Add manifest
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));

  // 6. Generate and download ZIP
  const zipBlob = await zip.generateAsync({ type: "blob" });
  const filename = `${project.metadata.srtFile?.replace(".srt", "") || "project"}_complete.zip`;

  saveAs(zipBlob, filename);
}

/**
 * Import complete project from ZIP file
 * Extracts project.json, audio file, and all media files
 */
export async function importCompleteProject(
  file: File
): Promise<{ project: Partial<ProjectState>; audioFile: File; srtFile?: File; sunoStyleFile?: File }> {
  const zip = await JSZip.loadAsync(file);

  // 1. Load project.json
  const projectJsonFile = zip.file("project.json");
  if (!projectJsonFile) {
    throw new Error("Invalid complete project file - missing project.json");
  }

  const projectJson = await projectJsonFile.async("text");
  const projectData = JSON.parse(projectJson);

  // 2. Load manifest
  const manifestFile = zip.file("manifest.json");
  if (!manifestFile) {
    throw new Error("Invalid complete project file - missing manifest.json");
  }

  const manifestJson = await manifestFile.async("text");
  const manifest = JSON.parse(manifestJson);

  // 3. Load audio file
  const audioFilename = manifest.audioFilename || "audio.wav";
  const audioFile = zip.file(audioFilename);
  if (!audioFile) {
    throw new Error("Invalid complete project file - missing audio file");
  }

  // Detect audio MIME type from extension
  const audioExtension = audioFilename.split('.').pop()?.toLowerCase() || 'wav';
  const audioMimeTypes: Record<string, string> = {
    'mp3': 'audio/mpeg',
    'wav': 'audio/wav',
    'ogg': 'audio/ogg',
    'flac': 'audio/flac',
    'm4a': 'audio/mp4',
    'aac': 'audio/aac',
  };
  const audioMimeType = audioMimeTypes[audioExtension] || 'audio/wav';

  const audioBlob = await audioFile.async("blob");
  const audioFileObj = new File([audioBlob], audioFilename, { type: audioMimeType });

  // 3b. Load SRT file if present
  let srtFileObj: File | undefined;
  if (manifest.srtFilename) {
    const srtFile = zip.file(manifest.srtFilename);
    if (srtFile) {
      const srtBlob = await srtFile.async("blob");
      srtFileObj = new File([srtBlob], manifest.srtFilename, { type: "text/plain" });
      console.log("[importCompleteProject] Restored SRT file");
    }
  }

  // 3c. Load Suno style file if present
  let styleFileObj: File | undefined;
  if (manifest.styleFilename) {
    const styleFile = zip.file(manifest.styleFilename);
    if (styleFile) {
      const styleBlob = await styleFile.async("blob");
      styleFileObj = new File([styleBlob], manifest.styleFilename, { type: "text/plain" });
      console.log("[importCompleteProject] Restored Suno style file");
    }
  }

  // 4. Load QR code images if present in manifest
  let githubQrImage: string | undefined;
  let bitcoinQrImage: string | undefined;

  if (manifest.githubQrFilename) {
    const qrFile = zip.file(manifest.githubQrFilename);
    if (qrFile) {
      const blob = await qrFile.async("blob");
      githubQrImage = createBlobURL(blob, { versionLabel: "qr_github" });
      console.log("[importCompleteProject] Restored GitHub QR image");
    }
  }

  if (manifest.bitcoinQrFilename) {
    const qrFile = zip.file(manifest.bitcoinQrFilename);
    if (qrFile) {
      const blob = await qrFile.async("blob");
      bitcoinQrImage = createBlobURL(blob, { versionLabel: "qr_bitcoin" });
      console.log("[importCompleteProject] Restored Bitcoin QR image");
    }
  }

  // 5. Load all media files and create blob URLs
  const sceneGroups = projectData.sceneGroups?.map((group: any) => {
    const groupManifest = manifest.groups[group.id];
    if (!groupManifest) return group;

    const mediaVersions = groupManifest.mediaVersions.map((versionManifest: any) => {
      // Get the file from ZIP
      const mediaFile = zip.file(`media/${versionManifest.filename}`);
      if (!mediaFile) {
        console.warn(`Media file not found: media/${versionManifest.filename}`);
        return null;
      }

      // We'll need to create blob URLs asynchronously, so we'll do this in a second pass
      return {
        ...versionManifest,
        zipFile: mediaFile,
      };
    }).filter((v: any) => v !== null);

    return {
      ...group, // Preserves displayMode, kenBurnsPreset, coverVerticalPosition, videoStartOffset
      mediaVersions,
      activeMediaId: groupManifest.activeMediaId,
    };
  });

  // 5. Create blob URLs for all media (async operation)
  if (sceneGroups) {
    for (const group of sceneGroups) {
      // Revoke any existing blob URLs for this group before creating new ones
      revokeGroupBlobURLs(group.id);

      if (group.mediaVersions) {
        for (const version of group.mediaVersions) {
          if (version.zipFile) {
            const blob = await version.zipFile.async("blob");
            // Create and register blob URL with metadata for tracking
            version.path = createBlobURL(blob, { groupId: group.id, versionLabel: version.label });
            delete version.zipFile; // Clean up

            // Use saved FPS and duration from manifest, or detect if not present
            if (version.type === 'video') {
              const hadSavedFps = !!version.fps;
              const hadSavedDuration = !!version.duration;

              try {
                const [detectedFPS, detectedDuration] = await Promise.all([
                  !version.fps ? detectVideoFPS(version.path) : Promise.resolve(version.fps),
                  !version.duration ? detectVideoDuration(version.path) : Promise.resolve(version.duration),
                ]);
                version.fps = detectedFPS ?? undefined;
                version.duration = detectedDuration ?? undefined;
                console.log(`[importCompleteProject] Video metadata for ${version.label}: FPS=${version.fps || 'default'}${hadSavedFps ? ' (restored)' : ' (detected)'}, Duration=${version.duration || 'unknown'}s${hadSavedDuration ? ' (restored)' : ' (detected)'}`);
              } catch (error) {
                console.warn(`[importCompleteProject] Failed to detect video metadata for ${version.label}:`, error);
              }
            }

            // Set imagePath to active media
            if (version.id === group.activeMediaId) {
              group.imagePath = version.path;
            }
          }
        }
      }
    }
  }

  // 6. Restore outroConfig with QR images
  const restoredOutroConfig = projectData.outroConfig ? {
    ...projectData.outroConfig,
    githubQrImage,
    bitcoinQrImage,
  } : undefined;

  // Sort groups by start time for consistent chronological order
  const sortedSceneGroups = sceneGroups?.sort((a: any, b: any) => a.start - b.start);

  return {
    project: {
      ...projectData,
      sceneGroups: sortedSceneGroups,
      outroConfig: restoredOutroConfig,
      songInfoConfig: projectData.songInfoConfig, // Restore song info config (no binary files to handle)
    },
    audioFile: audioFileObj,
    srtFile: srtFileObj,
    sunoStyleFile: styleFileObj,
  };
}
