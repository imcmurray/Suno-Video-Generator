import React, { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { isValidBlobURL } from "@/lib/blob-manager";

interface MediaThumbnailProps {
  src?: string;
  /**
   * Best guess at the media type. Blob URLs have no extension, so this comes
   * from the MediaVersions metadata - which can be missing or wrong, hence the
   * fallback below.
   */
  type?: "image" | "video";
  /** Box size, e.g. "w-16 h-9" */
  className?: string;
  /**
   * Load immediately instead of lazily. Use where the thumbnail appears in
   * response to an action (a hover preview), so it isn't briefly blank.
   */
  priority?: boolean;
}

type Attempt = "primary" | "fallback" | "failed";

const logged = new Set<string>();
const logFailureOnce = (src: string) => {
  if (logged.has(src)) return;
  logged.add(src);
  console.warn(
    "[MediaThumbnail] Could not load media as either an image or a video:",
    src.slice(0, 80),
    isValidBlobURL(src) ? "(blob URL is still registered)" : "(blob URL is not registered - likely revoked)"
  );
};

/**
 * Small preview of a scene's media.
 *
 * Renders videos in a <video> tag - an <img> pointed at an mp4 fails and the
 * browser paints the alt text inside the box instead. When the declared type
 * turns out to be wrong, the other element is tried before giving up, so a
 * missing or stale `type` never costs the user their preview.
 *
 * Deliberately decorative (empty alt): every caller names the scene next to
 * this, and an empty alt means a failed load can never spill clipped text.
 */
export const MediaThumbnail: React.FC<MediaThumbnailProps> = ({
  src,
  type,
  className,
  priority = false,
}) => {
  const [attempt, setAttempt] = useState<Attempt>("primary");

  // A new source deserves a fresh attempt
  useEffect(() => setAttempt("primary"), [src]);

  const box = cn("relative shrink-0 overflow-hidden rounded border bg-muted", className);

  if (!src || attempt === "failed") {
    const revoked = !!src && src.startsWith("blob:") && !isValidBlobURL(src);
    return (
      <div
        className={box}
        title={
          !src
            ? undefined
            : revoked
              ? "This media is no longer in memory - regenerate or re-import it"
              : "Media could not be loaded"
        }
      >
        <div className="flex h-full w-full items-center justify-center text-muted-foreground">
          <ImageOff className="h-4 w-4" />
        </div>
      </div>
    );
  }

  const guessedVideo = type ? type === "video" : /\.(mp4|mov|webm)(\?|$)/i.test(src);
  // Second attempt flips the guess: the metadata was wrong about this one
  const renderVideo = attempt === "primary" ? guessedVideo : !guessedVideo;

  const onError = () => {
    if (attempt === "primary") {
      setAttempt("fallback");
      return;
    }
    logFailureOnce(src);
    setAttempt("failed");
  };

  return (
    <div className={box}>
      {renderVideo ? (
        <video
          key={`video-${attempt}`}
          src={src}
          className="h-full w-full object-cover"
          muted
          playsInline
          preload="metadata"
          onError={onError}
        />
      ) : (
        <img
          key={`img-${attempt}`}
          src={src}
          alt=""
          loading={priority ? "eager" : "lazy"}
          className="h-full w-full object-cover"
          onError={onError}
        />
      )}
    </div>
  );
};
