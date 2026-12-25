# Suno Music Video Generator

## Project Overview

This is an automated pipeline for creating professional HD music videos from Suno AI-generated songs. The system takes timed SRT lyrics, the original Suno style prompt, and high-quality audio to generate perfectly synchronized visuals via AI (OpenAI DALL-E 3 or Grok), then assembles everything into YouTube-ready 1080p videos.

## Core Concept

The workflow leverages three key inputs:
1. **SRT subtitle file** - Provides exact timing for each lyric line (each subtitle = one scene)
2. **Suno style prompt** - The original prompt used to generate the song (extracts visual themes)
3. **WAV audio file** - High-quality audio from Suno

From these, the system:
- Parses SRT to extract timing and lyrics
- Analyzes Suno prompt to extract visual keywords (cosmic → space/stars, synthwave → neon/retro, etc.)
- Generates AI image prompts that match the song's atmosphere
- Creates images via API calls (OpenAI or Grok)
- Assembles perfectly-timed HD video with FFmpeg
- Outputs YouTube-ready video + SRT captions

## Key Features

- **Style Consistency**: Visual atmosphere automatically derived from Suno prompt
- **Perfect Sync**: SRT timing ensures frame-perfect synchronization
- **Suno Format Handling**:
  - Background vocals in (parentheses) are shown in captions but excluded from image prompts
  - Structural markers like [Intro], [Instrumental] trigger abstract visuals
- **Cost Effective**: ~$2-5 per song with OpenAI DALL-E 3
- **Resume Capable**: Image generation can be interrupted and resumed
- **YouTube Optimized**: 1920x1080, H.264, AAC 320kbps
- **Outro/Credits Sequence**: Auto-generated credits with video showcase and AI attribution
- **Video Looping**: Scene group videos loop seamlessly in final renders using actual duration
- **AI Enhanced Prompts**: Precision visual translator for symbolic, lyric-based imagery

## Architecture

### Pipeline Flow
```
SRT File + Suno Style + Audio
    ↓
srt_to_prompts.py (parses & generates prompts)
    ↓
prompts.json (timed prompts with visual style)
    ↓
generate_images.py (API calls to OpenAI/Grok)
    ↓
images/ directory (scene_001.jpg, scene_002.jpg, etc.)
    ↓
assemble_video.py (FFmpeg video creation)
    ↓
Final HD video + SRT captions
```

### Master Script
`srt_pipeline.sh` orchestrates the entire workflow with interactive prompts and progress tracking.

## Components

### 1. srt_to_prompts.py
**Purpose**: Parse SRT, extract Suno style elements, generate AI image prompts

**Key Functions**:
- `parse_srt()` - Extracts timing and text from SRT format
- `load_suno_style()` - Reads Suno prompt file
- `extract_style_elements()` - Maps genre/mood to visual keywords
  - 20+ genre mappings (trance→cosmic, synthwave→neon, jazz→noir, etc.)
  - Mood detection (uplifting, dark, dreamy, intense, etc.)
- `generate_image_prompt()` - Creates prompts for each scene
  - Removes background vocals in (parentheses)
  - Handles [structural markers]
  - Combines: base_style + visual_keywords + mood + lyric + technical_specs

**Output**: JSON file with segments array containing:
- sequence, start, end, duration
- lyric (original), lyric_cleaned (prompt version)
- prompt (complete AI image prompt)
- filename (scene_XXX.jpg)

### 2. generate_images.py
**Purpose**: Generate images via OpenAI or Grok APIs

**Features**:
- Dual provider support (openai/grok)
- API key from env vars or command line
- Resume capability (skips existing files)
- Rate limiting (2-second delays)
- Progress tracking
- Error handling per-image

**API Specs**:
- OpenAI: DALL-E 3, 1792x1024 (16:9), HD quality
- Grok: xAI image generation (endpoint configurable)

### 3. assemble_video.py
**Purpose**: Create final HD video from timed images + audio

**Process**:
- Creates FFmpeg concat file with precise durations from SRT timing
- Each image displays for exact duration specified in SRT
- Scales/pads to 1920x1080 maintaining aspect ratio
- H.264 codec, AAC audio at 320kbps
- YouTube-optimized output

**FFmpeg Command Structure**:
```
-f concat -safe 0 -i concat_file
-i audio.wav
-vf scale=1920:1080:force_original_aspect_ratio=decrease,pad=...
-c:v libx264 -preset slow -crf 18
-c:a aac -b:a 320k
-shortest
```

