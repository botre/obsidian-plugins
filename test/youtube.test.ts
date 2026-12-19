import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  embedUrl,
  findLinks,
  formatTime,
  parseTime,
  parseVideo,
  readVideo,
  videoAt,
  watchUrl,
} from "../plugins/youtube/parse.ts";
import { readMessage } from "../plugins/youtube/guest.ts";

describe("YouTube", () => {
  const ID = "vMqDIi10z4k";
  const video = (id: string | null, start = 0, list: string | null = null) => ({ id, list, start });

  test("every kind of video address gives its id", () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?feature=share&v=${ID}`,
      `http://m.youtube.com/watch?v=${ID}`,
      `https://music.youtube.com/watch?v=${ID}`,
      `https://youtu.be/${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `https://www.youtube.com/live/${ID}?si=abc`,
      `https://www.youtube.com/v/${ID}`,
      ` https://youtu.be/${ID} `,
    ])
      assert.deepEqual(parseVideo(url), video(ID), url);
  });

  test("ids with dashes and underscores are kept", () => {
    assert.equal(parseVideo("https://www.youtube.com/watch?v=-RVdk5kLB4M")?.id, "-RVdk5kLB4M");
    assert.equal(parseVideo("https://www.youtube.com/watch?v=7l_aIecS76I")?.id, "7l_aIecS76I");
  });

  test("other addresses are not videos", () => {
    for (const url of [
      "https://example.com/watch?v=vMqDIi10z4k",
      "https://www.youtube.com/",
      "https://www.youtube.com/@LachlanGiles",
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/watch",
      "https://notyoutube.com/watch?v=vMqDIi10z4k",
      "ftp://youtu.be/vMqDIi10z4k",
      "youtube.com/watch?v=vMqDIi10z4k",
      "not a link",
    ])
      assert.equal(parseVideo(url), null, url);
  });

  test("start times come from t, start or the fragment", () => {
    assert.equal(parseVideo(`https://www.youtube.com/watch?v=${ID}&t=39s`)?.start, 39);
    assert.equal(parseVideo(`https://youtu.be/${ID}?t=39`)?.start, 39);
    assert.equal(parseVideo(`https://youtu.be/${ID}?t=1m30s`)?.start, 90);
    assert.equal(parseVideo(`https://www.youtube.com/embed/${ID}?start=125`)?.start, 125);
    assert.equal(parseVideo(`https://www.youtube.com/watch?v=${ID}#t=1h2m3s`)?.start, 3723);
    assert.equal(parseVideo(`https://www.youtube.com/watch?v=${ID}&t=nonsense`)?.start, 0);
  });

  test("times are read in every common form", () => {
    assert.equal(parseTime(null), 0);
    assert.equal(parseTime("90"), 90);
    assert.equal(parseTime("90s"), 90);
    assert.equal(parseTime("12.7"), 12);
    assert.equal(parseTime("2m"), 120);
    assert.equal(parseTime("1h"), 3600);
    assert.equal(parseTime("1h2m3s"), 3723);
    assert.equal(parseTime("1:30"), 90);
    assert.equal(parseTime("1:02:03"), 3723);
    assert.equal(parseTime("abc"), 0);
  });

  test("playlists play from the start, or from the video in the address", () => {
    assert.deepEqual(parseVideo("https://www.youtube.com/playlist?list=PL123"), video(null, 0, "PL123"));
    assert.deepEqual(
      parseVideo(`https://www.youtube.com/watch?v=${ID}&list=PL123&index=2&t=5`),
      video(ID, 5, "PL123"),
    );
    assert.deepEqual(
      parseVideo("https://www.youtube.com/embed/videoseries?list=PL123"),
      video(null, 0, "PL123"),
    );
    assert.equal(parseVideo("https://www.youtube.com/playlist"), null);
  });

  test("the player and browser addresses carry the start and the playlist", () => {
    assert.equal(
      embedUrl(video(ID, 39)),
      `https://www.youtube-nocookie.com/embed/${ID}?rel=0&playsinline=1&start=39`,
    );
    assert.equal(
      embedUrl(video(null, 0, "PL1")),
      "https://www.youtube-nocookie.com/embed/videoseries?rel=0&playsinline=1&list=PL1",
    );
    assert.equal(watchUrl(video(ID, 39)), `https://www.youtube.com/watch?v=${ID}&t=39s`);
    assert.equal(watchUrl(video(ID), 61.8), `https://www.youtube.com/watch?v=${ID}&t=61s`);
    assert.equal(watchUrl(video(null, 0, "PL1")), "https://www.youtube.com/playlist?list=PL1");
  });

  test("links are found as Markdown links and bare addresses", () => {
    const line = `- Dog Bar [link](https://www.youtube.com/watch?v=${ID}), see https://youtu.be/${ID}?t=5.`;
    const markdown = `[link](https://www.youtube.com/watch?v=${ID})`;
    const bare = `https://youtu.be/${ID}?t=5`;
    const at = line.indexOf(markdown);
    assert.deepEqual(findLinks(line), [
      { url: `https://www.youtube.com/watch?v=${ID}`, from: at, to: at + markdown.length },
      { url: bare, from: line.indexOf(bare), to: line.indexOf(bare) + bare.length },
    ]);
    assert.deepEqual(findLinks('[a](<https://youtu.be/x> "title")')[0].url, "https://youtu.be/x");
    assert.deepEqual(findLinks("<https://youtu.be/abc>")[0].url, "https://youtu.be/abc");
  });

  test("the video under the cursor is the one whose link covers it", () => {
    const first = `https://youtu.be/${ID}`;
    const second = "https://www.youtube.com/watch?v=xRKJFoxpG5I&t=39s";
    const line = `[One](${first}) and [Two](${second})`;
    assert.equal(videoAt(line, 2)?.id, ID);
    assert.deepEqual(videoAt(line, line.length - 1), video("xRKJFoxpG5I", 39));
    assert.equal(videoAt(line, line.indexOf("and")), null);
    assert.equal(videoAt(line, line.indexOf("and"), true), null);
    assert.equal(videoAt(`Watch [this](${first}) tonight`, 0, true)?.id, ID);
    assert.equal(videoAt(`Watch [this](${first}) tonight`, 0), null);
    assert.equal(videoAt("[Docs](https://example.com)", 2, true), null);
  });

  test("times are shown as minutes and seconds", () => {
    assert.equal(formatTime(0), "0:00");
    assert.equal(formatTime(65.9), "1:05");
    assert.equal(formatTime(3725), "1:02:05");
  });

  test("a saved video is read back, and anything else is dropped", () => {
    assert.deepEqual(readVideo(video(ID, 42)), video(ID, 42));
    assert.deepEqual(readVideo(video(null, 0, "PL1")), video(null, 0, "PL1"));
    assert.deepEqual(readVideo({ id: ID, list: null, start: "9" }), video(ID));
    assert.deepEqual(readVideo({ id: ID, list: null, start: -5 }), video(ID));
    for (const value of [
      null,
      "x",
      {},
      video(null),
      { id: 42, list: null, start: 0 },
      video("not an id"),
      video(`${ID}/../x`),
    ])
      assert.equal(readVideo(value), null, JSON.stringify(value));
  });

  test("the player page's messages are read, and anything else is ignored", () => {
    const state = { time: 3, rate: 1, paused: false, a: 1, b: null, error: null };
    assert.deepEqual(readMessage(JSON.stringify({ kind: "state", state })), { kind: "state", state });
    assert.deepEqual(readMessage('{"kind":"key","key":"h"}'), { kind: "key", key: "h" });
    for (const text of [
      "not json",
      "null",
      '{"kind":"key"}',
      '{"kind":"other","key":"h"}',
      JSON.stringify({ kind: "state", state: { ...state, paused: "no" } }),
      JSON.stringify({ kind: "state", state: { ...state, error: 1 } }),
    ])
      assert.equal(readMessage(text), null, text);
  });
});
