# Suno Video Generator (Remotion Edition)

Transform your Suno AI-generated songs into professional HD music videos with AI-generated visuals, real-time preview, and interactive prompt editing.

## ✨ Features

- **💾 Autosave & Resume** - The project (including generated images and videos) is saved to IndexedDB as you work, so a refresh or a crash doesn't lose it

- **🎨 Interactive UI** - Beautiful web interface with Shadcn/ui components
- **👀 Real-time Preview** - See your video in the Remotion Player before rendering
- **✏️ Prompt Editor** - Edit AI image prompts for each scene interactively
- **🔄 Image Regeneration** - Regenerate individual scenes with tweaked prompts
- **📊 Progress Tracking** - Visual queue system for image generation
- **🎬 Ken Burns Effects** - Smooth zoom/pan animations on static images
- **⏱️ Timeline Scrubbing** - Frame-accurate preview with timeline controls
- **💰 Cost Estimation** - Know the cost before generating images
- **🎬 Outro/Credits Sequence** - Auto-generated credits with video showcase and AI attribution
- **🔄 Video Looping** - Scene group videos loop seamlessly in final renders
- **🧠 AI Enhanced Prompts** - Precision visual translator for symbolic, lyric-based imagery
- **🎭 Song Info Overlay** - Animated song title, artist, and style with staggered slide-in effects
- **💾 Complete Project Export/Import** - Save and restore entire projects with all settings preserved

## 🚀 Quick Start

### Prerequisites

- Node.js 18+
- OpenAI API key (for DALL-E 3) or Grok API key

### Installation

```bash
# Install the exact dependency versions from package-lock.json
npm ci

# Run the full development environment (recommended)
npm run dev:all

# This starts both:
# - Web app (Vite) on http://localhost:3001
# - Render server (Express) on http://localhost:3002
```

Use `npm install <package>` only to change dependencies, and commit the updated `package-lock.json`.

Or run individually:
```bash
# Web app only
npm run web

# Remotion studio (for video composition only)
npm run dev
```

## 📖 Usage

### 1. Project Setup

Upload your files:
- **SRT file** (required) - Timed lyrics from your song
- **Audio file** (required) - WAV or MP3 from Suno
- **Suno style prompt** (optional) - The prompt you used to generate the song

Configure AI settings:
- Choose API provider (OpenAI or Grok) and, for OpenAI, the image model
- Enter your API key (required to create a project; optional when importing a
  complete project you only want to re-render)
- Set base visual style (e.g., "photorealistic, cinematic")

Picking the SRT immediately shows line count, song length, scene count and a
real cost estimate before you spend anything.

If you were working on something earlier, a **Resume your last project** card
appears at the top of this screen - see Autosave below.

### 2. Scene Grouping

Organize your lyrics into scene groups:
- Automatic grouping based on time gaps
- Merge consecutive lines for multi-line scenes
- Instrumental breaks automatically detected and positioned chronologically

### 3. Edit Prompts

Review and customize AI image prompts for each scene:
- Run **AI Enhance** once for the whole song (prompts are enhanced per scene
  group, which is why this happens here rather than during setup)
- Click any scene to expand and edit
- Modify prompts to fine-tune visual output
- See extracted style elements and mood
- AI Enhanced prompt regeneration per scene

### 4. Generate Images

Queue-based image generation with progress tracking:
- Runs several requests in parallel (**Parallel requests** selector, default 3 - lower it if your account hits rate limits)
- Start/pause generation at any time
- See real-time progress for each scene
- Retry failed generations
- Resume from where you left off

### 5. Display Configuration

Configure visual settings for each scene:
- Assign images or videos to scene groups
- Configure Ken Burns effects
- Set lyric overlay styling and positioning

### 6. Intro & Outro

Configure overlay animations:
- **Song Info Overlay** - Title, artist, and style with staggered slide-in animation
- **Outro/Credits** - Video showcase grid with QR codes and custom text
- Toggle each feature on/off independently

### 7. Preview & Render

Interactive Remotion Player, plus a filmstrip timeline:
- Every scene appears as a cell, as wide as it is long, filled with the media
  that plays there - so gaps, long shots and scenes still missing media are
  visible at a glance
- Click a cell to jump to that scene, or click empty space to jump to that
  moment; hover for a larger preview with the lyrics and timing
- Zoom in (up to 16x) when scenes get too thin to tell apart; the view follows
  the playhead
- Render to a final file through the render server

## 🎯 Project Structure

