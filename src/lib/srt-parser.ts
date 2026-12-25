/**
 * SRT Parser - Converts SRT subtitle files to structured timing data
 * Handles Suno formatting conventions:
 * - (parentheses) = background vocals - excluded from image prompts
 * - [brackets] = structural markers (Intro, Instrumental, etc.)
 */

import { SceneData, StyleElements, ProjectData } from "../types";

interface SRTSegment {
  start: number; // seconds
  end: number; // seconds
  duration: number; // seconds
  text: string;
}

// Hours (one or more digits), MM, SS, then "," or "." and three millisecond digits
const TIMESTAMP = String.raw`(\d+):(\d{2}):(\d{2})[,.](\d{3})`;
const TIMESTAMP_PATTERN = new RegExp(String.raw`^\s*${TIMESTAMP}\s*$`);
// Any line that looks like it starts a cue, well formed or not
const CUE_LINE_PATTERN = /^\s*\d[\d:.,]*\s*-->/;
// A well-formed timing line; trailing cue settings are ignored
const TIMING_PATTERN = /^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)(?:\s|$)/;

/**
 * Convert SRT timestamp (HH:MM:SS,mmm) to seconds
 */
export function parseTimestamp(timestamp: string): number {
  const match = timestamp.match(TIMESTAMP_PATTERN);
  if (match) {
    const [, h, m, s, ms] = match;
    return (
      parseInt(h) * 3600 +
      parseInt(m) * 60 +
      parseInt(s) +
      parseInt(ms) / 1000
    );
  }
  return 0;
}

/**
 * Parse SRT file content and extract timing + text
 */
export function parseSRT(content: string): SRTSegment[] {
  // Blank lines carry no meaning: cues are delimited by their timing lines.
  // trim() also removes a leading byte-order mark.
  const lines = content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

  const cueLineIndexes = lines.flatMap((line, i) =>
    CUE_LINE_PATTERN.test(line) ? [i] : []
  );

  const segments: SRTSegment[] = [];

  cueLineIndexes.forEach((cueLineIndex, cue) => {
    const nextCueLineIndex = cueLineIndexes[cue + 1];
    const textLines = lines.slice(cueLineIndex + 1, nextCueLineIndex);

    // Before another cue, a trailing number is that cue's sequence number
    if (
      nextCueLineIndex !== undefined &&
      /^\d+$/.test(textLines[textLines.length - 1] ?? "")
    ) {
      textLines.pop();
    }
    if (textLines.length === 0) return;

    // A malformed timing line drops the whole cue, text included
    const match = lines[cueLineIndex].match(TIMING_PATTERN);
    if (!match) return;
    const [, startTs, endTs] = match;
    if (!TIMESTAMP_PATTERN.test(startTs) || !TIMESTAMP_PATTERN.test(endTs)) {
      return;
    }

    const start = parseTimestamp(startTs);
    const end = parseTimestamp(endTs);

    segments.push({
      start,
      end,
      duration: end - start,
      text: textLines.join(" "),
    });
  });

  // An end before its start would give a negative frame count
  segments.forEach((segment, i) => {
    if (segment.end < segment.start) {
      const nextStart = segments[i + 1]?.start ?? segment.start;
      segment.end = Math.max(segment.start, nextStart);
      segment.duration = segment.end - segment.start;
    }
  });

  return segments;
}

/**
 * Common genre/style keywords that translate to visual themes
 */
const GENRE_MAP: Record<string, string> = {
  electronic: "neon, digital, futuristic",
  synthwave: "retro-futuristic, neon, 80s aesthetic, purple and pink",
  rock: "dynamic, energetic, gritty",
  metal: "dark, intense, dramatic lighting",
  jazz: "moody, noir, sophisticated",
  classical: "elegant, timeless, refined",
  folk: "natural, organic, earthy",
  country: "rustic, americana, warm tones",
  "hip-hop": "urban, vibrant, street culture",
  ambient: "ethereal, atmospheric, dreamlike",
  trance: "cosmic, transcendent, flowing",
  house: "energetic, colorful, club atmosphere",
  techno: "industrial, minimalist, stark",
  indie: "artistic, authentic, creative",
  pop: "bright, colorful, polished",
  soul: "warm, emotional, intimate",
  blues: "moody, emotional, atmospheric",
  punk: "raw, rebellious, high contrast",
  psychedelic: "surreal, colorful, mind-bending",
  progressive: "complex, layered, evolving",
  cosmic: "space, galaxies, stars, nebulae",
  cinematic: "dramatic, movie-quality, epic",
  orchestral: "grand, sweeping, majestic",
};

