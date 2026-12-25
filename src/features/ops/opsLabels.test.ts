import { describe, expect, it } from "vitest";
import { countryLabel, dateLabel, dateTimeLabel, documentLabel, genderLabel, selfieLabel } from "./opsLabels";

describe("staff review labels", () => {
  it("names documents, countries and selfies in plain words", () => {
    expect(documentLabel("ghana-card")).toBe("Ghana Card");
    expect(documentLabel(null)).toBe("Not chosen");
    expect(countryLabel("GH")).toBe("Ghana");
    expect(selfieLabel("camera")).toBe("Live camera");
    expect(genderLabel("female")).toBe("Female");
  });
  it("shows a date of birth without moving it a day", () => {
    expect(dateLabel("1993-04-15")).toBe("15 Apr 1993");
  });
  it("shows times in Ghana time", () => {
    expect(dateTimeLabel("2026-12-25T14:05:00Z")).toBe("25 Dec 2026, 14:05");
  });
});
