/**
 * IndexedDB persistence for the in-progress project.
 *
 * The app holds everything in memory - generated images and videos live as
 * blob URLs, which die on refresh. This module writes the project, its media
 * and its source files to IndexedDB so the tab can be reloaded (or crash)
 * without losing the work.
 *
 * Two things are deliberately NOT persisted:
 * - the API key (memory only for the session, as the UI promises)
 * - blob URLs themselves (they are recreated on load from the stored blobs)
 *
 * Media blobs are content-addressed by group + version id and only written
 * once per session, so an autosave during generation costs one small record,
 * not a rewrite of every image.
 */

import type { ProjectState } from "./project-context";
import type { AppStep, MediaVersion, SceneGroup } from "../types";
import { createBlobURL } from "./blob-manager";

const DB_NAME = "suno-video-generator";
const DB_VERSION = 1;

const STORE_STATE = "state"; // "project" | "summary" | "step"
const STORE_MEDIA = "media"; // media key -> Blob
const STORE_FILES = "files"; // "audio" | "srt" | "style" -> File

/** Prefix marking a path that must be rehydrated from the media store. */
const IDB_PREFIX = "idb:";

export interface ProjectSummary {
  savedAt: number;
  srtFile: string;
  songTitle?: string;
  groupCount: number;
  mediaCount: number;
  hasAudio: boolean;
}

/** Media keys already written this session, so repeat saves stay cheap. */
const persistedMediaKeys = new Set<string>();
/** Source files already written, compared by identity. */
const persistedFiles = new Map<string, File>();

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of [STORE_STATE, STORE_MEDIA, STORE_FILES]) {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store);
        }
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB"));
  });

  return dbPromise;
}

function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

async function readValue<T>(store: string, key: string): Promise<T | undefined> {
  const db = await openDB();
  const tx = db.transaction(store, "readonly");
  return promisifyRequest<T>(tx.objectStore(store).get(key) as IDBRequest<T>);
}

const mediaKeyFor = (groupId: string, versionId: string) => `${groupId}__${versionId}`;

/** Read a blob URL back into a Blob so it can be stored. */
async function blobFromUrl(url: string): Promise<Blob | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return await response.blob();
  } catch {
    // Blob URL was already revoked, or the media lives on a host we can't read
    return null;
  }
}

interface SerializedProject {
  version: 1;
  project: Omit<ProjectState, "audioFile" | "srtFile" | "sunoStyleFile" | "apiKey">;
}

/**
 * Walk the project, swapping blob URLs for media-store keys and collecting the
 * blobs that still need writing.
 */
async function serializeProject(project: ProjectState): Promise<{
  serialized: SerializedProject;
  blobsToWrite: Map<string, Blob>;
  referencedKeys: Set<string>;
}> {
  const blobsToWrite = new Map<string, Blob>();
  const referencedKeys = new Set<string>();
  // Reused groups share the original's blob URL - store the bytes once and let
  // every reference point at the same record.
  const keyByUrl = new Map<string, string>();

  /** Returns the stored marker for a blob URL, queueing the blob if unseen. */
  const persist = async (
    url: string | undefined,
    preferredKey: string
  ): Promise<string | undefined> => {
    if (!url) return undefined;
    if (!url.startsWith("blob:")) return url; // http/data URLs survive a reload as-is

    const existingKey = keyByUrl.get(url);
    if (existingKey) {
      referencedKeys.add(existingKey);
      return `${IDB_PREFIX}${existingKey}`;
    }

    // Claim the key *before* awaiting: groups are serialized concurrently, so a
    // reservation made after the fetch would let two groups each store a copy.
    keyByUrl.set(url, preferredKey);
    referencedKeys.add(preferredKey);

    if (!persistedMediaKeys.has(preferredKey) && !blobsToWrite.has(preferredKey)) {
      const blob = await blobFromUrl(url);
      if (!blob) {
        // Dead blob URL - drop the reference rather than storing a broken key
        keyByUrl.delete(url);
        referencedKeys.delete(preferredKey);
        return undefined;
      }
      blobsToWrite.set(preferredKey, blob);
    }

    return `${IDB_PREFIX}${preferredKey}`;
  };

  const sceneGroups: SceneGroup[] | undefined = project.sceneGroups
    ? await Promise.all(
        project.sceneGroups.map(async (group) => {
          const mediaVersions: MediaVersion[] | undefined = group.mediaVersions
            ? await Promise.all(
                group.mediaVersions.map(async (version) => ({
                  ...version,
                  path:
                    (await persist(version.path, mediaKeyFor(group.id, version.id))) ??
                    version.path,
                }))
              )
            : undefined;

          // imagePath mirrors the active version; point it at the same record
          const activeVersion = mediaVersions?.find((v) => v.id === group.activeMediaId);
          const imagePath = activeVersion
            ? activeVersion.path
            : await persist(group.imagePath, mediaKeyFor(group.id, "active"));

          return { ...group, mediaVersions, imagePath };
        })
      )
    : undefined;

  const outroConfig = project.outroConfig
    ? {
        ...project.outroConfig,
        githubQrImage: await persist(project.outroConfig.githubQrImage, "outro__github"),
        bitcoinQrImage: await persist(project.outroConfig.bitcoinQrImage, "outro__bitcoin"),
      }
    : undefined;

  // apiKey is intentionally dropped here - it never reaches storage
  const { audioFile, srtFile, sunoStyleFile, apiKey, ...rest } = project;

  return {
    serialized: {
      version: 1,
      project: { ...rest, sceneGroups, outroConfig },
    },
    blobsToWrite,
    referencedKeys,
  };
}

