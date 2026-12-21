import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hex } from "viem";
import { mainnet } from "viem/chains";
import { REVERTS, tokenCall, type TokenAnswers } from "../test/tokenCall";
import { useTransactionDetails } from "./useTransactionDetails";

const SENDER = "0x1111111111111111111111111111111111111111";
const RECEIVER = "0x2222222222222222222222222222222222222222";
const TERMS_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/terms.json";
const JSON_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/evidence.json";
const FILE_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/file.pdf";

const ETH_CONTRACT = "0x0d67440946949fe293b45c52efd8a9b3d51e2522";
const TOKEN_CONTRACT = "0xC25a0b9681ABF6F090AEd71a8c08fB564b41dab6";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const LAST_INTERACTION = 1700000000;
const NO_TIMEOUT_VALUE_OLD_FRONTEND = 8640000000000000n;
const GOOD_TERMS = {
  title: "Logo design",
  description: "Deliver the logo files.",
  amount: "1",
  timeout: 100,
  extraData: {},
};

//Fetches the evidence JSON: its parsed body, or a rejection when it fails to load.
let fetchEvidenceJson: () => Promise<unknown>;
//The terms file's parsed JSON, or FAILS_TO_LOAD, and the escrow's timeoutPayment on the contract.
const FAILS_TO_LOAD = Symbol("fails to load");
let termsContent: unknown;
let contractTimeout: bigint;
//The amount the token contract holds for the escrow, in token units.
let tokenAmount: bigint;
//How the escrow's token (USDC) answers symbol() and decimals(), and the token reads made, as "address.function".
let tokenAnswers: TokenAnswers;
let tokenReads: string[];

vi.mock("wagmi", () => ({
  useClient: () => ({ chain: mainnet }),
  useAccount: () => ({ chainId: 1 }),
}));

vi.mock("utils/ipfs", () => ({
  ipfsFetch: (uri: string) =>
    uri !== TERMS_URI
      ? fetchEvidenceJson()
      : termsContent === FAILS_TO_LOAD
        ? Promise.reject(new Error("IPFS fetch failed with status 500"))
        : Promise.resolve(termsContent),
}));

