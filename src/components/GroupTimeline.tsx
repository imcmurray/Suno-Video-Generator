import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PlayerRef } from "@remotion/player";
import { Link2, Music, ImageOff } from "lucide-react";
import { MediaThumbnail } from "./MediaThumbnail";
import { cn, formatClock } from "../lib/utils";

export interface TimelineSegment {
  id: string;
  /** 1-based number shown to the user */
  index: number;
  start: number;
  end: number;
  duration: number;
  /** Lyric line(s), or a description for non-lyric segments */
  label: string;
  src?: string;
  mediaType?: "image" | "video";
  kind: "scene" | "instrumental" | "outro";
  /** Shares another scene's media */
  reused?: boolean;
}

interface GroupTimelineProps {
  segments: TimelineSegment[];
  /** Full video length, so segment widths stay honest even with gaps */
  totalDuration: number;
  fps: number;
  playerRef: React.RefObject<PlayerRef>;
}

/** Below this width a cell can't show anything useful, so it stays a plain block. */
const MIN_WIDTH_FOR_MEDIA_PERCENT = 1.2;

/**
 * Filmstrip scrubber for the preview.
 *
 * Each cell is one scene, as wide as it is long, filled with the media that
 * will actually appear there - so the strip reads as the shape of the video:
 * where the long shots are, which scenes still have no image, where the outro
 * starts. Click a cell to jump the preview to it; hover to see it up close.
 */