function summarize(project: ProjectState, mediaCount: number): ProjectSummary {
  return {
    savedAt: Date.now(),
    srtFile: project.metadata?.srtFile || "Untitled project",
    songTitle: project.songInfoConfig?.songTitle || undefined,
    groupCount: project.sceneGroups?.length ?? project.scenes?.length ?? 0,
    mediaCount,
    hasAudio: !!project.audioFile,
  };
}

/**
 * Write the project to IndexedDB.
 *
 * Blobs are fetched before the transaction opens - an IndexedDB transaction
 * closes as soon as it yields to the microtask queue, so awaiting inside one
 * would abort it.
 */
export async function saveProjectToDB(project: ProjectState): Promise<ProjectSummary> {
  const { serialized, blobsToWrite, referencedKeys } = await serializeProject(project);

  const filesToWrite = new Map<string, File>();
  const sourceFiles: Array<[string, File | undefined]> = [
    ["audio", project.audioFile],
    ["srt", project.srtFile],
    ["style", project.sunoStyleFile],
  ];
  for (const [key, file] of sourceFiles) {
    if (file && persistedFiles.get(key) !== file) {
      filesToWrite.set(key, file);
    }
  }

  const db = await openDB();
  const tx = db.transaction([STORE_STATE, STORE_MEDIA, STORE_FILES], "readwrite");
  const stateStore = tx.objectStore(STORE_STATE);
  const mediaStore = tx.objectStore(STORE_MEDIA);
  const fileStore = tx.objectStore(STORE_FILES);

  const summary = summarize(project, referencedKeys.size);

  stateStore.put(serialized, "project");
  stateStore.put(summary, "summary");

  for (const [key, blob] of blobsToWrite) mediaStore.put(blob, key);
  for (const [key, file] of filesToWrite) fileStore.put(file, key);

  // Drop media that no group references any more (deleted groups, replaced versions)
  const existingKeys = await promisifyRequest(mediaStore.getAllKeys());
  for (const key of existingKeys) {
    if (typeof key === "string" && !referencedKeys.has(key)) {
      mediaStore.delete(key);
      persistedMediaKeys.delete(key);
    }
  }

  await transactionDone(tx);

  for (const key of blobsToWrite.keys()) persistedMediaKeys.add(key);
  for (const [key, file] of filesToWrite) persistedFiles.set(key, file);

  return summary;
}

/** Cheap metadata read for the "resume" prompt - does not touch media. */
export async function getSavedProjectSummary(): Promise<ProjectSummary | null> {
  try {
    return (await readValue<ProjectSummary>(STORE_STATE, "summary")) ?? null;
  } catch {
    return null; // Private browsing, blocked storage, corrupt DB - just don't offer resume
  }
}

export async function saveCurrentStep(step: AppStep): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_STATE, "readwrite");
    tx.objectStore(STORE_STATE).put(step, "step");
    await transactionDone(tx);
  } catch {
    // Losing the step is harmless - the project itself still restores
  }
}

export async function getSavedStep(): Promise<AppStep | null> {
  try {
    return (await readValue<AppStep>(STORE_STATE, "step")) ?? null;
  } catch {
    return null;
  }
}

/**
 * Rebuild a project from IndexedDB, recreating blob URLs for all media.
 * Returns null when nothing is stored.
 */
