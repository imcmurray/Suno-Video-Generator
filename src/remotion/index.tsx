import React from "react";
import { Composition, registerRoot } from "remotion";
import { VideoComposition } from "./VideoComposition";
import { VideoCompositionProps } from "../types";
import { calculateVideoDurationInFrames, FPS, HEIGHT, WIDTH } from "./timing";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="MusicVideo"
      component={VideoComposition}
      durationInFrames={FPS * 300} // Placeholder; calculateMetadata computes the real length
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
      defaultProps={{
        scenes: [],
        audioPath: null,
      } as VideoCompositionProps}
      calculateMetadata={({ props }) => ({
        durationInFrames: calculateVideoDurationInFrames(props),
        fps: FPS,
        width: WIDTH,
        height: HEIGHT,
      })}
    />
  );
};

registerRoot(RemotionRoot);
