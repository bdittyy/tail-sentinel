import { describe, expect, it } from "vitest";

import { displayParts, relativeTime, roundLongDecimal, scoreTone } from "./display.js";

const now = Date.parse("2026-12-03T18:30:00Z");

describe("display formatter", () => {
  it("turns an ISO timestamp into a relative label and keeps the UTC title", () => {
    const when = relativeTime("2026-12-03T18:28:00Z", now);
    expect(when?.label).toBe("2m ago");
    expect(when?.title).toBe("2026-12-03 18:28:00 UTC");
    expect(relativeTime("2026-12-02T21:30:00Z", now)?.label).toBe("21h ago");
  });

  it("rounds long decimals to one place and does not flatten a tiny price to zero", () => {
    expect(roundLongDecimal("7.106493506493507")).toBe("7.1");
    expect(roundLongDecimal("354.59")).toBe("354.6");
    expect(roundLongDecimal("69300.72")).toBe("69300.7");
    expect(roundLongDecimal("0.00002465374031")).not.toBe("0.0");
    const parts = displayParts("The pool was created very recently on 2026-12-02T21:13:29Z.", now);
    expect(parts.map((part) => (part.kind === "text" ? part.value : part.label)).join("")).toBe(
      "The pool was created very recently (21h ago).",
    );
    const time = parts.find((part) => part.kind === "time");
    expect(time && time.kind === "time" ? time.title : "").toBe("2026-12-02 21:13:29 UTC");
    expect(displayParts("The pool was created at 2026-12-02T21:14:24Z, meaning it is new.", now).map((part) => (part.kind === "text" ? part.value : part.label)).join("")).toBe(
      "The pool was created 21h ago, meaning it is new.",
    );
    expect(displayParts("created, on 2026-12-02T21:13:29Z", now).map((part) => (part.kind === "text" ? part.value : part.label)).join("")).toBe(
      "created 21h ago",
    );
    expect(roundLongDecimal("7.106493506493507")).toBe("7.1");
  });

  it("treats a higher score as better for the reader", () => {
    expect(scoreTone(100)).toBe("good");
    expect(scoreTone(70)).toBe("good");
    expect(scoreTone(55)).toBe("mid");
    expect(scoreTone(35)).toBe("bad");
  });
});
