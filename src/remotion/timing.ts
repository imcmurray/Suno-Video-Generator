/**
 * Shared timing math for the composition.
 *
 * The web Player and the server-side render must agree on every number here,
 * otherwise the preview and the exported file drift apart.
 */
import { VideoCompositionProps } from "../types";

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

/** Crossfade overlap between scenes, in seconds. */
export const TRANSITION_SECONDS = 0.5;

/**
 * End time of the last scene, in seconds.
 * Groups/scenes aren't guaranteed to be in chronological order, so this takes
 * the latest end time rather than trusting the last array entry.
 */
export const getContentEndSeconds = (props: VideoCompositionProps): number => {
  const groups = props.useGrouping ? props.sceneGroups : undefined;

  if (groups && groups.length > 0) {
    return Math.max(...groups.map((g) => g.end));
  }
  if (props.scenes.length > 0) {
    return Math.max(...props.scenes.map((s) => s.end));
  }
  return 0;
};

/** Frame at which the outro starts (after the last scene has faded out). */
export const getOutroStartSeconds = (props: VideoCompositionProps): number =>
  getContentEndSeconds(props) + TRANSITION_SECONDS;

export const calculateVideoDurationInSeconds = (props: VideoCompositionProps): number => {
  const contentEnd = getContentEndSeconds(props);

  if (contentEnd <= 0) {
    return 60; // Nothing to render yet - keep a usable preview length
  }

  // Let the last scene finish fading out
  let duration = contentEnd + TRANSITION_SECONDS;

  if (props.outroConfig?.enabled) {
    duration += props.outroConfig.duration;
  }

  return duration;
};

export const calculateVideoDurationInFrames = (props: VideoCompositionProps): number =>
  Math.max(1, Math.floor(calculateVideoDurationInSeconds(props) * FPS));