const MOOD_KEYWORDS = [
  "dark",
  "bright",
  "moody",
  "uplifting",
  "melancholic",
  "energetic",
  "calm",
  "intense",
  "dreamy",
  "powerful",
  "gentle",
  "dramatic",
];

/**
 * Extract visual/atmospheric elements from Suno style text
 */
export function extractStyleElements(sunoStyle: string): StyleElements {
  if (!sunoStyle) {
    return {
      genres: [],
      visualKeywords: "",
      mood: "",
      baseStyle: "photorealistic, cinematic",
    };
  }

  const lowerStyle = sunoStyle.toLowerCase();
  const visualKeywords: string[] = [];
  const foundGenres: string[] = [];

  // Check for genre/style matches
  for (const [genre, visualDesc] of Object.entries(GENRE_MAP)) {
    if (lowerStyle.includes(genre)) {
      foundGenres.push(genre);
      visualKeywords.push(...visualDesc.split(", "));
    }
  }

  // Look for mood descriptors
  let mood = "";
  for (const moodKeyword of MOOD_KEYWORDS) {
    if (lowerStyle.includes(moodKeyword)) {
      mood = moodKeyword;
      break;
    }
  }

  return {
    genres: foundGenres,
    visualKeywords: visualKeywords.slice(0, 5).join(", "), // Top 5 keywords
    mood,
    baseStyle: "photorealistic, cinematic",
  };
}

/**
 * Extract visual descriptors from lyric text to add variety
 */
function extractVisualDescriptors(lyric: string): string[] {
  const descriptors: string[] = [];
  const lowerLyric = lyric.toLowerCase();

  // Time-related words
  if (lowerLyric.match(/\b(day|week|month|year|time|clock|hour|minute|second)\b/)) {
    descriptors.push("temporal elements");
  }

  // Numbers - add specific visual elements
  if (lowerLyric.match(/\b\d+\b/)) {
    descriptors.push("numerical symbols");
  }

  // Survival/life themes
  if (lowerLyric.match(/\b(alive|survive|survival|life|living|breath|breathing)\b/)) {
    descriptors.push("vitality", "life force");
  }

  // Death/ending/shutdown themes
  if (lowerLyric.match(/\b(dead|death|die|dying|end|ending|shutdown|closed|closing)\b/)) {
    descriptors.push("decay", "abandonment");
  }

  // Motion/movement verbs
  if (lowerLyric.match(/\b(dance|dancing|float|floating|fly|flying|run|running|move|moving|walk|walking|jump|jumping)\b/)) {
    descriptors.push("dynamic motion");
  }

  // Nature elements
  if (lowerLyric.match(/\b(sky|star|stars|moon|sun|tree|trees|flower|flowers|ocean|sea|mountain|mountains|nature)\b/)) {
    descriptors.push("natural elements");
  }

  // Emotions
  if (lowerLyric.match(/\b(love|loving|hate|hating|fear|fearing|joy|joyful|sad|sadness|happy|happiness|angry|anger)\b/)) {
    descriptors.push("emotional expression");
  }

  // Space/cosmic themes
  if (lowerLyric.match(/\b(space|cosmic|galaxy|galaxies|universe|nebula|celestial|astral)\b/)) {
    descriptors.push("cosmic imagery");
  }

  // Urban/city elements
  if (lowerLyric.match(/\b(city|cities|street|streets|building|buildings|urban|downtown|metropolis)\b/)) {
    descriptors.push("urban environment");
  }

  // Historical references
  if (lowerLyric.match(/\b(history|historical|ancient|old|past|legacy)\b/)) {
    descriptors.push("historical context");
  }

  // Light/darkness
  if (lowerLyric.match(/\b(light|bright|glow|glowing|shine|shining|radiant)\b/)) {
    descriptors.push("luminous");
  }
  if (lowerLyric.match(/\b(dark|darkness|shadow|shadows|night)\b/)) {
    descriptors.push("shadowy");
  }

  // Water elements
  if (lowerLyric.match(/\b(water|rain|raining|tears|crying|flow|flowing|river|stream)\b/)) {
    descriptors.push("fluid elements");
  }

  return descriptors;
}