//One escrow with no dispute: created in block 1, then one Evidence event from the sender in block 2.
vi.mock("viem/actions", () => ({
  //The token read: one Multicall3 aggregate3 call per token.
  call: (_: unknown, { data }: { data: Hex }) =>
    tokenCall({ [USDC]: tokenAnswers }, tokenReads, data),
  readContract: (
    _: unknown,
    { functionName, address }: { functionName: string; address: string }
  ) => {
    switch (functionName) {
      case "transactions":
        //The token contracts add the token after the amount: 2.5 USDC here.
        if (address === TOKEN_CONTRACT)
          return Promise.resolve([
            SENDER,
            RECEIVER,
            tokenAmount,
            USDC,
            contractTimeout,
            0n,
            0n,
            0n,
            BigInt(LAST_INTERACTION),
            0,
          ]);
        //sender, receiver, amount, timeoutPayment, disputeId, senderFee, receiverFee, lastInteraction, status (NoDispute)
        return Promise.resolve([
          SENDER,
          RECEIVER,
          10n ** 18n,
          contractTimeout,
          0n,
          0n,
          0n,
          BigInt(LAST_INTERACTION),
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

beforeEach(() => {
  termsContent = GOOD_TERMS;
  contractTimeout = 100n;
  tokenAmount = 2500000n;
  tokenAnswers = { symbol: () => "USDC", decimals: () => 6 };
  tokenReads = [];
  fetchEvidenceJson = () => Promise.resolve({ name: "Note" });
});

//Loads escrow 1, on the ETH general court contract by default, and returns the settled query.
async function loadTransaction(contractAddress: `0x${string}` = ETH_CONTRACT) {
  //No retries, so a failing query fails at once instead of after react-query's backoff.
  //No garbage-collection timer, so no timer is left running after the test.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const { result } = renderHook(
    () => useTransactionDetails({ id: 1n, contractAddress }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    }
  );
  await waitFor(() => expect(result.current.status).not.toBe("pending"));
  return result.current;
}

//Loads escrow 1 and returns its Evidence timeline event. Fails the test if the query errors.
async function loadEvidenceEvent(fetchEvidence: () => Promise<unknown>) {
  fetchEvidenceJson = fetchEvidence;
  const { error, data } = await loadTransaction();
  expect(error).toBeNull();
  return data?.timeline[1];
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

describe("useTransactionDetails terms", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  //Hidden as when the file fails to load: no escrow, so the page says "Transaction not found".
  //react-query reports undefined data as an error in both cases; the page ignores it.
  //On main, setting the sender on a primitive threw a TypeError instead, and an array was shown as terms.
  //Falsy primitives already returned early there.
  it.each([`"x"`, "1", "true", "[]", `["Logo design"]`])(
    "finds no escrow when the terms file is %s, as when it fails to load",
    async (json) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      termsContent = FAILS_TO_LOAD;
      const failedToLoad = await loadTransaction();
      termsContent = JSON.parse(json);
      const unreadable = await loadTransaction();

      expect(failedToLoad.data).toBeUndefined();
      expect(failedToLoad.error?.message).toMatch(/data is undefined$/);
      expect(unreadable.data).toBeUndefined();
      expect(unreadable.error).not.toBeInstanceOf(TypeError);
      expect(unreadable.error?.message).toBe(failedToLoad.error?.message);
    }
  );

  it("drops terms fields that are not text and keeps the rest", async () => {
    termsContent = {
      ...GOOD_TERMS,
      title: { a: 1 },
      description: ["Deliver"],
      subCategory: { toString: 1 },
      amount: { value: "1" },
      fileURI: { a: 1 },
    };
    const { error, data } = await loadTransaction();

    expect(error).toBeNull();
    expect(data?.metaEvidence).toMatchObject({
      sender: SENDER,
      receiver: RECEIVER,
      token: { ticker: "ETH", decimals: 18 },
      fileURIBroken: true,
      dueDateBroken: false,
    });
    for (const field of [
      "title",
      "description",
      "subCategory",
      "amount",
      "fileURI",
    ] as const) {
      expect(data?.metaEvidence[field]).toBeUndefined();
    }
    expect(data?.amountInEscrow).toBe("1");
  });

  it("uses ETH for an ETH escrow whatever token the file names", async () => {
    termsContent = { ...GOOD_TERMS, token: { ticker: "PNK", decimals: 6 } };
    const { data } = await loadTransaction();

    expect(data?.metaEvidence.token).toEqual({ ticker: "ETH", decimals: 18 });
    expect(data?.amountInEscrow).toBe("1");
    expect(tokenReads).toEqual([]);
  });

  it("takes the timeout from the contract, not the file", async () => {
    termsContent = { ...GOOD_TERMS, timeout: 100 };
    contractTimeout = 5000n;
    const { data } = await loadTransaction();

    expect(data?.isLegacyTimeout).toBe(false);
    expect(data?.expiryTimestamp).toBe(LAST_INTERACTION + 5000);
  });

  it("takes the timeout from the contract when the file has none", async () => {
    termsContent = { ...GOOD_TERMS, timeout: undefined };
    contractTimeout = 5000n;
    const { data } = await loadTransaction();

    expect(data?.expiryTimestamp).toBe(LAST_INTERACTION + 5000);
  });

  //The old frontend put a placeholder timeout on the contract. The file's timeout is not checked.
  it("falls back to the deadline when the contract has the old frontend's placeholder timeout", async () => {
    termsContent = {
      ...GOOD_TERMS,
      timeout: undefined,
      extraData: { "Due Date (Local Time)": "2026-01-15T10:00:00.000Z" },
    };
    contractTimeout = NO_TIMEOUT_VALUE_OLD_FRONTEND;
    const { data } = await loadTransaction();

    const deadline = Date.parse("2026-01-15T10:00:00.000Z") / 1000;
    expect(data?.isLegacyTimeout).toBe(true);
    expect(data?.deadlineTimestamp).toBe(deadline);
    expect(data?.expiryTimestamp).toBe(deadline);
  });

  it("falls back to the last interaction when the deadline is not a date", async () => {
    termsContent = {
      ...GOOD_TERMS,
      extraData: { "Due Date (Local Time)": "not a date" },
    };
    const { error, data } = await loadTransaction();

    expect(error).toBeNull();
    expect(data?.metaEvidence.dueDate).toBeUndefined();
    expect(data?.metaEvidence.dueDateBroken).toBe(true);
    expect(data?.deadlineTimestamp).toBe(LAST_INTERACTION);
  });

  it.each([[1767000000], [{ a: 1 }]])(
    "falls back to the last interaction when the deadline is %j",
    async (dueDate) => {
      termsContent = {
        ...GOOD_TERMS,
        extraData: { "Due Date (Local Time)": dueDate },
      };
      contractTimeout = NO_TIMEOUT_VALUE_OLD_FRONTEND;
      const { data } = await loadTransaction();

      expect(data?.metaEvidence.dueDateBroken).toBe(true);
      expect(data?.deadlineTimestamp).toBe(LAST_INTERACTION);
      expect(data?.expiryTimestamp).toBe(LAST_INTERACTION);
    }
  );

  describe("on a token contract", () => {
    //The file names another token, with other decimals. The contract's token is read instead.
    it("shows the token the contract holds, not the one the file names", async () => {
      termsContent = {
        ...GOOD_TERMS,
        token: {
          ticker: "FAKE",
          decimals: 0,
          address: "0x4444444444444444444444444444444444444444",
        },
      };
      const { error, data } = await loadTransaction(TOKEN_CONTRACT);

      expect(error).toBeNull();
      expect(data?.metaEvidence.token).toEqual({ ticker: "USDC", decimals: 6 });
      expect(data?.amountInEscrow).toBe("2.5");
      expect(tokenReads.sort()).toEqual([`${USDC}.decimals`, `${USDC}.symbol`]);
    });

    it.each([
      ["has no token", undefined],
      ["has decimals 6.5", { ticker: "USDC", decimals: "6.5" }],
      ["has an empty ticker", { ticker: "", decimals: 6 }],
    ])("shows the escrow when the terms file %s", async (_, token) => {
      termsContent = { ...GOOD_TERMS, token };
      const { error, data } = await loadTransaction(TOKEN_CONTRACT);

      expect(error).toBeNull();
      expect(data?.metaEvidence).toMatchObject({
        title: "Logo design",
        token: { ticker: "USDC", decimals: 6 },
      });
      expect(data?.amountInEscrow).toBe("2.5");
    });

    //The timeout comes after the token on these contracts.
    it("takes the timeout from the contract, not the file", async () => {
      termsContent = { ...GOOD_TERMS, token: { ticker: "USDC", decimals: 6 } };
      contractTimeout = 5000n;
      const { data } = await loadTransaction(TOKEN_CONTRACT);

      expect(data?.isLegacyTimeout).toBe(false);
      expect(data?.expiryTimestamp).toBe(LAST_INTERACTION + 5000);
    });

    //The page says it couldn't load the amounts, and Pay and Reimburse are hidden; the rest still shows.
    it.each(["symbol", "decimals"] as const)(
      "leaves the token and amount unknown when %s() reverts",
      async (functionName) => {
        tokenAnswers[functionName] = () => REVERTS;
        const { error, data } = await loadTransaction(TOKEN_CONTRACT);

        expect(error).toBeNull();
        expect(data?.metaEvidence).toMatchObject({
          title: "Logo design",
          amount: "1",
        });
        expect(data?.metaEvidence.token).toBeUndefined();
        expect(data?.amountInEscrow).toBeUndefined();
        expect(data?.formattedStatus).toBe("Pending");
      }
    );

    it("shows a paid-out escrow as completed when the token is unknown", async () => {
      tokenAnswers.symbol = () => REVERTS;
      tokenAmount = 0n;
      const { data } = await loadTransaction(TOKEN_CONTRACT);

      expect(data?.metaEvidence.token).toBeUndefined();
      expect(data?.formattedStatus).toBe("Completed");
    });

    //Like any other read on this page, so react-query retries it instead of showing the token as unknown.
    it("fails the page when the token read fails", async () => {
      tokenAnswers.symbol = () => {
        throw new Error("fetch failed");
      };
      const { error, data } = await loadTransaction(TOKEN_CONTRACT);

      expect(error?.message).toBe("fetch failed");
      expect(data).toBeUndefined();
    });
  });
});
