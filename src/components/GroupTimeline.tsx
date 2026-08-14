import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PlayerRef } from "@remotion/player";
import { Link2, Music, ImageOff, ZoomIn, ZoomOut } from "lucide-react";
import { MediaThumbnail } from "./MediaThumbnail";
import { Button } from "./ui/button";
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
  /** Full video length, so the strip covers exactly what the player plays */
  totalDuration: number;
  fps: number;
  playerRef: React.RefObject<PlayerRef>;
}

const ZOOM_LEVELS = [1, 2, 4, 8, 16];
const STRIP_HEIGHT = 56;

/** Cell widths in pixels below which a detail stops being readable. */
const SHOW_MEDIA_PX = 6;
const SHOW_GLYPH_PX = 26;
const SHOW_NUMBER_PX = 34;

/**
 * Filmstrip scrubber for the preview.
 *
 * Cells are placed by their real start time - not packed end to end - so the
 * strip shares one coordinate system with the playhead. Packing them would
 * drift: a song whose first lyric lands at 0:08, or any gap between scenes,
 * shifts every later cell away from the moment it actually plays. Gaps now
 * show as gaps, which is also useful - dead air is visible.
 *
 * Click a cell to jump to that scene, click empty space to jump to that
 * moment, and zoom in when scenes get too thin to tell apart.
 */
