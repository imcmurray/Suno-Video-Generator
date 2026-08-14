/**
 * Server configuration
 *
 * All values can be overridden with environment variables so the render server
 * can run on another port/host without editing source.
 */
import path from "path";

export const PORT = Number(process.env.PORT) || 3002;

/** Public base URL the browser (and Remotion's headless Chrome) uses to reach this server. */
export const PUBLIC_URL =
  process.env.RENDER_SERVER_URL || `http://localhost:${PORT}`;

/** Origins allowed to call the API (the Vite dev server by default). */
export const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS || "http://localhost:3001,http://localhost:3000"
)
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

export const UPLOADS_DIR = path.resolve(__dirname, "uploads");
export const OUTPUTS_DIR = path.resolve(__dirname, "outputs");

/** Max upload size per file (default 200MB — lossless WAVs get large). */
export const MAX_UPLOAD_BYTES =
  Number(process.env.MAX_UPLOAD_MB || 200) * 1024 * 1024;