### 4. srt_pipeline.sh
**Purpose**: Master orchestration script

**Workflow**:
1. Validates inputs (SRT, audio, API key)
2. Calls srt_to_prompts.py
3. Interactive confirmation before API calls
4. Calls generate_images.py
5. Calls assemble_video.py
6. Copies SRT for YouTube
7. Reports file sizes, durations, locations

**Parameters**:
- SRT file, audio file, output name
- API provider (openai/grok), API key
- Optional: Suno style file, base style

## Suno Format Handling

### Background Vocals (Parentheses)
Lyrics often contain background vocals: `"We are stardust (stardust, stardust)"`

**Behavior**:
- Kept in SRT file → displayed in YouTube captions
- Removed from image prompts → cleaner visuals focused on main lyrics
- Regex: `re.sub(r'\([^)]*\)', '', lyric)`

### Structural Markers (Brackets)
Examples: `[Intro]`, `[Instrumental]`, `[Bridge]`, `[Chorus]`

**Behavior**:
- Instrumental/structural: triggers "Abstract visual interpretation"
- Mood markers like `[Emotional]`: adds "{mood} atmosphere" to prompt

## Style Extraction Logic

The `extract_style_elements()` function maps musical genres to visual keywords:

```python
genre_map = {
    'trance': 'cosmic, transcendent, flowing',
    'synthwave': 'retro-futuristic, neon, 80s aesthetic',
    'cinematic': 'dramatic, movie-quality, epic',
    'ambient': 'ethereal, atmospheric, dreamlike',
    # ... 20+ mappings
}
```

Mood keywords detected: dark, bright, moody, uplifting, melancholic, energetic, calm, intense, dreamy, powerful, gentle, dramatic

These are automatically integrated into every image prompt for consistency.

## Prompt Construction

Final image prompts follow this structure:
```
{base_style} | {visual_keywords} | {mood} atmosphere | scene depicting: {cleaned_lyric} | 16:9 aspect ratio, high quality, cinematic composition
```

Example:
```
photorealistic, cinematic | cosmic, transcendent, flowing | uplifting atmosphere | scene depicting: We are made of star stuff | 16:9 aspect ratio, high quality, cinematic composition
```

## Usage Examples

### Complete Workflow
```bash
./srt_pipeline.sh \
    mysong.srt \
    mysong.wav \
    "My_Song" \
    openai \
    $OPENAI_API_KEY \
    suno_prompt.txt \
    "cinematic"
```

### Individual Steps
```bash
# Generate prompts
./srt_to_prompts.py lyrics.srt prompts.json suno_style.txt "photorealistic"

# Generate images
./generate_images.py prompts.json ./images openai $OPENAI_API_KEY

# Assemble video
./assemble_video.py prompts.json ./images audio.wav output_HD.mp4
```

## Cost & Performance

### OpenAI DALL-E 3
- Cost: ~$0.080 per image
- 3-min song (5s/scene): 36 images = $2.88
- 4-min song (4s/scene): 60 images = $4.80
- Generation time: ~2-3 min per image

### Timeline
- SRT creation: 15-30 min (manual)
- Prompt generation: < 1 second
- Image generation: 2-3 min × number of scenes
- Video assembly: 30-60 seconds
- Total: ~30-60 min per song

## Technical Specs

### Output Video
- Resolution: 1920x1080 (Full HD)
- Codec: H.264 (libx264)
- Audio: AAC 320kbps
- Frame Rate: 25 fps
- Aspect Ratio: 16:9
- Format: MP4

### Generated Images
- Resolution: 1792x1024 (16:9)
- Format: JPG
- Quality: HD/high quality mode

## Dependencies

### Required
- Python 3.7+
- FFmpeg (video processing)
- pip: `requests` library

### Optional
- Aegisub or Subtitle Edit (for creating SRT files)

## API Configuration

### Environment Variables (Recommended)
```bash
export OPENAI_API_KEY="sk-xxxxx"
export XAI_API_KEY="xai-xxxxx"
```

### Rate Limits
- OpenAI: Tier-dependent
- Web app: bounded concurrency (`src/lib/async-pool.ts`), user-selectable 1-5 parallel requests, default 3
- Legacy Python scripts: 2-second delay between requests
- Resume capability if interrupted

## File Structure

### Input Files
```
project/
├── lyrics.srt              # Timed lyrics with Suno formatting
├── audio.wav               # High-quality audio from Suno
└── suno_prompt.txt         # Original Suno generation prompt
```

