/**
 * Where the render server lives.
 * Override with VITE_RENDER_SERVER_URL when running it on another host/port.
 */
export const RENDER_SERVER_URL: string =
  import.meta.env?.VITE_RENDER_SERVER_URL || "http://localhost:3002";

export const renderApi = {
  create: () => `${RENDER_SERVER_URL}/api/render`,
  status: (jobId: string) => `${RENDER_SERVER_URL}/api/render/${jobId}/status`,
  download: (jobId: string) => `${RENDER_SERVER_URL}/api/render/${jobId}/download`,
  health: () => `${RENDER_SERVER_URL}/health`,
};
