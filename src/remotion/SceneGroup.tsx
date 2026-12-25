import React from "react";
import { AbsoluteFill, Img, OffthreadVideo, Loop, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { SceneGroupProps, SceneGroup as SceneGroupType } from "../types";
import { isStructuralMarker } from "../lib/scene-grouper";

// Helper to determine media type from MediaVersions array (works with blob URLs)
const getMediaType = (sceneGroup: SceneGroupType): 'image' | 'video' => {
  if (!sceneGroup.imagePath) return 'image';

  // Check MediaVersions array for the media type
  const version = sceneGroup.mediaVersions?.find(v => v.path === sceneGroup.imagePath);
  if (version) {
    return version.type;
  }

  // Fallback: check file extension for backwards compatibility
  if (/\.(mp4|mov|webm)$/i.test(sceneGroup.imagePath)) {
    return 'video';
  }

  return 'image';
};

// Ken Burns configuration per preset.
// Pans need enough scale headroom to cover the translation, otherwise the
// image edge slides into frame and shows black bars.
const getKenBurnsConfig = (preset?: string) => {
  switch (preset) {
    case 'static':
      return { startScale: 1, endScale: 1, translateX: 0, translateY: 0 };
    case 'zoom-in':
      return { startScale: 1, endScale: 1.15, translateX: 0, translateY: 0 };
    case 'zoom-out':
      return { startScale: 1.15, endScale: 1, translateX: 0, translateY: 0 };
    case 'pan-left':
      return { startScale: 1.15, endScale: 1.15, translateX: -80, translateY: 0 };
    case 'pan-right':
      return { startScale: 1.15, endScale: 1.15, translateX: 80, translateY: 0 };
    case 'pan-up':
      return { startScale: 1.15, endScale: 1.15, translateX: 0, translateY: -60 };
    case 'pan-down':
      return { startScale: 1.15, endScale: 1.15, translateX: 0, translateY: 60 };
    default:
      // Default to zoom-in for backwards compatibility
      return { startScale: 1, endScale: 1.15, translateX: 0, translateY: 0 };
  }
};

// Helper to validate media paths and prevent invalid URL loading
const isValidMediaPath = (path: string | undefined): path is string => {
  // Check for undefined, null, empty
  if (!path || path.trim() === '') return false;

  // Check for literal invalid strings
  if (path === 'undefined' || path === 'null') return false;

  // Check minimum length (blob URLs are long)
  if (path.length < 5) return false;

  // For blob URLs, validate format
  if (path.startsWith('blob:')) {
    try {
      const url = new URL(path);
      return url.protocol === 'blob:';
    } catch {
      return false;
    }
  }

  // For http URLs, validate format
  if (path.startsWith('http')) {
    try {
      new URL(path);
      return true;
    } catch {
      return false;
    }
  }

  // Default to true for other paths (file paths, etc.)
  return true;
};

interface MediaLayerProps {
  src: string;
  isVideo: boolean;
  style: React.CSSProperties;
  onError: () => void;
  /** Video playback options - ignored for images */
  video: {
    playbackRate: number;
    /** Frame to start the source video from (Remotion counts in frames, not seconds) */
    trimBefore: number;
    shouldLoop: boolean;
    loopDurationInFrames: number;
  };
}

/**
 * One image or video layer. Videos are wrapped in <Loop> only when the scene
 * outlasts the clip, so short clips fill the whole group.
 */
const MediaLayer: React.FC<MediaLayerProps> = ({ src, isVideo, style, video, onError }) => {
  if (!isVideo) {
    // Without onError, Remotion retries and then cancels the render
    return <Img src={src} style={style} onError={onError} />;
  }

  const element = (
    <OffthreadVideo
      src={src}
      muted
      playbackRate={video.playbackRate}
      trimBefore={video.trimBefore}
      delayRenderTimeoutInMilliseconds={60000}
      style={style}
      onError={onError}
    />
  );

  return video.shouldLoop ? (
    <Loop durationInFrames={video.loopDurationInFrames}>{element}</Loop>
  ) : (
    element
  );
};

export const SceneGroup: React.FC<SceneGroupProps> = ({
  sceneGroup,
  lyricLines,
  durationInFrames,
  mediaType,
}) => {
  // Media that will not decode: keep the composition alive and show the
  // placeholder instead of letting Remotion cancel the whole render
  const [mediaFailed, setMediaFailed] = React.useState(false);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Crossfade transition duration (0.5 seconds)
  const transitionDuration = Math.round(fps * 0.5);

  // Fade in at the start
  const fadeIn = interpolate(
    frame,
    [0, transitionDuration],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }
  );

  // Fade out at the end
  const fadeOut = interpolate(
    frame,
    [durationInFrames - transitionDuration, durationInFrames],
    [1, 0],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }
  );

  // Combine fade in and fade out
  const opacity = Math.min(fadeIn, fadeOut);

  // Ken Burns effect: configurable animation based on preset
  const kenBurnsConfig = getKenBurnsConfig(sceneGroup.kenBurnsPreset);
  const scale = interpolate(
    frame,
    [0, durationInFrames],
    [kenBurnsConfig.startScale, kenBurnsConfig.endScale],
    { extrapolateRight: "clamp" }
  );

  const translateX = interpolate(
    frame,
    [0, durationInFrames],
    [0, kenBurnsConfig.translateX],
    { extrapolateRight: "clamp" }
  );

  const translateY = interpolate(
    frame,
    [0, durationInFrames],
    [0, kenBurnsConfig.translateY],
    { extrapolateRight: "clamp" }
  );

  // The composition resolves this (it can see the group a reused scene copies
  // from); fall back to local detection for legacy callers
  const isVideo = (mediaType ?? getMediaType(sceneGroup)) === 'video';

  // Get the active media version for video metadata
  const activeVersion = isVideo && sceneGroup.activeMediaId && sceneGroup.mediaVersions
    ? sceneGroup.mediaVersions.find(v => v.id === sceneGroup.activeMediaId)
    : null;

  // Normalize source frame rate to the composition frame rate
  const playbackRate = activeVersion?.fps ? activeVersion.fps / fps : 1;

  // Actual video duration from MediaVersion, or the Grok default of 6 seconds
  const videoDurationSeconds = activeVersion?.duration || 6;
  const startOffsetSeconds = sceneGroup.videoStartOffset || 0;
  // videoStartOffset is stored in seconds; Remotion trims in frames
  const trimBefore = Math.max(0, Math.round(startOffsetSeconds * fps));
  const usableDurationSeconds = Math.max(0.1, videoDurationSeconds - startOffsetSeconds);
  const loopDurationInFrames = Math.max(1, Math.ceil(usableDurationSeconds * fps));

  // Loop only when the scene outlasts the remaining video
  const shouldLoop = sceneGroup.duration > usableDurationSeconds;

  const videoOptions = {
    playbackRate,
    trimBefore,
    shouldLoop,
    loopDurationInFrames,
  };

  // Calculate current time and find active lyric line
  const currentTime = sceneGroup.start + (frame / fps);
  const activeLyricLine = lyricLines.find(
    (line) =>
      !isStructuralMarker(line.lyric ?? "") &&
      currentTime >= line.start &&
      currentTime < line.end
  );

  // Per-line fade so lyrics don't pop in/out (CSS animations don't run in renders)
  const lyricOpacity = activeLyricLine
    ? interpolate(
        currentTime,
        [
          activeLyricLine.start,
          activeLyricLine.start + 0.2,
          activeLyricLine.end - 0.2,
          activeLyricLine.end,
        ],
        [0, 1, 1, 0],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
      )
    : 0;

  const handleMediaError = React.useCallback(() => {
    console.warn(
      `[SceneGroup] Media for scene ${sceneGroup.id.slice(0, 8)} could not be decoded:`,
      sceneGroup.imagePath?.slice(0, 60)
    );
    setMediaFailed(true);
  }, [sceneGroup.id, sceneGroup.imagePath]);

  const transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
  const isContainBlur = sceneGroup.displayMode === 'contain-blur';

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "black",
        justifyContent: "center",
        alignItems: "center",
        opacity,
      }}
    >
      {isValidMediaPath(sceneGroup.imagePath) && !mediaFailed ? (
        <>
          {isContainBlur ? (
            <>
              {/* Blurred background fills the frame behind the contained media */}
              <MediaLayer
                src={sceneGroup.imagePath}
                isVideo={isVideo}
                video={videoOptions}
                onError={handleMediaError}
                style={{
                  position: "absolute",
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  filter: "blur(40px)",
                  opacity: 0.6,
                  transform: "scale(1.2)", // Prevent blur edge artifacts
                }}
              />
              {/* Main content layer (contained) */}
              <MediaLayer
                src={sceneGroup.imagePath}
                isVideo={isVideo}
                video={videoOptions}
                onError={handleMediaError}
                style={{
                  position: "relative",
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  transform,
                }}
              />
            </>
          ) : (
            /* Cover or contain mode (single layer) */
            <MediaLayer
              src={sceneGroup.imagePath}
              isVideo={isVideo}
              video={videoOptions}
              onError={handleMediaError}
              style={{
                width: "100%",
                height: "100%",
                objectFit: sceneGroup.displayMode === 'contain' ? 'contain' : 'cover',
                objectPosition: sceneGroup.displayMode === 'cover'
                  ? `center ${sceneGroup.coverVerticalPosition ?? 50}%`
                  : 'center',
                transform,
              }}
            />
          )}

          {/* Lyric text overlay (karaoke style) - skip for instrumental groups */}
          {activeLyricLine && !sceneGroup.isInstrumental && (
            <div
              style={{
                position: "absolute",
                bottom: "10%",
                left: 0,
                right: 0,
                textAlign: "center",
                color: "white",
                fontSize: 48,
                fontWeight: "bold",
                fontFamily: "system-ui, -apple-system, sans-serif",
                textShadow: "2px 2px 4px rgba(0,0,0,0.8)",
                padding: "0 8%",
                opacity: lyricOpacity,
              }}
            >
              {activeLyricLine.lyricCleaned}
            </div>
          )}
        </>
      ) : (
        // Placeholder for groups without media yet
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            backgroundColor: "#1a1a1a",
            color: "white",
            padding: "40px",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "24px", marginBottom: "20px" }}>
            {mediaFailed
              ? "Media could not be loaded"
              : sceneGroup.combinedLyrics
                ? "Scene without media"
                : `Scene Group ${sceneGroup.id}`}
          </div>
          <div style={{ fontSize: "18px", marginBottom: "10px", opacity: 0.8 }}>
            {sceneGroup.combinedLyrics}
          </div>
          <div
            style={{
              fontSize: "14px",
              opacity: 0.5,
              maxWidth: "80%",
              marginTop: "20px",
            }}
          >
            {sceneGroup.prompt}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};
