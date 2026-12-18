// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { EvidenceLogs, TimelineEventLogs } from "config/contracts/events";
import type { Evidence } from "model/Evidence";
import { formatTimelineEvents } from "./transaction";

const PARTY = "0x1111111111111111111111111111111111111111";
const FILE_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/file.pdf";
const evidenceLog = {
  eventName: "Evidence",
  transactionHash: "0xbb",
  blockNumber: 2n,
  args: { _party: PARTY, _evidence: "/ipfs/x" },
};

//Formats one Evidence event whose fetched content is `evidence`.
const formatEvidence = (evidence: Evidence | null) =>
  formatTimelineEvents(
    [evidenceLog] as unknown as TimelineEventLogs,
    [evidenceLog] as unknown as EvidenceLogs,
    [evidence],
    [1700000000n],
    PARTY,
    PARTY,
    "ETH",
    18,
    1
  )[0];

describe("formatTimelineEvents evidence", () => {
  it("quotes the evidence name and links its file", () => {
    expect(
      formatEvidence({ name: "Invoice", fileURI: FILE_URI })
    ).toMatchObject({
      title: '0x1111...1111 submitted "Invoice" as evidence',
      evidenceURI: FILE_URI,
    });
  });

  it("shows evidence that failed to load without a name or link", () => {
    const event = formatEvidence(null);
    expect(event?.title).toBe("0x1111...1111 submitted evidence");
    expect(event?.evidenceURI).toBeUndefined();
  });

  it("quotes the name of evidence whose file was dropped", () => {
    const event = formatEvidence({ name: "Invoice" });
    expect(event?.title).toBe('0x1111...1111 submitted "Invoice" as evidence');
    expect(event?.evidenceURI).toBeUndefined();
  });

  it.each([undefined, ""])(
    "does not quote a missing or empty name (%j) and keeps the link",
    (name) => {
      expect(formatEvidence({ name, fileURI: FILE_URI })).toMatchObject({
        title: "0x1111...1111 submitted evidence",
        evidenceURI: FILE_URI,
      });
    }
  );

  //Callers should pass checked evidence, but an unchecked name must not fail the page.
  it.each([`{"toString":1}`, `[{"toString":1}]`, "{}", "5"])(
    "does not quote a name of %s and keeps the link",
    (json) => {
      const event = formatEvidence({
        name: JSON.parse(json),
        fileURI: FILE_URI,
      });
      expect(event?.title).toBe("0x1111...1111 submitted evidence");
      expect(event?.evidenceURI).toBe(FILE_URI);
    }
  );
});
