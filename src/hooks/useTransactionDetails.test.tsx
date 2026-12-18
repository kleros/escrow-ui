import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTransactionDetails } from "./useTransactionDetails";

const SENDER = "0x1111111111111111111111111111111111111111";
const RECEIVER = "0x2222222222222222222222222222222222222222";
const TERMS_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/terms.json";
const JSON_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/evidence.json";
const FILE_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/file.pdf";

//Fetches the evidence JSON: its parsed body, or a rejection when it fails to load.
let fetchEvidenceJson: () => Promise<unknown>;

vi.mock("wagmi", () => ({
  useClient: () => ({}),
  useAccount: () => ({ chainId: 1 }),
}));

vi.mock("utils/ipfs", () => ({
  ipfsFetch: (uri: string) =>
    uri === TERMS_URI
      ? Promise.resolve({
          title: "Logo design",
          description: "Deliver the logo files.",
          amount: "1",
          timeout: 100,
          extraData: {},
        })
      : fetchEvidenceJson(),
}));

//One escrow with no dispute: created in block 1, then one Evidence event from the sender in block 2.
vi.mock("viem/actions", () => ({
  readContract: (_: unknown, { functionName }: { functionName: string }) => {
    switch (functionName) {
      case "transactions":
        //sender, receiver, amount, timeoutPayment, disputeId, senderFee, receiverFee, lastInteraction, status (NoDispute)
        return Promise.resolve([
          SENDER,
          RECEIVER,
          10n ** 18n,
          100n,
          0n,
          0n,
          0n,
          1700000000n,
          0,
        ]);
      case "arbitrator":
        return Promise.resolve("0x3333333333333333333333333333333333333333");
      case "arbitratorExtraData":
        return Promise.resolve("0x");
      default:
        return Promise.resolve(1n);
    }
  },
  getLogs: (_: unknown, { event }: { event: { name: string } }) => {
    if (event.name === "MetaEvidence")
      return Promise.resolve([
        {
          eventName: "MetaEvidence",
          blockNumber: 1n,
          transactionHash: "0xaa",
          args: { _metaEvidenceID: 1n, _evidence: TERMS_URI },
        },
      ]);
    if (event.name === "Evidence")
      return Promise.resolve([
        {
          eventName: "Evidence",
          blockNumber: 2n,
          transactionHash: "0xbb",
          args: {
            _party: SENDER,
            _evidenceGroupID: 1n,
            _evidence: JSON_URI,
          },
        },
      ]);
    return Promise.resolve([]);
  },
  getBlock: () => Promise.resolve({ timestamp: 1700000000n }),
}));

//Loads escrow 1 and returns its Evidence timeline event. Fails the test if the query errors.
async function loadEvidenceEvent(fetchEvidence: () => Promise<unknown>) {
  fetchEvidenceJson = fetchEvidence;
  //No retries, so a failing query fails at once instead of after react-query's backoff.
  //No garbage-collection timer, so no timer is left running after the test.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const { result } = renderHook(
    () =>
      useTransactionDetails({
        id: 1n,
        contractAddress: "0x0d67440946949fe293b45c52efd8a9b3d51e2522",
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    }
  );
  await waitFor(() => expect(result.current.status).not.toBe("pending"));
  expect(result.current.error).toBeNull();
  return result.current.data?.timeline[1];
}

describe("useTransactionDetails evidence", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns valid evidence with its name and file", async () => {
    expect(
      await loadEvidenceEvent(() =>
        Promise.resolve({
          name: "Invoice",
          description: "Paid",
          fileURI: FILE_URI,
        })
      )
    ).toMatchObject({
      title: '0x1111...1111 submitted "Invoice" as evidence',
      evidenceURI: FILE_URI,
    });
  });

  it("links text evidence with no file to its own JSON", async () => {
    expect(
      await loadEvidenceEvent(() =>
        Promise.resolve({ name: "Note", description: "Paid" })
      )
    ).toMatchObject({
      title: '0x1111...1111 submitted "Note" as evidence',
      evidenceURI: JSON_URI,
    });
  });

  //Either party can submit evidence. One wrong-typed field must not hide the escrow from everyone,
  //and only that field is dropped: a bad name keeps the file, a bad file keeps the name.
  //src/utils/evidence.test.ts covers the other wrong-typed values.
  it.each([
    [`{"name":{"toString":1},"fileURI":"${FILE_URI}"}`, undefined, FILE_URI],
    [`{"name":"Invoice","fileURI":{"toString":1}}`, "Invoice", undefined],
    [`{"name":{"toString":1},"fileURI":1}`, undefined, undefined],
  ])(
    "still loads the escrow when the evidence JSON is %s",
    async (json, name, evidenceURI) => {
      const event = await loadEvidenceEvent(() =>
        Promise.resolve(JSON.parse(json))
      );

      expect(event?.title).toBe(
        name
          ? `0x1111...1111 submitted "${name}" as evidence`
          : "0x1111...1111 submitted evidence"
      );
      expect(event?.evidenceURI).toBe(evidenceURI);
    }
  );

  it.each([`[{"name":"Invoice"}]`, "1", "null"])(
    "returns evidence JSON %s, which is not an object, like evidence that failed to load",
    async (json) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const unreadable = await loadEvidenceEvent(() =>
        Promise.resolve(JSON.parse(json))
      );
      const failedToLoad = await loadEvidenceEvent(() =>
        Promise.reject(new Error("IPFS fetch failed with status 500"))
      );

      expect(console.error).toHaveBeenCalledWith(
        `Evidence ${JSON_URI} is not in the expected format`
      );
      expect(unreadable).toEqual(failedToLoad);
      expect(unreadable).toMatchObject({
        title: "0x1111...1111 submitted evidence",
      });
      expect(unreadable?.evidenceURI).toBeUndefined();
    }
  );
});