```
suno-video-generator/
├── src/
│   ├── components/          # React UI components
│   │   ├── ui/             # Shadcn/ui components
│   │   ├── ProjectSetup.tsx
│   │   ├── SceneGroupingEditor.tsx
│   │   ├── PromptEditor.tsx
│   │   ├── ImageGeneration.tsx
│   │   ├── DisplayConfigEditor.tsx
│   │   ├── IntroOutroEditor.tsx
│   │   └── VideoPreview.tsx
│   ├── remotion/           # Remotion video components
│   │   ├── index.tsx       # Remotion entry point (registerRoot)
│   │   ├── timing.ts       # Shared duration math (preview == render)
│   │   ├── VideoComposition.tsx
│   │   ├── SceneGroup.tsx  # Media + Ken Burns + lyric overlay
│   │   ├── Scene.tsx       # Legacy per-scene renderer
│   │   ├── SongInfoOverlay.tsx
│   │   └── Outro.tsx
│   ├── lib/                # Core logic
│   │   ├── srt-parser.ts
│   │   ├── scene-grouper.ts
│   │   ├── image-api.ts    # Provider + model registry
│   │   ├── async-pool.ts   # Bounded-concurrency helper
│   │   ├── api.ts          # Render server URL
│   │   ├── project-context.tsx
│   │   ├── project-storage.ts
│   │   └── utils.ts
│   ├── types/              # TypeScript definitions
│   ├── App.tsx             # Main application
│   └── web.tsx             # Web entry point
├── server/                 # Express render server
│   ├── config.ts           # Ports, URLs, paths, upload limits
│   ├── routes/render.ts    # Upload + job API
│   ├── render-queue.ts
│   └── renderer.ts         # Remotion bundle + renderMedia
├── legacy/                 # Original Python scripts
└── public/
```

## 🔧 Configuration

### API Keys

Set environment variables (recommended):

```bash
export OPENAI_API_KEY="sk-xxxxx"
export XAI_API_KEY="xai-xxxxx"
```

Or enter directly in the web UI. The key is kept in memory for the session only -
it is never written to disk and never included in saved projects or exports.

### Image Model (OpenAI)

Choose the image model in Step 1:

| Model | Size | Notes |
|-------|------|-------|
| `dall-e-3` (default) | 1792x1024 | Widely available, ~$0.08/image |
| `gpt-image-1` | 1536x1024 | Better prompt adherence, requires a verified OpenAI org |

Grok exposes a single image model, so the selector is hidden for that provider.

### Render Server

The server reads its configuration from the environment:

```bash
PORT=3002                                  # listen port
RENDER_SERVER_URL=http://localhost:3002    # URL handed to the browser/renderer
ALLOWED_ORIGINS=http://localhost:3001      # CORS allow-list (comma separated)
MAX_UPLOAD_MB=200                          # per-file upload limit
```

The web app points at `http://localhost:3002` unless `VITE_RENDER_SERVER_URL` is set.

### Video Settings

- Resolution: 1920x1080 (Full HD)
- Frame Rate: 30 fps
- Audio: AAC 320kbps
- Ken Burns: Enabled by default
- Aspect Ratio: 16:9

## 💡 Advanced Features

### Ken Burns Effects

Each scene includes smooth zoom and pan animations:
- Zoom: 1x → 1.1x over scene duration
- Pan: Subtle horizontal movement
- Customizable in `src/remotion/Scene.tsx`

### Style Extraction

Automatically extracts visual themes from your Suno prompt:

**Genre Mappings:**
- `synthwave` → "retro-futuristic, neon, 80s aesthetic"
- `trance` → "cosmic, transcendent, flowing"
- `cinematic` → "dramatic, movie-quality, epic"
- 20+ more genre mappings

**Mood Detection:**
- Dark, bright, moody, uplifting, energetic, calm, intense, etc.

### Suno Formatting

Handles special Suno subtitle conventions:
- `(background vocals)` - Kept in captions, excluded from image prompts
- `[Intro]`, `[Instrumental]` - Triggers abstract visuals

### Song Info Overlay

Displays song metadata at the start of your video with smooth animations:

- **Staggered Slide-In** - Title, artist, and style slide in sequentially from left
- **Configurable Timing** - Set display duration (default 5 seconds)
- **Synchronized Fade-Out** - All elements fade out together
- **Style Fallback** - Uses Suno style prompt if no custom style text provided
- **Position Control** - Configurable left/bottom offset positioning
- **Toggleable** - Enable/disable in Intro & Outro settings