export const GroupTimeline: React.FC<GroupTimelineProps> = ({
  segments,
  totalDuration,
  fps,
  playerRef,
}) => {
  const [currentTime, setCurrentTime] = useState(0);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const lastReportedFrame = useRef(0);

  // Track the viewport so cell sizes can be reasoned about in pixels
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;

    const measure = () => setViewportWidth(element.clientWidth);
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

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
      const clamped = Math.max(0, Math.min(seconds, totalDuration));
      playerRef.current?.seekTo(Math.round(clamped * fps));
    },
    [playerRef, fps, totalDuration]
  );

  const stripWidth = viewportWidth * zoom;
  const pxPerSecond = totalDuration > 0 ? stripWidth / totalDuration : 0;
  const playheadX = currentTime * pxPerSecond;

  // Keep the playhead in view while zoomed in
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || zoom === 1) return;

    const margin = 48;
    if (playheadX < element.scrollLeft + margin) {
      element.scrollTo({ left: Math.max(0, playheadX - margin), behavior: "smooth" });
    } else if (playheadX > element.scrollLeft + element.clientWidth - margin) {
      element.scrollTo({
        left: Math.max(0, playheadX - element.clientWidth / 2),
        behavior: "smooth",
      });
    }
  }, [playheadX, zoom]);

  const hovered = useMemo(
    () => segments.find((segment) => segment.id === hoveredId),
    [segments, hoveredId]
  );

  const activeSegment = segments.find(
    (segment) => currentTime >= segment.start && currentTime < segment.end
  );

  const sceneCount = segments.filter((segment) => segment.kind !== "outro").length;
  const zoomIndex = Math.max(ZOOM_LEVELS.indexOf(zoom), 0);

  /** Position the peek over the hovered cell, in viewport coordinates. */
  const peekLeftPercent = hovered && viewportWidth > 0
    ? Math.min(
        Math.max(
          (((hovered.start + hovered.duration / 2) * pxPerSecond - scrollLeft) / viewportWidth) * 100,
          12
        ),
        88
      )
    : 0;

  /** Clicking empty strip space seeks to that exact moment. */
  const handleStripClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || pxPerSecond === 0) return;

    const bounds = event.currentTarget.getBoundingClientRect();
    seekTo((event.clientX - bounds.left) / pxPerSecond);
  };

  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between gap-4">
        <p className="text-sm font-medium">Timeline</p>

        <div className="flex items-center gap-1">
          <span className="mr-2 hidden text-xs text-muted-foreground sm:inline">
            Click to jump
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setZoom(ZOOM_LEVELS[Math.max(zoomIndex - 1, 0)])}
            disabled={zoomIndex <= 0}
            aria-label="Zoom out"
            title="Zoom out"
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="w-8 text-center text-xs tabular-nums text-muted-foreground">
            {zoom}×
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => setZoom(ZOOM_LEVELS[Math.min(zoomIndex + 1, ZOOM_LEVELS.length - 1)])}
            disabled={zoomIndex >= ZOOM_LEVELS.length - 1}
            aria-label="Zoom in"
            title="Zoom in"
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="relative">
        {/* Hover peek - cells are too small to read on their own */}
        {hovered && (
          <div
            className="pointer-events-none absolute bottom-full z-20 mb-2 w-56"
            style={{ left: `${peekLeftPercent}%`, transform: "translateX(-50%)" }}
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

        <div
          ref={scrollRef}
          onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
          className={cn(
            "relative rounded-md border bg-muted",
            zoom > 1 ? "overflow-x-auto" : "overflow-hidden"
          )}
        >
          <div
            className="relative cursor-pointer"
            style={{ width: stripWidth || "100%", height: STRIP_HEIGHT }}
            onClick={handleStripClick}
            onMouseLeave={() => setHoveredId(null)}
          >
            {segments.map((segment) => {
              const left = segment.start * pxPerSecond;
              const width = Math.max(segment.duration * pxPerSecond, 2);
              const isActive = activeSegment?.id === segment.id;

              return (
                <button
                  key={segment.id}
                  type="button"
                  onClick={() => seekTo(segment.start)}
                  onMouseEnter={() => setHoveredId(segment.id)}
                  onFocus={() => setHoveredId(segment.id)}
                  title={`${
                    segment.kind === "outro" ? "Outro" : `Scene ${segment.index}`
                  } · ${formatClock(segment.start)}`}
                  aria-label={`Jump to ${
                    segment.kind === "outro" ? "the outro" : `scene ${segment.index}`
                  } at ${formatClock(segment.start)}`}
                  className={cn(
                    "absolute top-0 overflow-hidden bg-background/40",
                    "transition-[filter,opacity] duration-150 motion-reduce:transition-none",
                    "focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isActive ? "brightness-110" : "opacity-80 hover:opacity-100"
                  )}
                  style={{ left, width, height: STRIP_HEIGHT }}
                >
                  {segment.kind === "outro" ? (
                    <div className="flex h-full w-full items-center justify-center bg-[repeating-linear-gradient(45deg,hsl(var(--muted-foreground)/0.18)_0_6px,transparent_6px_12px)]">
                      {width > 60 && (
                        <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          Outro
                        </span>
                      )}
                    </div>
                  ) : segment.src && width >= SHOW_MEDIA_PX ? (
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
                      {width >= SHOW_GLYPH_PX && (
                        <ImageOff className="h-3.5 w-3.5 text-amber-500" />
                      )}
                    </div>
                  )}

                  {/* Corner markers, only where there is room to read them */}
                  {segment.kind !== "outro" && width >= SHOW_NUMBER_PX && (
                    <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] font-medium leading-tight text-white">
                      {segment.index}
                    </span>
                  )}
                  {segment.reused && width >= SHOW_GLYPH_PX && (
                    <Link2 className="absolute right-1 top-1 h-3 w-3 text-white/90 drop-shadow" />
                  )}
                  {segment.kind === "instrumental" && width >= SHOW_GLYPH_PX && (
                    <Music className="absolute bottom-1 right-1 h-3 w-3 text-white/90 drop-shadow" />
                  )}

                  {/* Active scene keeps a solid top edge - legible over dark media */}
                  <span
                    className={cn(
                      "pointer-events-none absolute inset-x-0 top-0 h-[3px]",
                      isActive ? "bg-primary" : "bg-transparent"
                    )}
                  />
                </button>
              );
            })}

            {/* Playhead */}
            <div
              className="pointer-events-none absolute inset-y-0 z-10 w-px bg-primary shadow-[0_0_6px_hsl(var(--primary))]"
              style={{ left: playheadX }}
            >
              <span className="absolute -left-1 top-0 h-1.5 w-2.5 rounded-b-sm bg-primary" />
            </div>
          </div>
        </div>
      </div>

      <div className="mt-1.5 flex items-baseline justify-between gap-2 text-xs tabular-nums text-muted-foreground">
        <span className="font-medium text-foreground">{formatClock(currentTime)}</span>
        <span className="truncate">
          {activeSegment
            ? activeSegment.kind === "outro"
              ? "Outro"
              : `Scene ${activeSegment.index} of ${sceneCount}`
            : "Between scenes"}
        </span>
        <span>{formatClock(totalDuration)}</span>
      </div>
    </div>
  );
};