export const GroupTimeline: React.FC<GroupTimelineProps> = ({
  segments,
  totalDuration,
  fps,
  playerRef,
}) => {
  const [currentTime, setCurrentTime] = useState(0);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const lastReportedFrame = useRef(0);

  // Follow the playhead. Subscribing here rather than in the parent keeps
  // these updates from re-rendering the Player on every frame.
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const onFrame = (e: { detail: { frame: number } }) => {
      // ~10 updates a second is enough for a strip this size
      if (Math.abs(e.detail.frame - lastReportedFrame.current) < fps / 10) return;
      lastReportedFrame.current = e.detail.frame;
      setCurrentTime(e.detail.frame / fps);
    };

    const onSeek = (e: { detail: { frame: number } }) => {
      lastReportedFrame.current = e.detail.frame;
      setCurrentTime(e.detail.frame / fps);
    };

    player.addEventListener("frameupdate", onFrame as any);
    player.addEventListener("seeked", onSeek as any);

    return () => {
      player.removeEventListener("frameupdate", onFrame as any);
      player.removeEventListener("seeked", onSeek as any);
    };
  }, [playerRef, fps]);

  const seekTo = useCallback(
    (seconds: number) => {
      playerRef.current?.seekTo(Math.round(seconds * fps));
    },
    [playerRef, fps]
  );

  const hovered = useMemo(
    () => segments.find((segment) => segment.id === hoveredId),
    [segments, hoveredId]
  );

  const activeSegment = segments.find(
    (segment) => currentTime >= segment.start && currentTime < segment.end
  );

  const playheadPercent = totalDuration > 0 ? (currentTime / totalDuration) * 100 : 0;
  const peekPercent = hovered
    ? ((hovered.start + hovered.duration / 2) / totalDuration) * 100
    : 0;

  return (
    <div className="mt-4">
      <div className="mb-2 flex items-baseline justify-between">
        <p className="text-sm font-medium">Timeline</p>
        <p className="text-xs text-muted-foreground">
          Click a scene to jump there
        </p>
      </div>

      <div className="relative">
        {/* Hover peek - the strip cells are too small to read on their own */}
        {hovered && (
          <div
            className="pointer-events-none absolute bottom-full z-20 mb-2 w-56"
            style={{
              left: `${Math.min(Math.max(peekPercent, 12), 88)}%`,
              transform: "translateX(-50%)",
            }}
          >
            <div className="overflow-hidden rounded-lg border bg-popover shadow-lg">
              <MediaThumbnail
                src={hovered.src}
                type={hovered.mediaType}
                priority
                className="h-28 w-full rounded-none border-0"
              />
              <div className="space-y-1 p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    {hovered.kind === "outro" ? "Outro" : `Scene ${hovered.index}`}
                  </span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {formatClock(hovered.start)} · {hovered.duration.toFixed(1)}s
                  </span>
                </div>
                <p className="line-clamp-2 text-xs text-muted-foreground">{hovered.label}</p>
                {hovered.reused && (
                  <p className="flex items-center gap-1 text-xs text-blue-600">
                    <Link2 className="h-3 w-3" />
                    Reuses an earlier scene's media
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* The strip */}
        <div
          className="relative flex h-14 gap-px overflow-hidden rounded-md border bg-muted"
          onMouseLeave={() => setHoveredId(null)}
        >
          {segments.map((segment) => {
            const widthPercent = (segment.duration / totalDuration) * 100;
            const isActive = activeSegment?.id === segment.id;
            const showMedia = widthPercent >= MIN_WIDTH_FOR_MEDIA_PERCENT;

            return (
              <button
                key={segment.id}
                type="button"
                onClick={() => seekTo(segment.start)}
                onMouseEnter={() => setHoveredId(segment.id)}
                onFocus={() => setHoveredId(segment.id)}
                title={`${segment.kind === "outro" ? "Outro" : `Scene ${segment.index}`} · ${formatClock(segment.start)}`}
                aria-label={`Jump to ${segment.kind === "outro" ? "the outro" : `scene ${segment.index}`} at ${formatClock(segment.start)}`}
                className={cn(
                  "group relative h-full min-w-[3px] shrink-0 overflow-hidden bg-background/40",
                  "transition-[filter,opacity] duration-150 motion-reduce:transition-none",
                  "focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive ? "brightness-110" : "opacity-80 hover:opacity-100"
                )}
                style={{ width: `${widthPercent}%` }}
              >
                {segment.kind === "outro" ? (
                  <div className="flex h-full w-full items-center justify-center bg-[repeating-linear-gradient(45deg,hsl(var(--muted-foreground)/0.18)_0_6px,transparent_6px_12px)]">
                    {widthPercent > 6 && (
                      <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        Outro
                      </span>
                    )}
                  </div>
                ) : segment.src && showMedia ? (
                  <MediaThumbnail
                    src={segment.src}
                    type={segment.mediaType}
                    className="h-full w-full rounded-none border-0"
                  />
                ) : segment.src ? (
                  <div className="h-full w-full bg-primary/60" />
                ) : (
                  // No media yet - amber marks the scenes still waiting on work
                  <div className="flex h-full w-full items-center justify-center bg-amber-500/10 bg-[repeating-linear-gradient(45deg,rgb(245_158_11_/_0.35)_0_5px,transparent_5px_10px)]">
                    {widthPercent > 4 && <ImageOff className="h-3.5 w-3.5 text-amber-500" />}
                  </div>
                )}

                {/* Corner markers: only where there is room to read them */}
                {widthPercent > 3 && (
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] font-medium leading-tight text-white opacity-0 transition-opacity group-hover:opacity-100">
                    {segment.kind === "outro" ? "◼" : segment.index}
                  </span>
                )}
                {segment.reused && widthPercent > 2 && (
                  <Link2 className="absolute right-1 top-1 h-3 w-3 text-white/90 drop-shadow" />
                )}
                {segment.kind === "instrumental" && widthPercent > 2 && (
                  <Music className="absolute bottom-1 right-1 h-3 w-3 text-white/90 drop-shadow" />
                )}

                {/* Active scene gets a solid top edge - readable even over dark media */}
                <span
                  className={cn(
                    "absolute inset-x-0 top-0 h-[3px] transition-colors",
                    isActive ? "bg-primary" : "bg-transparent"
                  )}
                />
              </button>
            );
          })}

          {/* Playhead */}
          <div
            className="pointer-events-none absolute inset-y-0 z-10 w-px bg-primary shadow-[0_0_6px_hsl(var(--primary))]"
            style={{ left: `${Math.min(playheadPercent, 100)}%` }}
          >
            <span className="absolute -left-1 top-0 h-1.5 w-2.5 rounded-b-sm bg-primary" />
          </div>
        </div>
      </div>

      <div className="mt-1.5 flex items-baseline justify-between text-xs tabular-nums text-muted-foreground">
        <span className="font-medium text-foreground">{formatClock(currentTime)}</span>
        <span>
          {activeSegment
            ? activeSegment.kind === "outro"
              ? "Outro"
              : `Scene ${activeSegment.index} of ${segments.filter((s) => s.kind !== "outro").length}`
            : ""}
        </span>
        <span>{formatClock(totalDuration)}</span>
      </div>
    </div>
  );
};
