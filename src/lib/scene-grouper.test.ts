import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createGapGroups,
  createOptimizedSceneGroups,
  detectRepeatedLyrics,
  detectTimelineGaps,
  isStructuralMarker,
} from "./scene-grouper";
import { extractStyleElements, srtToProjectData } from "./srt-parser";
import { LyricLine, SceneGroup } from "../types";

type Cue = [start: number, end: number, text: string];

const style = extractStyleElements("");

const stamp = (seconds: number): string => {
  const ms = Math.round(seconds * 1000);
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};

const toSrt = (cues: Cue[]): string =>
  cues.map(([s, e, t], i) => `${i + 1}\n${stamp(s)} --> ${stamp(e)}\n${t}\n`).join("\n");

const run = (cues: Cue[]) => createOptimizedSceneGroups(srtToProjectData(toSrt(cues)).scenes, style);

const exampleSong = () =>
  createOptimizedSceneGroups(
    srtToProjectData(readFileSync(join(__dirname, "../../example_song.srt"), "utf8")).scenes,
    style
  );

const close = (actual: number, expected: number, what = "time") =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: expected ${expected}, got ${actual}`);

const assertCovers = (groups: SceneGroup[], start: number, end: number) => {
  const sorted = [...groups].sort((a, b) => a.start - b.start);
  assert.ok(sorted.length > 0, "no groups");
  close(sorted[0].start, start, "first start");
  close(sorted[sorted.length - 1].end, end, "last end");
  sorted.forEach((g, i) => {
    close(g.duration, g.end - g.start, "duration");
    if (i > 0) close(g.start, sorted[i - 1].end, `start of group ${i}`);
  });
};

const lines = (cues: Cue[]): LyricLine[] =>
  cues.map(([start, end, lyric], i) => ({
    id: `line-${i}`,
    sequence: i + 1,
    start,
    end,
    duration: end - start,
    lyric,
    lyricCleaned: lyric,
  }));

const paidFields = (groups: SceneGroup[]) =>
  groups.map((g) => ({ combinedLyrics: g.combinedLyrics, prompt: g.prompt, filename: g.filename }));

const groupOf = (result: ReturnType<typeof run>, lineIndex: number): SceneGroup | undefined =>
  result.sceneGroups.find((g) => g.id === result.lyricLines[lineIndex].assignedGroupId);

test("C17: contiguous cues, including short merged ones, are covered", () => {
  const { sceneGroups } = run([
    [2, 3, "one small"],
    [3, 4, "two small"],
    [4, 9, "a much longer line"],
    [9, 10, "short tail"],
    [10, 15, "the final line"],
  ]);
  assertCovers(sceneGroups, 2, 15);
});

test("C17: example_song.srt is covered from first to last cue", () => {
  assertCovers(exampleSong().sceneGroups, 0, 115);
});

const LYRICS: Cue[] = [
  [0, 5, "walking through the morning"],
  [5, 10, "waiting for the evening"],
  [10, 15, "dreaming of the ocean"],
  [15, 20, "sailing to the island"],
];

/** Contiguous song with marker cues of 5 s inserted before the given lyric indexes */
const withMarkers = (inserts: Array<[before: number, marker: string]>) => {
  const merged: Cue[] = [];
  const bare: Cue[] = [];
  const markerIndexes: number[] = [];
  let t = 0;
  for (let i = 0; i <= LYRICS.length; i++) {
    for (const [before, marker] of inserts) {
      if (before !== i) continue;
      markerIndexes.push(merged.length);
      merged.push([t, t + 5, marker]);
      t += 5;
    }
    if (i < LYRICS.length) {
      const cue: Cue = [t, t + 5, LYRICS[i][2]];
      merged.push(cue);
      bare.push(cue);
      t += 5;
    }
  }
  return { merged, bare, markerIndexes, end: t };
};

const PLACEMENTS: Array<[string, Array<[number, string]>]> = [
  ["beginning", [[0, "[Verse]"]]],
  ["middle", [[2, "[Chorus]"]]],
  ["end", [[4, "[Chorus]"]]],
  ["two in a row at the start", [[0, "[Verse]"], [0, "[Pre-Chorus]"]]],
  ["two in a row in the middle", [[2, "[Bridge]"], [2, "[Chorus]"]]],
  ["two in a row at the end", [[4, "[Verse 2]"], [4, "[Hook]"]]],
];

for (const [name, inserts] of PLACEMENTS) {
  test(`C18: standalone marker at ${name} is absorbed without a new image`, () => {
    const song = withMarkers(inserts);
    const result = run(song.merged);
    assertCovers(result.sceneGroups, 0, song.end);
    assert.deepEqual(paidFields(result.sceneGroups), paidFields(run(song.bare).sceneGroups));
    assert.equal(result.sceneGroups.length, LYRICS.length);
    for (const i of song.markerIndexes) {
      const group = groupOf(result, i);
      assert.ok(group, `marker line ${i} has no group`);
      assert.ok(group.lyricLineIds.includes(result.lyricLines[i].id));
    }
  });
}

test("an absorbed marker goes to the front of the next group's line ids", () => {
  const result = run([[0, 5, "[Verse]"], [5, 10, "walking through the morning"]]);
  assert.deepEqual(result.sceneGroups[0].lyricLineIds, result.lyricLines.map((l) => l.id));
});

test("a marker less than 2 s before the next group is absorbed by it", () => {
  const result = run([
    [0, 5, "walking through the morning"],
    [10, 11, "[Chorus]"],
    [12.999, 18, "waiting for the evening"],
  ]);
  close(result.sceneGroups[1].start, 10);
  close(result.sceneGroups[1].duration, 8);
  close(result.sceneGroups[0].end, 5);
});

test("C19: a gap of exactly 2 s after a marker is not crossed", () => {
  // 2.3 - 0.3 is 1.9999999999999998 in floating point
  const result = run([[0, 0.3, "[Verse]"], [2.3, 8, "walking through the morning"]]);
  close(result.sceneGroups[0].start, 2.3);
  assert.equal(result.lyricLines[0].assignedGroupId, undefined);
});

test("C19: marker before a long gap joins the previous group instead", () => {
  const result = run([
    [0, 5, "walking through the morning"],
    [5, 8, "[Chorus]"],
    [20, 25, "waiting for the evening"],
  ]);
  const [first, second] = result.sceneGroups;
  close(first.end, 8);
  close(first.duration, 8);
  close(second.start, 20);
  assert.equal(result.lyricLines[1].assignedGroupId, first.id);
  assert.equal(first.lyricLineIds[first.lyricLineIds.length - 1], result.lyricLines[1].id);
});

test("C19: consecutive markers before a long gap chain onto the previous group", () => {
  const result = run([
    [0, 5, "walking through the morning"],
    [5, 7, "[Verse]"],
    [7, 9, "[Chorus]"],
    [20, 25, "waiting for the evening"],
  ]);
  close(result.sceneGroups[0].end, 9);
  close(result.sceneGroups[1].start, 20);
  assert.equal(result.lyricLines[1].assignedGroupId, result.sceneGroups[0].id);
  assert.equal(result.lyricLines[2].assignedGroupId, result.sceneGroups[0].id);
});

test("a marker 2 s or more from both neighbours stays ungrouped", () => {
  const result = run([
    [0, 5, "walking through the morning"],
    [7, 10, "[Chorus]"],
    [12, 17, "waiting for the evening"],
  ]);
  close(result.sceneGroups[0].end, 5);
  close(result.sceneGroups[1].start, 12);
  assert.equal(result.lyricLines[1].assignedGroupId, undefined);
});

test("a song of only structural markers has no groups", () => {
  assert.deepEqual(run([[0, 5, "[Verse]"], [5, 10, "[Chorus]"]]).sceneGroups, []);
});

test("isStructuralMarker is true only for standalone markers", () => {
  for (const marker of ["[Verse]", "[Chorus]", " [Bridge] ", "[Pre-Chorus]", "[Final Chorus]"]) {
    assert.equal(isStructuralMarker(marker), true, marker);
  }
  for (const other of ["[Chorus] Take me to the universe", "chorus", "[Instrumental]", ""]) {
    assert.equal(isStructuralMarker(other), false, other);
  }
});

for (const length of [9, 12, 30]) {
  test(`C20: a ${length} s instrumental splits into 2 or 3 covering groups`, () => {
    const { sceneGroups } = run([[4, 4 + length, "[Instrumental]"]]);
    assert.ok(sceneGroups.length === 2 || sceneGroups.length === 3, `got ${sceneGroups.length}`);
    assertCovers(sceneGroups, 4, 4 + length);
  });
}

test("C21: lyric groups plus gap groups cover a 10 s break", () => {
  const { lyricLines, sceneGroups } = run([
    [0, 5, "walking through the morning"],
    [5, 10, "waiting for the evening"],
    [20, 25, "dreaming of the ocean"],
  ]);
  const gaps = detectTimelineGaps(lyricLines, sceneGroups);
  const gapGroups = createGapGroups(gaps, style, "photorealistic", { count: sceneGroups.length + 1 });
  assertCovers([...sceneGroups, ...gapGroups], 0, 25);
});

test("C22: a short cue inside a longer one reports no false gap", () => {
  const nested = lines([[0, 10, "long"], [2, 4, "short"], [10, 13, "next"]]);
  assert.deepEqual(detectTimelineGaps(nested, []), []);
});

test("C22: the gap after nested cues starts at the latest end", () => {
  const nested = lines([[0, 10, "long"], [2, 4, "short"], [15, 18, "next"]]);
  assert.deepEqual(detectTimelineGaps(nested, []), [{ start: 10, end: 15, duration: 5 }]);
});

test("gap threshold is 2 s and time before the first item is not reported", () => {
  assert.deepEqual(detectTimelineGaps(lines([[30, 31, "a"], [32.5, 33, "b"]]), []), []);
  assert.deepEqual(detectTimelineGaps(lines([[30, 31, "a"], [33, 34, "b"]]), []), [
    { start: 31, end: 33, duration: 2 },
  ]);
  assert.deepEqual(detectTimelineGaps([], []), []);
});

test("C23: a chorus sung three times has one original and two reused groups", () => {
  const chorus = "take me to the universe";
  const { sceneGroups } = run([
    [0, 5, chorus],
    [5, 10, "walking through the morning"],
    [10, 15, chorus],
    [15, 20, "waiting for the evening"],
    [20, 25, chorus],
  ]);
  const choruses = sceneGroups.filter((g) => g.combinedLyrics === chorus);
  assert.equal(choruses.length, 3);
  assert.equal(choruses[0].isReusedGroup, false);
  const reused = sceneGroups.filter((g) => g.isReusedGroup);
  assert.deepEqual(reused.map((g) => g.id), [choruses[1].id, choruses[2].id]);
  assert.ok(reused.every((g) => g.originalGroupId === choruses[0].id));
  assert.deepEqual(reused.map((g) => [g.start, g.end]), [[10, 15], [20, 25]]);
});

test("C23: example_song.srt has exactly one reused group", () => {
  assert.equal(exampleSong().sceneGroups.filter((g) => g.isReusedGroup).length, 1);
});

const repeats = (a: string, b: string) =>
  detectRepeatedLyrics(lines([[0, 5, a], [5, 10, b]])).size;

test("C24: different non-Latin words are not repeats", () => {
  assert.equal(repeats("愛 forever", "夢 forever"), 0);
});

test("C24: combining marks distinguish lines", () => {
  assert.equal(repeats("की किताब", "का किताब"), 0);
});

test("C24: repeated Cyrillic, CJK and accented lines are recognised", () => {
  assert.equal(repeats("Я люблю тебя", "я люблю тебя!"), 1);
  assert.equal(repeats("愛 forever", "愛 forever"), 1);
  assert.equal(repeats("café del mar", "Café del Mar."), 1);
});

test("C24: case and punctuation are ignored, short lines are not tracked", () => {
  assert.equal(repeats("Hello, World!", "hello world"), 1);
  assert.equal(repeats("la la", "la la"), 0);
});
