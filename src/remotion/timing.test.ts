import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  calculateVideoDurationInFrames,
  calculateVideoDurationInSeconds,
  getContentEndSeconds,
  getOutroStartSeconds,
} from "./timing";
import { createOptimizedSceneGroups } from "../lib/scene-grouper";
import { extractStyleElements, srtToProjectData } from "../lib/srt-parser";
import { OutroConfig, SceneData, SceneGroup, VideoCompositionProps } from "../types";

const scene = (start: number, end: number): SceneData => ({
  sequence: 1,
  start,
  end,
  duration: end - start,
  lyric: "x",
  lyricCleaned: "x",
  prompt: "x",
  filename: "scene_001.jpg",
});

const group = (start: number, end: number): SceneGroup => ({
  id: `${start}-${end}`,
  lyricLineIds: [],
  start,
  end,
  duration: end - start,
  combinedLyrics: "x",
  prompt: "x",
  filename: "scene_group_001.jpg",
  isReusedGroup: false,
  isInstrumental: false,
});

const outro = (enabled: boolean): OutroConfig => ({
  enabled,
  duration: 20,
  appName: "app",
  githubUrl: "url",
  aiCredits: "credits",
});

const props = (extra: Partial<VideoCompositionProps> = {}): VideoCompositionProps => ({
  scenes: [],
  audioPath: null,
  ...extra,
});

test("C26: content end is the latest group end, even out of order", () => {
  const p = props({
    useGrouping: true,
    sceneGroups: [group(10, 40), group(0, 5), group(5, 10)],
    scenes: [scene(0, 99)],
  });
  assert.equal(getContentEndSeconds(p), 40);
});

test("C26: scenes are used when useGrouping is false", () => {
  const p = props({
    useGrouping: false,
    sceneGroups: [group(0, 99)],
    scenes: [scene(10, 30), scene(0, 5)],
  });
  assert.equal(getContentEndSeconds(p), 30);
});

test("C26: no content gives 0", () => {
  assert.equal(getContentEndSeconds(props()), 0);
  assert.equal(getContentEndSeconds(props({ useGrouping: true, sceneGroups: [] })), 0);
});

test("C27: duration adds 0.5 s, and the outro only when enabled", () => {
  const scenes = [scene(0, 10)];
  assert.equal(calculateVideoDurationInSeconds(props({ scenes })), 10.5);
  assert.equal(calculateVideoDurationInSeconds(props({ scenes, outroConfig: outro(false) })), 10.5);
  assert.equal(calculateVideoDurationInSeconds(props({ scenes, outroConfig: outro(true) })), 30.5);
  assert.equal(getOutroStartSeconds(props({ scenes, outroConfig: outro(true) })), 10.5);
});

test("C27: no content gives 60 s, 1800 frames", () => {
  assert.equal(calculateVideoDurationInSeconds(props()), 60);
  assert.equal(calculateVideoDurationInFrames(props()), 1800);
});

test("C28: example_song.srt gives 115 s of content and 3465 frames", () => {
  const data = srtToProjectData(
    readFileSync(join(__dirname, "../../example_song.srt"), "utf8")
  );
  const { sceneGroups, lyricLines } = createOptimizedSceneGroups(
    data.scenes,
    extractStyleElements("")
  );
  const p = props({ scenes: data.scenes, sceneGroups, lyricLines, useGrouping: true });
  assert.equal(getContentEndSeconds(p), 115);
  assert.equal(calculateVideoDurationInFrames(p), 3465);
});
