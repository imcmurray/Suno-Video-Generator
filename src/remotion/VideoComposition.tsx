import { AbsoluteFill, Audio, Sequence, useVideoConfig } from "remotion";
import { OutroMediaItem, SceneGroup as SceneGroupType, VideoCompositionProps } from "../types";
import { Scene } from "./Scene";
import { SceneGroup } from "./SceneGroup";
import { Outro } from "./Outro";
import { SongInfoOverlay } from "./SongInfoOverlay";
import { getOutroStartSeconds, TRANSITION_SECONDS } from "./timing";
import { resolveGroupMediaType } from "../lib/media-utils";

export const VideoComposition = ({
  scenes,
  audioPath,
  sceneGroups,
  lyricLines,
  useGrouping,
  outroConfig,
  songInfoConfig,
  sunoStyleText,
}: VideoCompositionProps) => {
  const { fps } = useVideoConfig();

  // Sort scene groups by start time to ensure correct ordering
  // This is critical for determining the chronologically last group for outro timing
  const sortedSceneGroups = sceneGroups
    ? [...sceneGroups].sort((a, b) => a.start - b.start)
    : undefined;

  // Convert seconds to frames
  const secondsToFrames = (seconds: number) => Math.floor(seconds * fps);

  const resolveMediaType = (group: SceneGroupType) =>
    resolveGroupMediaType(group, sortedSceneGroups);

  // Transition duration for crossfades
  const transitionDurationSeconds = TRANSITION_SECONDS;
  const transitionDurationFrames = secondsToFrames(transitionDurationSeconds);

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {/* Audio track - Audio component works in both Player preview and final render */}
      {audioPath && <Audio src={audioPath} volume={1} />}

      {/* Render scenes or scene groups based on mode */}
      {useGrouping && sortedSceneGroups && lyricLines ? (
        // Render scene groups with time-synchronized lyrics
        sortedSceneGroups.map((group, index) => {
          const isFirstGroup = index === 0;

          // Filter lyric lines that belong to this group
          const groupLines = lyricLines.filter((line) =>
            group.lyricLineIds.includes(line.id)
          );

          // Calculate start frame with overlap (start earlier except for first group)
          const startFrame = isFirstGroup
            ? secondsToFrames(group.start)
            : secondsToFrames(group.start - transitionDurationSeconds);

          // Calculate duration with extended transitions
          let durationInFrames = secondsToFrames(group.duration);

          // Extend duration at the start (overlap with previous group)
          if (!isFirstGroup) {
            durationInFrames += transitionDurationFrames;
          }

          // Extend duration at the end (overlap with next group, or fade-out time for last group)
          // Last group also needs this extension so it can properly fade out before outro
          durationInFrames += transitionDurationFrames;

          return (
            <Sequence
              key={group.id}
              from={startFrame}
              durationInFrames={durationInFrames}
            >
              <SceneGroup
                sceneGroup={group}
                lyricLines={groupLines}
                startFrame={startFrame}
                durationInFrames={durationInFrames}
                mediaType={resolveMediaType(group)}
              />
            </Sequence>
          );
        })
      ) : (
        // Legacy mode: Render individual scenes
        scenes.map((scene, index) => {
          const isFirstScene = index === 0;

          // Calculate start frame with overlap (start earlier except for first scene)
          const startFrame = isFirstScene
            ? secondsToFrames(scene.start)
            : secondsToFrames(scene.start - transitionDurationSeconds);

          // Calculate duration with extended transitions
          let durationInFrames = secondsToFrames(scene.duration);

          // Extend duration at the start (overlap with previous scene)
          if (!isFirstScene) {
            durationInFrames += transitionDurationFrames;
          }

          // Extend duration at the end (overlap with next scene, or fade-out time for last scene)
          // Last scene also needs this extension so it can properly fade out before outro
          durationInFrames += transitionDurationFrames;

          return (
            <Sequence
              key={scene.sequence}
              from={startFrame}
              durationInFrames={durationInFrames}
            >
              <Scene
                scene={scene}
                startFrame={startFrame}
                durationInFrames={durationInFrames}
              />
            </Sequence>
          );
        })
      )}

      {/* Outro/Credits Sequence */}
      {outroConfig?.enabled && (() => {
        // Start the outro once the last scene has faded out (shared with
        // calculateMetadata so the composition is long enough to hold it)
        const outroStartFrame = secondsToFrames(
          getOutroStartSeconds({ scenes, audioPath, sceneGroups, useGrouping, outroConfig })
        );
        const outroDurationFrames = secondsToFrames(outroConfig.duration);

        // Collect unique media from scene groups (excluding reused groups).
        // Videos are preferred for the showcase grid; if the project is
        // images-only, show the images so the outro is never an empty grid.
        const videoItems: OutroMediaItem[] = [];
        const imageItems: OutroMediaItem[] = [];
        const seenPaths = new Set<string>();

        if (sortedSceneGroups) {
          for (const group of sortedSceneGroups) {
            if (group.imagePath && !group.isReusedGroup && !seenPaths.has(group.imagePath)) {
              // Determine media type from mediaVersions
              const mediaType = resolveMediaType(group) || 'image';
              const activeVersion = group.mediaVersions?.find(v => v.id === group.activeMediaId);

              seenPaths.add(group.imagePath);
              (mediaType === 'video' ? videoItems : imageItems).push({
                path: group.imagePath,
                type: mediaType,
                duration: activeVersion?.duration,
              });
            }
          }
        }

        const mediaItems = videoItems.length > 0 ? videoItems : imageItems;

        return (
          <Sequence
            key="outro"
            from={outroStartFrame}
            durationInFrames={outroDurationFrames}
          >
            <Outro
              mediaItems={mediaItems}
              duration={outroConfig.duration}
              appName={outroConfig.appName}
              githubUrl={outroConfig.githubUrl}
              aiCredits={outroConfig.aiCredits}
              githubQrImage={outroConfig.githubQrImage}
              bitcoinQrImage={outroConfig.bitcoinQrImage}
            />
          </Sequence>
        );
      })()}

      {/* Song Info Overlay - renders on top of everything at the start */}
      {songInfoConfig?.enabled && (songInfoConfig.songTitle || songInfoConfig.artistName) && (
        <Sequence
          key="song-info"
          from={0}
          durationInFrames={secondsToFrames(songInfoConfig.displayDuration)}
        >
          <SongInfoOverlay
            songTitle={songInfoConfig.songTitle}
            artistName={songInfoConfig.artistName}
            showStyle={songInfoConfig.showStyle}
            style={songInfoConfig.style || sunoStyleText || ''}
            displayDuration={songInfoConfig.displayDuration}
          />
        </Sequence>
      )}
    </AbsoluteFill>
  );
};
