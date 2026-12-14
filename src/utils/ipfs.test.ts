// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { isContentAddressed, toGatewayUrl, toStoredIpfsUrl } from "./ipfs";

vi.mock("config/ipfs", () => ({ IPFS_GATEWAY_URL: "https://ipfs.example" }));

const CID = "QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o";
const GATEWAY = "https://cdn.kleros.link";
const CIDV0 = CID;
const CIDV1 = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

describe("toStoredIpfsUrl", () => {
  it.each([
    [`/ipfs/${CID}/terms.pdf`, `https://ipfs.example/ipfs/${CID}/terms.pdf`],
    [`ipfs://${CID}`, `https://ipfs.example/ipfs/${CID}`],
    [CID, `https://ipfs.example/ipfs/${CID}`],
    [`fs:/ipfs/${CID}`, `https://ipfs.example/ipfs/${CID}`],
    [`https://ipfs.io/ipfs/${CID}/a.pdf`, `https://cdn.kleros.link/ipfs/${CID}/a.pdf`],
  ])("links %s", (input, expected) => {
    expect(toStoredIpfsUrl(input)).toBe(expected);
  });

  it.each([
    "https://other.example/terms.pdf",
    "http://other.example/terms.pdf",
    "javascript:alert(1)",
    "/ipfs/not-a-cid",
    `/ipfs/${CID}/../../ipns/x`,
    `/ipfs/${CID}/a..%2F..%2Fx`,
    "",
    undefined,
  ])("does not link %s", (input) => {
    expect(toStoredIpfsUrl(input)).toBeNull();
  });
});

describe("toGatewayUrl", () => {
  it.each([
    [`/ipfs/${CIDV0}/logo.png`, `${GATEWAY}/ipfs/${CIDV0}/logo.png`],
    [`ipfs://${CIDV0}`, `${GATEWAY}/ipfs/${CIDV0}`],
    [`ipfs/${CIDV1}`, `${GATEWAY}/ipfs/${CIDV1}`],
    [`https://ipfs.io/ipfs/${CIDV0}/a.png`, `${GATEWAY}/ipfs/${CIDV0}/a.png`],
    [`ipfs://ipfs/${CIDV0}`, `${GATEWAY}/ipfs/${CIDV0}`],
    [`ipfs://${CIDV0}?filename=a.png`, `${GATEWAY}/ipfs/${CIDV0}`],
    [`ipfs://${CIDV0}/a.png#x`, `${GATEWAY}/ipfs/${CIDV0}/a.png`],
  ])("maps %s to the gateway", (input, expected) => {
    expect(toGatewayUrl(input)).toBe(expected);
  });

  it("strips an ipfs:// query that contains a line break", () => {
    expect(toGatewayUrl(`ipfs://${CIDV0}/a.png?x\ny`)).toBe(`${GATEWAY}/ipfs/${CIDV0}/a.png`);
  });

  it("strips a long query from an ipfs:// URI in linear time", () => {
    const query = "?".repeat(200_000) + "\nx";
    const start = performance.now();
    expect(toGatewayUrl(`ipfs://${CIDV0}${query}`)).toBe(`${GATEWAY}/ipfs/${CIDV0}`);
    expect(toGatewayUrl(`ipfs://${query}`)).toBeNull();
    //A backtracking pattern takes many seconds here; a linear scan takes a few milliseconds.
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("returns null when the browser cannot parse the gateway URL", () => {
    //Firefox's URL constructor throws for URLs over 1 MiB; Node's does not, so simulate that limit.
    const NativeURL = URL;
    vi.stubGlobal(
      "URL",
      class extends NativeURL {
        constructor(url: string | URL, base?: string | URL) {
          if (String(url).length > 1000) throw new TypeError("URL too long");
          super(url, base);
        }
      }
    );
    try {
      expect(toGatewayUrl(`/ipfs/${CIDV0}/${"a".repeat(2000)}`)).toBeNull();
      expect(toGatewayUrl(`ipfs://${CIDV0}/${"a".repeat(2000)}?x`)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ".evil.example/x.png",
    "@evil.example/x.png",
    "https://evil.example/x.png",
    "//evil.example/x",
    "javascript:alert(1)",
    "data:text/html,x",
    "/ipfs/short/x",
    `/ipfs/${CIDV0}/../../x`,
    `/ipfs/${CIDV0}/../${CIDV0}XX`,
    `/ipfs/${CIDV0}/../../ipns/${CIDV0}`,
    `/ipfs/${CIDV0}/a..%2F..%2Fx`,
    `/ipfs/${CIDV0}@evil.example`,
    `/ipfs/${CIDV0}?x=1`,
    "",
    undefined,
    "https://evil.example/not-ipfs/x",
  ])("rejects %s", (input) => {
    expect(toGatewayUrl(input)).toBeNull();
  });
});

describe("stored values of extreme size", () => {
  const huge = "b" + "a".repeat(6_000_000);

  it("refuses a 6,000,000-character CID without throwing", () => {
    expect(() => isContentAddressed(huge)).not.toThrow();
    expect(isContentAddressed(huge)).toBe(false);
    expect(toStoredIpfsUrl(huge)).toBeNull();
    expect(toGatewayUrl(`ipfs://${huge}`)).toBeNull();
  });

  it("refuses a gateway URL whose CID has 6,000,000 characters without throwing", () => {
    expect(toGatewayUrl(`https://ipfs.io/ipfs/${huge}`)).toBeNull();
  });

  it("refuses a CID over 200 characters and keeps one at 200", () => {
    const at200 = "b" + "a".repeat(199);
    expect(toGatewayUrl(`ipfs://${at200}`)).toBe(`${GATEWAY}/ipfs/${at200}`);
    expect(toGatewayUrl(`ipfs://${at200}a`)).toBeNull();
    expect(isContentAddressed(at200)).toBe(true);
    expect(isContentAddressed(`${at200}a`)).toBe(false);
  });
});

describe("URLs with credentials", () => {
  it.each([
    `https://user:secret@ipfs.io/ipfs/${CIDV0}`,
    `https://user@ipfs.io/ipfs/${CIDV0}`,
    `https://:secret@ipfs.io/ipfs/${CIDV0}`,
  ])("does not map %s to the gateway", (input) => {
    expect(toGatewayUrl(input)).toBeNull();
    expect(toStoredIpfsUrl(input)).toBeNull();
  });
});