### Output Files
```
project/
├── Song_Name_prompts.json  # Generated prompts with timing
├── Song_Name_images/       # Generated images (scene_XXX.jpg)
├── Song_Name_HD.mp4        # Final 1080p video
└── Song_Name.srt           # Copy for YouTube upload
```

## Customization Points

### 1. Prompt Generation Logic
Edit `generate_image_prompt()` in `srt_to_prompts.py`:
- Modify how genres map to visuals
- Add custom mood detection
- Adjust prompt structure
- Add lyric-specific keywords (e.g., "love" → romantic lighting)

### 2. Visual Style
Edit `genre_map` dictionary to add/modify visual themes:
```python
'mygenre': 'custom, visual, keywords'
```

### 3. API Endpoints
Edit `generate_images.py` to:
- Add new providers
- Modify image resolution/quality
- Adjust timeout values
- Change model selection

### 4. Video Assembly
Edit `assemble_video.py` to:
- Add transitions/effects
- Modify encoding parameters
- Change resolution/bitrate
- Add watermarks/overlays

## Troubleshooting

### Common Issues

**API Errors**
- Verify API key validity
- Check billing/credits
- Review rate limits
- Resume with same command (skips existing images)

**Sync Issues**
- Validate SRT format with Aegisub
- Check timestamps don't overlap
- Ensure audio duration matches SRT total duration

**Image Quality**
- Adjust base_style parameter
- Edit prompts.json before image generation
- Add more descriptive keywords to Suno style file

**Missing Images**
- Re-run generate_images.py (auto-resumes)
- Check API response errors in output
- Manually remove failed scenes from JSON

## Development Notes

### Code Style
- Python: PEP 8 compliant
- Shell: POSIX-compatible bash
- Comments explain "why" not "what"
- Error handling with clear messages

### Testing Strategy
- Test with 3-5 images before full song
- Validate SRT parsing with edge cases
- Test API error recovery
- Verify video/audio sync manually

### Extension Ideas
- ✅ Support for video clips instead of static images (export the still, animate it in the Grok UI, import the video back)
- ✅ Lyric overlay on video (Karaoke-style lyrics during playback)
- ✅ Web UI for configuration (React + Shadcn/ui)
- Transition effects between scenes
- Multiple visual styles per song
- Batch processing queue system

## Git Repository Structure

```
suno-video-generator/
├── .claude                    # This file
├── README.md                  # User documentation
├── srt_pipeline.sh           # Master script
├── srt_to_prompts.py         # Prompt generator
├── generate_images.py        # Image generator
├── assemble_video.py         # Video assembler
├── example_song.srt          # Example SRT
├── example_suno_style.txt    # Example Suno prompt
└── .gitignore                # Exclude API keys, outputs
```

## Security Notes

- Never commit API keys to git
- Use environment variables for credentials
- Add `*_prompts.json`, `*_images/`, `*.mp4` to .gitignore
- API keys passed via command line or env vars only

## License

MIT License - Free for personal and commercial use

## Support & Contribution

This tool is designed to be forked and customized. Common enhancements:
- Additional API providers
- Enhanced prompt engineering
- Video transition effects
- Real-time preview
- Cloud deployment

---

**Quick Start for Claude Code**:
```bash
# Make scripts executable
chmod +x *.sh *.py

# Set API key
export OPENAI_API_KEY="sk-xxxxx"

# Run example
./srt_pipeline.sh example_song.srt audio.wav "Test" openai
```

**Key Files to Understand First**:
1. README.md - User-facing documentation
2. srt_to_prompts.py - Core prompt generation logic
3. srt_pipeline.sh - Workflow orchestration

**When Making Changes**:
- Test with short example SRT first (3-5 scenes)
- Validate JSON output structure before image generation
- Always verify video sync after assembly changes

---

## Remotion Web App Features

### Outro/Credits Sequence

**Location**: `src/remotion/Outro.tsx`, `src/remotion/VideoComposition.tsx`

Automatically generates a professional credits sequence at the end of the video:

- **Video Grid**: Dynamic grid layout that scales to accommodate any number of videos
- **Ripple Animation**: Videos appear with staggered timing from top-left to bottom-right
- **Grid Calculation**: `getGridDimensions()` calculates optimal cols/rows based on video count
- **Looping**: Uses Remotion's `<Loop>` component for continuous playback
- **AI Attribution**: Displays "Videos by Grok • Music by Suno AI • Lyrics by Claude, Grok & ChatGPT"
- **Branding**: Shows app name and GitHub URL with fade transitions
- **Configuration**: `OutroConfig` type in `src/types/index.ts`, toggleable in Display Configuration