### Outro/Credits Sequence

Automatically generates a professional credits sequence at the end of your video:

- **Video Showcase** - Displays all videos used in the project in a dynamic grid
- **Ripple Animation** - Videos appear with staggered timing (top-left to bottom-right)
- **Looping Playback** - All videos loop continuously during the credits
- **Customizable Text** - Edit App Name, GitHub URL, and AI Credits text
- **QR Code Support** - Upload GitHub and Bitcoin QR codes (appear in last 5 seconds)
- **Duration** - 20 seconds with smooth fade in/out transitions
- **Toggleable** - Enable/disable in Display Configuration settings
- **Dynamic Grid** - Automatically sizes grid to accommodate any number of videos
- **Export/Import** - QR images and all outro settings preserved in project exports

### Video Looping in Scene Groups

Videos assigned to scene groups now loop correctly in final renders:

- **Automatic Duration Detection** - Reads actual video duration from metadata
- **Seamless Looping** - Uses Remotion's Loop component with real video duration
- **Extended Scenes** - Videos loop seamlessly when scene duration exceeds video length

### AI Enhanced Prompts

The AI prompt enhancement system uses a precision visual translator framework:

- **Symbolic Imagery** - Generates prompts based on actual lyric content and meaning
- **Avoids Generic Terms** - Filters out overused terms like "vibrant, neon, gritty, raw, rebellious"
- **Surreal/Abstract Focus** - Creates unique, evocative imagery tied to specific lyrics
- **Progressive UI** - AI Enhanced tags appear in real-time as batches complete
- **Per-Scene Regeneration** - Regenerate individual AI Enhanced prompts with a single click

### Complete Project Export/Import

Save and restore entire projects for later editing:

- **Full State Preservation** - All settings, prompts, and configurations saved
- **Media Files Included** - Audio, images, videos, and QR codes bundled in ZIP
- **SRT & Style Files** - Lyrics and Suno style prompt preserved
- **Chronological Ordering** - Scene groups maintain correct time-based order
- **Cross-Session Support** - Import projects in new browser sessions
- **Versioned Manifest** - Future-proof export format

## 💾 Autosave & Resume

Everything used to live in memory, so a browser refresh lost the whole project.
The app now writes to IndexedDB about a second after each change:

- Project structure, scene groups, prompts, display settings and overlay config
- Generated images and videos (the actual bytes, not the blob URLs, which die
  with the page) plus the audio, SRT and style files you uploaded
- Which step you were on, so Resume drops you back where you left off

Reload the page and the setup screen offers **Resume your last project** with a
summary of what was saved, or **Discard** to start clean. A "Saved 14:32"
indicator in the header shows the state of the last write.

Two notes:

- **Your API key is never written to storage.** It stays in memory for the
  session. After resuming, re-enter it in Step 1 if you want to generate more.
- Media is stored once and reused across scenes that share it, and only new
  media is written on each save - autosaving during a generation run costs one
  small record, not a rewrite of every image. If the browser reports its
  storage quota is full, the header shows a warning; export the project to keep
  it safe.

This is a convenience layer, not a backup - **Export Complete Project** on the
final step is still the way to move work between machines or keep it long-term.

## 📊 Cost Estimation

Step 1 parses your SRT as soon as you pick it and shows the real numbers:
lyric line count, song length, scene count, and how many images actually need
generating after reuse. The estimate updates with the provider/model you choose.

Approximate list prices used for the estimate:

| Provider / model | ~Cost per image |
|------------------|-----------------|
| OpenAI `dall-e-3` (HD) | $0.08 |
| OpenAI `gpt-image-1` (high) | $0.17 |
| Grok | $0.07 |

Prices change - treat the estimate as a guide, not a quote. Scene grouping and
chorus reuse typically cut the image count well below the lyric line count.

## 🛠️ Development

### Run Development Servers

```bash
# Full-stack development (recommended)
npm run dev:all

# This runs both:
# - Web app (Vite) on http://localhost:3001
# - Render server (Express) on http://localhost:3002

# Or run individually:

# Web app only (port 3001)
npm run web

# Render server only (port 3002)
npm run server

# Remotion studio only (port 3000)
npm run dev
```

The web app communicates with the render server for video processing and file uploads.

### Build for Production

```bash
# Web app
npm run build:web

# Remotion render
npm run build
```

### Type Checking

