import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractStyleElements,
  generateImagePrompt,
  parseSRT,
  parseTimestamp,
  srtToProjectData,
} from "./srt-parser";

const TWO_CUES = [
  "1",
  "00:00:01,000 --> 00:00:04,000",
  "first line of the cue",
  "second line of the cue",
  "",
  "2",
  "00:00:04,000 --> 00:00:08,500",
  "another lyric",
  "",
].join("\n");

const TWO_SEGMENTS = [
  { start: 1, end: 4, duration: 3, text: "first line of the cue second line of the cue" },
  { start: 4, end: 8.5, duration: 4.5, text: "another lyric" },
];

const texts = (srt: string) => parseSRT(srt).map((s) => s.text);

test("C8: LF, CRLF and lone CR give the same segments with no carriage return", () => {
  const lf = parseSRT(TWO_CUES);
  assert.deepEqual(lf, TWO_SEGMENTS);
  for (const ending of ["\r\n", "\r"]) {
    const other = parseSRT(TWO_CUES.replace(/\n/g, ending));
    assert.deepEqual(other, lf);
    assert.ok(other.every((s) => !s.text.includes("\r")));
  }
});

test("C9: a leading byte-order mark changes nothing", () => {
  assert.deepEqual(parseSRT("\uFEFF" + TWO_CUES), parseSRT(TWO_CUES));
  assert.deepEqual(parseSRT("\uFEFF" + TWO_CUES.replace(/\n/g, "\r\n")), TWO_SEGMENTS);
});

test("C10: parseTimestamp accepts dot and multi- or one-digit hours", () => {
  assert.equal(parseTimestamp("00:00:05.250"), 5.25);
  assert.equal(parseTimestamp("0:00:05,250"), 5.25);
  assert.equal(parseTimestamp("1:02:03.004"), 3723.004);
  assert.equal(parseTimestamp("100:00:00,000"), 360000);
});

test("C10: parseTimestamp returns 0 for unparseable input", () => {
  for (const bad of ["", "abc", "00:05,000", "00:00:05", "00:00:05,25", "00:00:05,2500", "00:0:05,000"]) {
    assert.equal(parseTimestamp(bad), 0, bad);
  }
});

test("C10: full cues using dot and one-digit hour forms have the right times", () => {
  assert.deepEqual(parseSRT("1\n00:00:05.250 --> 0:00:07,750\nhello"), [
    { start: 5.25, end: 7.75, duration: 2.5, text: "hello" },
  ]);
  const [cue] = parseSRT("1:02:03.004 --> 1:02:05.004\nhello");
  assert.equal(cue.start, 3723.004);
  assert.equal(cue.end, 3725.004);
  assert.ok(Math.abs(cue.duration - 2) < 1e-6);
});

test("trailing cue settings after the end time are ignored", () => {
  assert.deepEqual(parseSRT("00:00:01,000 --> 00:00:02,000 X1:10 X2:20 Y1:5 Y2:9\nhi"), [
    { start: 1, end: 2, duration: 1, text: "hi" },
  ]);
});

test("C11: blank line between timing and text loses nothing", () => {
  const srt = "1\n00:00:01,000 --> 00:00:04,000\n\nfirst\n\n2\n00:00:04,000 --> 00:00:08,000\n\n\nsecond";
  assert.deepEqual(texts(srt), ["first", "second"]);
});

test("C11: blank line inside the text loses nothing", () => {
  const srt = "1\n00:00:01,000 --> 00:00:04,000\nfirst half\n\nsecond half\n\n2\n00:00:04,000 --> 00:00:08,000\nnext";
  assert.deepEqual(texts(srt), ["first half second half", "next"]);
});

test("C11: several blank lines, also whitespace-only, between cues", () => {
  const srt = "1\n00:00:01,000 --> 00:00:04,000\none\n\n\n  \n\n2\n00:00:04,000 --> 00:00:08,000\ntwo\n\n\n\n3\n00:00:08,000 --> 00:00:09,000\nthree\n\n\n";
  assert.deepEqual(texts(srt), ["one", "two", "three"]);
});

test("C12: a lyric of only 1999 is kept in the middle and as the last cue", () => {
  const srt = "1\n00:00:01,000 --> 00:00:04,000\n1999\n\n2\n00:00:04,000 --> 00:00:08,000\nparty\n\n3\n00:00:08,000 --> 00:00:09,000\n1999\n";
  assert.deepEqual(texts(srt), ["1999", "party", "1999"]);
});

test("C13: text on several lines is trimmed and joined with single spaces", () => {
  assert.deepEqual(texts("00:00:01,000 --> 00:00:04,000\n  one  \n\ttwo\nthree "), ["one two three"]);
});