### Video Looping in Scene Groups

**Location**: `src/remotion/SceneGroup.tsx`, `src/lib/media-utils.ts`

Videos now loop correctly in final renders using actual video duration:

- **Duration Detection**: `detectVideoDuration()` in `media-utils.ts` reads duration from video metadata
- **MediaVersion Type**: `duration?: number` field stores detected duration
- **Loop Calculation**: loop length is the clip duration *minus* `videoStartOffset`, in frames
- **Conditional Looping**: Only loops when the scene outlasts the remaining clip
- **Start Offset**: `videoStartOffset` is stored in **seconds** and converted to frames for Remotion's `trimBefore`
- **Detection Timing**: Duration detected when videos are added via `addMediaVersion()` or `handleImportVideo()`

### AI Enhanced Prompts

**Where it runs**: Step 3 (`PromptEditor`), not project setup - enhancement is
per scene *group*, and groups don't exist until the user confirms grouping in Step 2.

**Location**: `src/lib/image-api.ts` (`enhancePromptWithAI` function)

Precision visual translator framework for better image prompts:

- **Framework**: Four-question analysis (literal meaning, emotion, objects/metaphors, symbolic image)
- **Banned Terms**: vibrant, cinematic, gritty, raw, rebellious, neon, alley, graffiti, fire escape, haze, smoke, pulsing, crackling, high-contrast drama, urban skyline, motorcycle, lightning
- **Rules**: Prefer symbolic/surreal over realistic; color palette serves emotion only
- **Progressive UI**: Updates after each batch using accumulated `allGroupUpdates` object
- **Theme Context**: Suno style, genre, and mood appended for consistency across scenes

---

## Architecture Invariants (read before changing these)

### Single Remotion entry point
`src/remotion/index.tsx` is the only `registerRoot`, pinned via
`Config.setEntryPoint()` in `remotion.config.ts`. Do not add a second root -
the CLI silently prefers `src/index.ts` if one exists.

### Timing lives in one place
`src/remotion/timing.ts` owns FPS, dimensions, the 0.5s transition, the outro
start time and the total duration. `calculateMetadata` (render) and
`VideoPreview` (Player) both call it, which is what keeps the preview length and
the exported file identical. Scene groups are **not** guaranteed to be in
chronological order - always take `Math.max(...ends)`, never `groups.at(-1).end`.

### Timeline cells are positioned by time, not packed
`GroupTimeline` places each cell at `start * pxPerSecond` rather than laying
them out in flex order. Packing them end to end drifts out of sync with the
playhead as soon as there is any gap - a song whose first lyric lands at 0:08,
an instrumental break, the pre-outro buffer - and the strip then points at the
wrong scene. Gaps are meant to render as gaps.

### State updates from async loops must be functional
`project` captured in a closure goes stale the moment you `await`. Use
`patchProject` / `updateSceneGroups` from `project-context`, never
`setProject({ ...project, ... })` inside a loop - that silently drops every
update made while the loop was awaiting.

### Server/client contract
`server/routes/render.ts` Zod schemas mirror `SceneGroup`, `MediaVersion` and
`LyricLine` in `src/types/index.ts`. If you rename a field in one place, rename
it in the other or every render request 400s. Schemas use `.passthrough()` so
extra fields survive.

### Server paths and URLs
`server/config.ts` is the single source for ports, the public URL, upload/output
directories and limits. `renderer.ts` writes into `OUTPUTS_DIR`, and the download
route's path-traversal guard checks against that same constant - they must not drift.

### Autosave persistence rules (`src/lib/project-db.ts`)
Blob URLs cannot be persisted - the module swaps them for `idb:<key>` markers
and rehydrates them through `blob-manager` on load, so restored media stays
tracked. Three rules matter when touching it:
- **Never store the API key.** The UI promises it is memory-only.
- **Fetch blobs before opening the transaction.** An IndexedDB transaction
  closes the moment it yields to the microtask queue, so awaiting a `fetch`
  inside one aborts it.
- **Reserve a media key synchronously before awaiting.** Groups are serialized
  concurrently; a reservation made after the fetch lets two groups each store
  their own copy of the same shared blob.

### No per-frame logging in `src/remotion/**`
Components there run once per rendered frame (thousands of times per video).
`console.log` in a composition slows renders and floods the render log.

### Verifying a change to the pipeline
```bash
npm ci
npm run typecheck
npm test
npm run build:web
npm run server            # then POST a job to /api/render and poll /status
```
