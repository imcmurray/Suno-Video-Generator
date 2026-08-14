import express from "express";
import cors from "cors";
import fs from "fs";
import { initializeBundle, processRenderQueue } from "./renderer";
import renderRoutes from "./routes/render";
import { ALLOWED_ORIGINS, OUTPUTS_DIR, PORT, PUBLIC_URL, UPLOADS_DIR } from "./config";

const app = express();

// Make sure the directories we read/write exist before anything touches them
for (const dir of [UPLOADS_DIR, OUTPUTS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// Middleware
app.use(cors({
  origin: ALLOWED_ORIGINS,
  credentials: true,
  methods: ['GET', 'POST', 'OPTIONS'], // Explicitly allow these methods
  allowedHeaders: ['Content-Type'], // Allow Content-Type header
  optionsSuccessStatus: 200 // For legacy browsers and Express 5 compatibility
}));
app.use(express.json({ limit: "100mb" })); // Support large audio files as data URIs
app.use(express.urlencoded({ extended: true, limit: "100mb" }));

// Serve uploaded files with optimized settings for video streaming
app.use("/uploads", express.static(UPLOADS_DIR, {
  maxAge: 0, // Disable caching to prevent stale files during render
  etag: false, // Disable etag for better streaming performance
  lastModified: true, // Keep last modified headers
  acceptRanges: true, // Enable HTTP range requests for video seeking
  cacheControl: false, // Disable cache-control headers
}));

// API Routes
app.use("/api", renderRoutes);

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", message: "Render server is running" });
});

// Start server
async function startServer() {
  try {
    console.log("Starting render server...");

    // Initialize Remotion bundle
    console.log("Initializing Remotion bundle...");
    await initializeBundle();

    // Start render queue processor
    console.log("Starting render queue processor...");
    processRenderQueue();

    // Start Express server
    app.listen(PORT, () => {
      console.log(`\n✓ Render server running on ${PUBLIC_URL}`);
      console.log(`✓ Health check: ${PUBLIC_URL}/health`);
      console.log(`✓ API endpoint: ${PUBLIC_URL}/api/render`);
      console.log(`✓ Allowed origins: ${ALLOWED_ORIGINS.join(", ")}\n`);
    });
  } catch (error) {
    console.error("Failed to start render server:", error);
    process.exit(1);
  }
}

startServer();