```bash
npm run typecheck    # web app + render server
npm test             # SRT parsing, grouping, timing and render routes
```

## 🎨 Customization

### Modify Visual Styles

Edit `src/lib/srt-parser.ts`:

```typescript
const GENRE_MAP: Record<string, string> = {
  'yourgenre': 'custom, visual, keywords',
  // Add your own genre mappings
};
```

### Adjust Ken Burns Effects

Edit `src/remotion/Scene.tsx`:

```typescript
// Change zoom range
const scale = interpolate(frame, [0, durationInFrames], [1, 1.2]);

// Change pan distance
const translateX = interpolate(frame, [0, durationInFrames], [0, -100]);
```

### Add Transitions

Between scenes, you can add crossfade effects using Remotion's transition utilities.

## 📝 Scripts Reference

| Command | Description |
|---------|-------------|
| `npm run dev:all` | **Start both web app (port 3001) and render server (port 3002)** |
| `npm run web` | Start web app dev server only (port 3001) |
| `npm run server` | Start render server only (port 3002) |
| `npm run dev` | Start Remotion studio (port 3000) |
| `npm run build:web` | Build web app for production |
| `npm run build` | Render video with Remotion CLI |
| `npm test` | Run the automated tests |

## 🚧 Roadblocks & Solutions

### Issue: Aspect Ratio Mismatch
- **Problem:** DALL-E 3 generates 1792x1024, video is 1920x1080
- **Solution:** Scenes scale/fit to maintain aspect ratio with black bars

### Issue: Static Images Feel Boring
- **Solution:** Ken Burns effects add motion to static images

### Issue: Visual Inconsistency Between Scenes
- **Solution:** Style extraction from Suno prompt maintains theme consistency

### Issue: Expensive to Test Changes
- **Solution:** Preview in Remotion Player before generating all images

## 🔮 Future Enhancements

- [x] Video clips instead of static images ✅ (export the still, animate it in the Grok UI, import the video back)
- [x] Lyric overlay on video ✅ (Karaoke-style lyrics during playback)
- [ ] Crossfade transitions between scenes
- [ ] Multiple visual styles per song
- [ ] Batch processing queue
- [ ] Cloud rendering with Remotion Lambda
- [ ] Export SRT for YouTube upload

## 📄 License

MIT License - Free for personal and commercial use

## 🙏 Credits

- **Remotion** - Programmatic video generation
- **OpenAI DALL-E 3** - AI image generation
- **Shadcn/ui** - Beautiful UI components
- **Tailwind CSS** - Utility-first CSS framework
- **Suno AI** - Music generation platform

## 🔒 Security

This project has undergone comprehensive security review of both backend and frontend code.

### Backend Security (server/)

| Protection | Description |
|------------|-------------|
| **File Type Validation** | Strict whitelist of allowed MIME types and extensions (audio, video, images only) |
| **Input Validation** | Zod schemas validate all JSON request data |
| **Path Traversal Protection** | Download endpoint validates file paths are within allowed directories |
| **Error Sanitization** | Generic error messages to clients, detailed logs server-side only |
| **File Cleanup** | Uploaded files cleaned up on error to prevent orphaned files |
| **Dependency Security** | npm audit vulnerabilities addressed |

### Frontend Security (src/)

| Status | Finding |
|--------|---------|
| ✅ Safe | No XSS vulnerabilities (no dangerouslySetInnerHTML, eval, innerHTML) |
| ✅ Safe | No hardcoded API keys or secrets |
| ✅ Safe | API keys session-only (not persisted to storage) |
| ✅ Safe | Proper blob URL management with cleanup |
| ✅ Safe | All external APIs called over HTTPS |

### Production Deployment Notes

The following are **acceptable for localhost-only usage** but should be addressed before production:

- **Authentication** - Add API key or JWT authentication to backend
- **Rate Limiting** - Install `express-rate-limit` to prevent DoS
- **Security Headers** - Install `helmet` for security headers
- **API Proxy** - Move API calls to backend to protect API keys
- **Environment URLs** - Replace hardcoded localhost URLs

### Security Reports

- [Backend Security Review](./security-review-2025-11-24.md) - Server-side findings and fixes
- [Frontend Security Review](./security-review-frontend-2025-01-24.md) - Client-side analysis

## 💬 Support

Issues or questions? Check the `.claude` file for detailed architecture documentation.

---

**Made with ❤️ and AI**

Transform your Suno songs into visual masterpieces! 🎵→🎬