export async function loadProjectFromDB(): Promise<ProjectState | null> {
  const stored = await readValue<SerializedProject>(STORE_STATE, "project");
  if (!stored?.project) return null;

  const db = await openDB();
  const tx = db.transaction([STORE_MEDIA, STORE_FILES], "readonly");
  const mediaStore = tx.objectStore(STORE_MEDIA);
  const fileStore = tx.objectStore(STORE_FILES);

  const [mediaKeys, mediaBlobs, audio, srt, style] = await Promise.all([
    promisifyRequest(mediaStore.getAllKeys()),
    promisifyRequest(mediaStore.getAll()),
    promisifyRequest<File | undefined>(fileStore.get("audio")),
    promisifyRequest<File | undefined>(fileStore.get("srt")),
    promisifyRequest<File | undefined>(fileStore.get("style")),
  ]);

  const blobsByKey = new Map<string, Blob>();
  mediaKeys.forEach((key, index) => {
    if (typeof key === "string") blobsByKey.set(key, mediaBlobs[index] as Blob);
  });

  /** Turn a stored marker back into a live blob URL. */
  const rehydrate = (
    path: string | undefined,
    meta: { groupId?: string; versionLabel?: string }
  ): string | undefined => {
    if (!path?.startsWith(IDB_PREFIX)) return path;

    const blob = blobsByKey.get(path.slice(IDB_PREFIX.length));
    return blob ? createBlobURL(blob, meta) : undefined;
  };

  const project = stored.project;

  // One blob URL per stored record, shared across versions and across the
  // groups that reuse them - mirrors how the URLs were shared before the reload
  const urlByPath = new Map<string, string>();

  const sceneGroups = project.sceneGroups?.map((group) => {
    const urlFor = (path: string | undefined, versionLabel?: string) => {
      if (!path?.startsWith(IDB_PREFIX)) return path;

      const existing = urlByPath.get(path);
      if (existing) return existing;

      const url = rehydrate(path, { groupId: group.id, versionLabel });
      if (url) urlByPath.set(path, url);
      return url;
    };

    const mediaVersions = group.mediaVersions
      ?.map((version) => ({ ...version, path: urlFor(version.path, version.label) ?? "" }))
      .filter((version) => version.path !== "");

    return { ...group, mediaVersions, imagePath: urlFor(group.imagePath) };
  });

  // Reused groups point at the original group's media, which lives under the
  // original's key - relink them after every group has its URLs.
  const byId = new Map(sceneGroups?.map((group) => [group.id, group]) ?? []);
  const relinkedGroups = sceneGroups?.map((group) => {
    if (!group.isReusedGroup || !group.originalGroupId || group.imagePath) return group;

    const original = byId.get(group.originalGroupId);
    return original
      ? { ...group, imagePath: original.imagePath, activeMediaId: original.activeMediaId }
      : group;
  });

  const outroConfig = project.outroConfig
    ? {
        ...project.outroConfig,
        githubQrImage: rehydrate(project.outroConfig.githubQrImage, { versionLabel: "qr_github" }),
        bitcoinQrImage: rehydrate(project.outroConfig.bitcoinQrImage, {
          versionLabel: "qr_bitcoin",
        }),
      }
    : undefined;

  // Everything restored is already in storage - don't rewrite it on the next save
  blobsByKey.forEach((_blob, key) => persistedMediaKeys.add(key));
  if (audio) persistedFiles.set("audio", audio);
  if (srt) persistedFiles.set("srt", srt);
  if (style) persistedFiles.set("style", style);

  return {
    ...project,
    sceneGroups: relinkedGroups,
    outroConfig,
    audioFile: audio,
    srtFile: srt,
    sunoStyleFile: style,
    // apiKey is never stored; the user re-enters it if they generate more
  } as ProjectState;
}

/** Forget the saved project (used by "start fresh"). */
export async function clearSavedProject(): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction([STORE_STATE, STORE_MEDIA, STORE_FILES], "readwrite");
    tx.objectStore(STORE_STATE).clear();
    tx.objectStore(STORE_MEDIA).clear();
    tx.objectStore(STORE_FILES).clear();
    await transactionDone(tx);
  } finally {
    persistedMediaKeys.clear();
    persistedFiles.clear();
  }
}

/** True when the browser gives us IndexedDB at all (private modes may not). */
export const isStorageAvailable = (): boolean =>
  typeof indexedDB !== "undefined" && indexedDB !== null;