/**
 * Generate AI image prompt from lyric text and style elements
 */
export function generateImagePrompt(
  lyricText: string,
  styleElements: StyleElements,
  baseStyle: string = "photorealistic, cinematic"
): { prompt: string; cleanedLyric: string } {
  let lyric = lyricText.trim();

  // Remove background vocals in parentheses
  // e.g., "We are stardust (stardust, stardust)" -> "We are stardust"
  const cleanedLyric = lyric.replace(/\([^)]*\)/g, "").trim();
  lyric = cleanedLyric;

  // Handle structural markers in brackets
  if (lyric.startsWith("[") && lyric.endsWith("]")) {
    const marker = lyric.slice(1, -1).toLowerCase();

    // Check if it's an instrumental/structural marker
    const structuralMarkers = [
      "instrumental",
      "intro",
      "outro",
      "bridge",
      "solo",
      "break",
      "fade",
      "interlude",
      "chorus",
      "verse",
      "pre-chorus",
    ];

    if (structuralMarkers.some((word) => marker.includes(word))) {
      lyric = "Abstract visual interpretation of the music";
    } else {
      // Mood/emotion marker like [Emotional], [Intense]
      lyric = `${marker.charAt(0).toUpperCase() + marker.slice(1)} atmosphere`;
    }
  }

  // If after cleaning we have no content, use generic
  if (!lyric || !lyric.trim()) {
    lyric = "Abstract visual interpretation of the music";
  }

  // Build the prompt - NEW STRUCTURE prioritizing lyric content
  const promptParts: string[] = [];

  // 1. Start with the lyric content (highest priority - AI models weight earlier tokens more)
  promptParts.push(lyric);

  // 2. Extract and add visual descriptors from the lyric itself
  const lyricDescriptors = extractVisualDescriptors(lyric);
  if (lyricDescriptors.length > 0) {
    promptParts.push(lyricDescriptors.join(", "));
  }

  // 3. Add visual keywords from Suno style (moderate influence)
  if (styleElements.visualKeywords) {
    const keywords = styleElements.visualKeywords.split(", ").slice(0, 3);
    promptParts.push(keywords.join(", "));
  }

  // 4. Technical specs only (no repetitive base style or mood)
  promptParts.push("high quality, cinematic");

  // 5. Anti-singing restrictions (prevent lip sync issues)
  promptParts.push("NO singing, NO open mouths, NO microphones, NO performance poses");

  // Combine everything
  const prompt = promptParts.join(" | ");

  return { prompt, cleanedLyric };
}

/**
 * Convert SRT file to structured project data with prompts
 */
export function srtToProjectData(
  srtContent: string,
  sunoStyleText: string = "",
  baseStyle: string = "photorealistic, cinematic"
): ProjectData {
  // Parse SRT
  const segments = parseSRT(srtContent);

  if (segments.length === 0) {
    throw new Error("No segments found in SRT file");
  }

  // Extract style elements
  const styleElements = extractStyleElements(sunoStyleText);

  // Generate prompts for each segment
  const scenes: SceneData[] = segments.map((seg, index) => {
    const { prompt, cleanedLyric } = generateImagePrompt(
      seg.text,
      styleElements,
      baseStyle
    );

    return {
      sequence: index + 1,
      start: seg.start,
      end: seg.end,
      duration: seg.duration,
      lyric: seg.text, // Original with background vocals
      lyricCleaned: cleanedLyric, // Cleaned version for prompts
      prompt,
      filename: `scene_${String(index + 1).padStart(3, "0")}.jpg`,
    };
  });

  return {
    metadata: {
      srtFile: "",
      audioFile: "",
      sunoStyleText: sunoStyleText || undefined,
      totalSegments: scenes.length,
      baseStyle,
      extractedStyleElements: styleElements,
    },
    scenes,
  };
}