test("lines before the first timing line are ignored", () => {
  assert.deepEqual(texts("WEBVTT\nsome header\n\n1\n00:00:01,000 --> 00:00:04,000\nlyric"), ["lyric"]);
});

test("C14: end before start is repaired to the next cue's start", () => {
  const segments = parseSRT(
    "1\n00:00:10,000 --> 00:00:05,000\nbroken\n\n2\n00:00:12,000 --> 00:00:14,000\nfine"
  );
  assert.deepEqual(segments, [
    { start: 10, end: 12, duration: 2, text: "broken" },
    { start: 12, end: 14, duration: 2, text: "fine" },
  ]);
});

test("C14: end before start on the last cue gives duration 0", () => {
  assert.deepEqual(parseSRT("1\n00:00:10,000 --> 00:00:05,000\nbroken"), [
    { start: 10, end: 10, duration: 0, text: "broken" },
  ]);
});

test("C14: end before start with an earlier next cue gives duration 0 and keeps order", () => {
  const segments = parseSRT(
    "1\n00:00:10,000 --> 00:00:05,000\nbroken\n\n2\n00:00:03,000 --> 00:00:04,000\nearlier"
  );
  assert.deepEqual(segments, [
    { start: 10, end: 10, duration: 0, text: "broken" },
    { start: 3, end: 4, duration: 1, text: "earlier" },
  ]);
});

test("zero-length and overlapping cues are left unchanged", () => {
  const segments = parseSRT(
    "00:00:01,000 --> 00:00:01,000\nzero\n00:00:02,000 --> 00:00:09,000\nlong\n00:00:05,000 --> 00:00:06,000\ninside"
  );
  assert.deepEqual(
    segments.map((s) => [s.start, s.end, s.duration]),
    [[1, 1, 0], [2, 9, 7], [5, 6, 1]]
  );
});

const MALFORMED_TIMINGS = [
  "00:05,000 --> 00:10,000",
  "00:00:05 --> 00:00:10",
  "00:00:05,25 --> 00:00:10,000",
  "00:00:05,000 --> 00:10,000",
  "00:00:05,000 --> later",
];

for (const timing of MALFORMED_TIMINGS) {
  test(`C15: malformed timing "${timing}" drops the cue and leaks no text`, () => {
    const srt = `1\n00:00:01,000 --> 00:00:04,000\ngood one\n\n2\n${timing}\nBADTEXT\n\n3\n00:00:12,000 --> 00:00:14,000\ngood two`;
    assert.deepEqual(parseSRT(srt), [
      { start: 1, end: 4, duration: 3, text: "good one" },
      { start: 12, end: 14, duration: 2, text: "good two" },
    ]);
  });
}

test("C15: a file of only malformed cues throws", () => {
  const srt = "1\n00:05,000 --> 00:10,000\nhello\n\n2\n00:10,000 --> 00:15,000\nworld";
  assert.deepEqual(parseSRT(srt), []);
  assert.throws(() => srtToProjectData(srt), { message: "No segments found in SRT file" });
});

test("a cue with no text is skipped", () => {
  const srt = "1\n00:00:01,000 --> 00:00:04,000\n\n2\n00:00:04,000 --> 00:00:08,000\nkept\n\n3\n00:00:08,000 --> 00:00:09,000\n";
  assert.deepEqual(texts(srt), ["kept"]);
});

test("empty or whitespace-only input gives no segments", () => {
  for (const srt of ["", "   ", "\n\n\r\n \t\n", "\uFEFF"]) {
    assert.deepEqual(parseSRT(srt), []);
  }
});

test("C16: background vocals stay in lyric and leave lyricCleaned and prompt", () => {
  const data = srtToProjectData(
    "1\n00:00:01,000 --> 00:00:04,000\nWe are stardust (stardust, stardust)"
  );
  const [scene] = data.scenes;
  assert.equal(scene.lyric, "We are stardust (stardust, stardust)");
  assert.equal(scene.lyricCleaned, "We are stardust");
  assert.ok(scene.prompt.startsWith("We are stardust"));
  assert.ok(!/[()]|stardust,/.test(scene.prompt));
});

test("C16: bracket markers get abstract or atmosphere prompts", () => {
  const style = extractStyleElements("");
  assert.ok(
    generateImagePrompt("[Chorus]", style).prompt.startsWith("Abstract visual interpretation of the music")
  );
  assert.ok(generateImagePrompt("[Emotional]", style).prompt.startsWith("Emotional atmosphere"));
});
