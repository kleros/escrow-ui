import type { ReactNode } from "react";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { ThemeProvider } from "styled-components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hex } from "viem";
import { mainnet } from "viem/chains";
import { theme } from "theme/theme";
import { MULTIPLE_ARBITRABLE_TRANSACTION_ABI } from "config/contracts/abi/multipleArbitrableTransaction";
import { MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ABI } from "config/contracts/abi/mutlipleArbitrableTokenTransaction";
import TransactionCard from "components/Transactions/TransactionCard/TransactionCard";
import { useTransactions } from "./useTransactions";
import { REVERTS, tokenCall, type TokenAnswers } from "../test/tokenCall";

const ME = "0x2222222222222222222222222222222222222222";
const OTHER = "0x1111111111111111111111111111111111111111";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const PNK = "0x93ED3FBe21207Ec2E8f2d3c3de6e058Cb73Bc04d";
const CID = "QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o";
//Mainnet, in the order the hook reads them: two ETH contracts, then two token contracts.
const ETH_NON_TECHNICAL = "0xE2Dd8CCe2c33a04215074ADb4B5820B765d8Ed9D";
const ETH_GENERAL = "0x0d67440946949fe293b45c52efd8a9b3d51e2522";
const TOKEN_NON_TECHNICAL = "0xC25a0b9681ABF6F090AEd71a8c08fB564b41dab6";
const TOKEN_GENERAL = "0xBCf0d1AD453728F75e9cFD4358ED187598A45e6c";
const CONTRACTS = [
  ETH_NON_TECHNICAL,
  ETH_GENERAL,
  TOKEN_NON_TECHNICAL,
  TOKEN_GENERAL,
];
const GOOD_TERMS = {
  title: "Logo design",
  description: "Deliver the logo files.",
  amount: "1",
  timeout: 100,
};
const GOOD_TOKEN = { ticker: "USDC", decimals: 6 };

//The connected wallet's escrows: per contract, each escrow's terms file, whether it loads,
//and on the token contracts the token the escrow holds (USDC by default).
type Escrow = { id: bigint; terms: unknown; loads?: boolean; token?: string };
let escrows: Record<string, Escrow[]>;
//The ABI each contract's transactions() rows were read with.
let abiByContract: Record<string, unknown>;
//How each token answers symbol() and decimals(), and the token reads made, as "address.function".
let tokens: Record<string, TokenAnswers>;
let tokenReads: string[];

const termsUri = (contract: string, id: bigint) =>
  `/ipfs/${CID}/${contract}-${id}.json`;

//The escrow's row from transactions(id). The token contracts add the token at index 3.
const details = (contract: string, id: bigint) => {
  const tail = [100n, 0n, 0n, 0n, 1700000000n + id, 0];
  const token = escrows[contract]?.find((escrow) => escrow.id === id)?.token;
  return CONTRACTS.indexOf(contract) < 2
    ? [OTHER, ME, 10n ** 18n, ...tail]
    : [OTHER, ME, 10n ** 6n, token ?? USDC, ...tail];
};

vi.mock("config/reown", () => ({ wagmiConfig: {} }));
vi.mock("wagmi", () => ({
  useClient: () => ({ chain: mainnet }),
  useAccount: () => ({ address: ME, chain: { id: 1 } }),
}));
vi.mock("wagmi/actions", () => ({
  multicall: (
    _: unknown,
    {
      contracts,
    }: {
      contracts: {
        address: string;
        abi: unknown;
        functionName: string;
        args: [unknown];
      }[];
    }
  ) =>
    Promise.resolve(
      contracts.map(({ address, abi, functionName, args }) => {
        if (functionName === "getTransactionIDsByAddress")
          return {
            status: "success",
            result: (escrows[address] ?? []).map((escrow) => escrow.id),
          };
        if (functionName !== "transactions")
          throw new Error(`Unexpected multicall of ${functionName}`);
        abiByContract[address] = abi;
        return {
          status: "success",
          result: details(address, args[0] as bigint),
        };
      })
    ),
}));
//Returns the MetaEvidence logs in the order of the ids asked for, as the hook expects.
vi.mock("viem/actions", () => ({
  //The token read: one Multicall3 aggregate3 call per token.
  call: (_: unknown, { data }: { data: Hex }) =>
    tokenCall(tokens, tokenReads, data),
  getLogs: (
    _: unknown,
    { address, args }: { address: string; args: { _metaEvidenceID: bigint[] } }
  ) =>
    Promise.resolve(
      args._metaEvidenceID.map((id) => ({
        eventName: "MetaEvidence",
        blockNumber: id,
        transactionHash: `0xa${id}`,
        args: { _metaEvidenceID: id, _evidence: termsUri(address, id) },
      }))
    ),
  getBlock: () => Promise.resolve({ timestamp: 1700000000n }),
}));
vi.mock("utils/ipfs", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ipfsFetch: (uri: string) => {
    const escrow = Object.entries(escrows)
      .flatMap(([contract, list]) =>
        list.map((escrow) => ({ escrow, uri: termsUri(contract, escrow.id) }))
      )
      .find((entry) => entry.uri === uri)?.escrow;
    return escrow && escrow.loads !== false
      ? Promise.resolve(escrow.terms)
      : Promise.reject(new Error("IPFS fetch failed with status 500"));
  },
}));

const providers = () => {
  //No retries, so a failing query fails at once. No garbage-collection timer left running after the test.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return function Providers({ children }: { children: ReactNode }) {
    return (
      <ThemeProvider theme={theme}>
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>{children}</MemoryRouter>
        </QueryClientProvider>
      </ThemeProvider>
    );
  };
};

//Loads the connected wallet's escrows. The list starts as [], so wait for the first fetch to settle.
async function loadTransactions() {
  const { result } = renderHook(() => useTransactions(), {
    wrapper: providers(),
  });
  await waitFor(() => expect(result.current.isFetchedAfterMount).toBe(true));
  return result.current;
}

const ids = (transactions: { id: bigint; arbitrableAddress: string }[]) =>
  transactions.map(({ id, arbitrableAddress }) => [arbitrableAddress, id]);

describe("useTransactions terms", () => {
  beforeEach(() => {
    escrows = {};
    abiByContract = {};
    tokens = {
      [USDC]: { symbol: () => "USDC", decimals: () => 6 },
      [PNK]: { symbol: () => "PNK", decimals: () => 18 },
    };
    tokenReads = [];
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  //On main, setting the sender on a primitive threw, so the whole list failed and showed no escrows.
  //An array was kept as terms there.
  it.each([`"x"`, "1", "true", "[]", `["Logo design"]`])(
    "hides only the escrow whose terms file is %s",
    async (json) => {
      escrows = {
        [ETH_NON_TECHNICAL]: [
          { id: 1n, terms: GOOD_TERMS },
          { id: 2n, terms: JSON.parse(json) },
        ],
      };
      const { error, data } = await loadTransactions();

      expect(error).toBeNull();
      expect(ids(data)).toEqual([[ETH_NON_TECHNICAL, 1n]]);
      expect(data[0].metaEvidence.title).toBe("Logo design");
    }
  );

  //Unchanged behaviour, kept so the hide path above matches it.
  it("hides only the escrow whose terms file fails to load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: GOOD_TERMS },
        { id: 2n, terms: GOOD_TERMS, loads: false },
      ],
    };
    const { error, data } = await loadTransactions();

    expect(error).toBeNull();
    expect(ids(data)).toEqual([[ETH_NON_TECHNICAL, 1n]]);
  });

  //On main these reached React as objects, which threw while rendering and blanked the whole app.
  it("keeps an escrow whose title, description and amount are objects, without them", async () => {
    escrows = {
      [ETH_NON_TECHNICAL]: [
        {
          id: 1n,
          terms: {
            ...GOOD_TERMS,
            title: { a: 1 },
            description: { toString: 1 },
            amount: { value: "1" },
          },
        },
      ],
    };
    const { error, data } = await loadTransactions();

    expect(error).toBeNull();
    expect(ids(data)).toEqual([[ETH_NON_TECHNICAL, 1n]]);
    //On main this render threw.
    render(<TransactionCard transaction={data[0]} />, { wrapper: providers() });
    expect(screen.getByText("Couldn't load the title")).toBeTruthy();
    expect(screen.getByText("Couldn't load the description")).toBeTruthy();
    expect(screen.getByText("receiver")).toBeTruthy();
    expect(screen.getByText("Couldn't load the amount")).toBeTruthy();

    expect(data[0].metaEvidence).toMatchObject({
      sender: OTHER,
      receiver: ME,
      token: { ticker: "ETH", decimals: 18 },
    });
    expect(data[0].metaEvidence.title).toBeUndefined();
    expect(data[0].metaEvidence.description).toBeUndefined();
    expect(data[0].metaEvidence.amount).toBeUndefined();
  });

  //Before the token was read from the contract, such an escrow was hidden.
  it.each([
    ["has no token", undefined],
    ["has decimals 6.5", { ticker: "USDC", decimals: "6.5" }],
    ["has an empty ticker", { ticker: "", decimals: 6 }],
    ["has decimals 256", { ticker: "USDC", decimals: 256 }],
  ])("lists a token escrow whose terms file %s", async (_, token) => {
    escrows = {
      [TOKEN_NON_TECHNICAL]: [
        { id: 1n, terms: { ...GOOD_TERMS, token } },
        { id: 2n, terms: { ...GOOD_TERMS, token: GOOD_TOKEN } },
      ],
    };
    const { error, data } = await loadTransactions();

    expect(error).toBeNull();
    expect(ids(data)).toEqual([
      [TOKEN_NON_TECHNICAL, 2n],
      [TOKEN_NON_TECHNICAL, 1n],
    ]);
    expect(data.map(({ metaEvidence }) => metaEvidence.token)).toEqual([
      GOOD_TOKEN,
      GOOD_TOKEN,
    ]);
  });

  it("shows the token the contract holds, not the one the file names", async () => {
    escrows = {
      [TOKEN_NON_TECHNICAL]: [
        {
          id: 1n,
          terms: { ...GOOD_TERMS, token: { ticker: "USDC", decimals: 6 } },
          token: PNK,
        },
      ],
    };
    const { data } = await loadTransactions();

    expect(data[0].metaEvidence.token).toEqual({ ticker: "PNK", decimals: 18 });
    expect(tokenReads.sort()).toEqual([`${PNK}.decimals`, `${PNK}.symbol`]);
  });

  it("reads each token once for all the escrows that hold it", async () => {
    escrows = {
      [TOKEN_NON_TECHNICAL]: [
        { id: 1n, terms: GOOD_TERMS },
        { id: 2n, terms: GOOD_TERMS, token: PNK },
        { id: 3n, terms: GOOD_TERMS },
      ],
      [TOKEN_GENERAL]: [
        { id: 4n, terms: GOOD_TERMS },
        { id: 5n, terms: GOOD_TERMS, token: PNK },
      ],
    };
    const { data } = await loadTransactions();

    expect(data).toHaveLength(5);
    expect(tokenReads.sort()).toEqual([
      `${PNK}.decimals`,
      `${PNK}.symbol`,
      `${USDC}.decimals`,
      `${USDC}.symbol`,
    ]);
  });

  //Anyone can open an escrow to anyone with a token they made, so one token must not hide the others' escrows.
  it.each<[string, () => void]>([
    ["doesn't answer", () => (tokens[PNK].symbol = () => REVERTS)],
    [
      "can't be read",
      () =>
        (tokens[PNK].decimals = () => {
          throw new Error("fetch failed");
        }),
    ],
  ])(
    "keeps the escrow, without the token, when its token %s",
    async (_, setUp) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      setUp();
      escrows = {
        [TOKEN_NON_TECHNICAL]: [
          { id: 1n, terms: GOOD_TERMS },
          { id: 2n, terms: GOOD_TERMS, token: PNK },
        ],
      };
      const { error, data } = await loadTransactions();

      expect(error).toBeNull();
      expect(ids(data)).toEqual([
        [TOKEN_NON_TECHNICAL, 2n],
        [TOKEN_NON_TECHNICAL, 1n],
      ]);
      expect(data[0].metaEvidence.token).toBeUndefined();
      expect(data[1].metaEvidence.token).toEqual(GOOD_TOKEN);

      //The card says the amount couldn't load, as for a file without one.
      render(<TransactionCard transaction={data[0]} />, {
        wrapper: providers(),
      });
      expect(screen.getByText("Logo design")).toBeTruthy();
      expect(screen.getByText("receiver")).toBeTruthy();
      expect(screen.getByText("Couldn't load the amount")).toBeTruthy();
    }
  );

  //An ETH escrow contract only holds ETH, whatever the terms file says, so no token is read.
  it.each([
    [ETH_NON_TECHNICAL, "has no token", undefined],
    [ETH_NON_TECHNICAL, "names another token", { ticker: "PNK", decimals: 18 }],
    [ETH_GENERAL, "has no token", undefined],
    [ETH_GENERAL, "names another token", { ticker: "PNK", decimals: 18 }],
  ])(
    "uses ETH with 18 decimals on %s when the terms file %s",
    async (contract, _, token) => {
      escrows = {
        [contract]: [{ id: 1n, terms: { ...GOOD_TERMS, token } }],
      };
      const { error, data } = await loadTransactions();

      expect(error).toBeNull();
      expect(data[0].metaEvidence.token).toEqual({
        ticker: "ETH",
        decimals: 18,
      });
      expect(tokenReads).toEqual([]);
    }
  );

  //GOOD_TERMS has no token, as files from the old frontend for ETH escrows.
  it("lists escrows from every contract, newest interaction first", async () => {
    escrows = {
      [ETH_NON_TECHNICAL]: [{ id: 1n, terms: GOOD_TERMS }],
      [ETH_GENERAL]: [{ id: 2n, terms: GOOD_TERMS }],
      [TOKEN_NON_TECHNICAL]: [
        { id: 3n, terms: { ...GOOD_TERMS, token: GOOD_TOKEN } },
      ],
      [TOKEN_GENERAL]: [
        { id: 4n, terms: { ...GOOD_TERMS, token: GOOD_TOKEN } },
      ],
    };
    const { error, data } = await loadTransactions();

    expect(error).toBeNull();
    expect(ids(data)).toEqual([
      [TOKEN_GENERAL, 4n],
      [TOKEN_NON_TECHNICAL, 3n],
      [ETH_GENERAL, 2n],
      [ETH_NON_TECHNICAL, 1n],
    ]);
    expect(data.map(({ metaEvidence }) => metaEvidence.token)).toEqual([
      GOOD_TOKEN,
      GOOD_TOKEN,
      { ticker: "ETH", decimals: 18 },
      { ticker: "ETH", decimals: 18 },
    ]);
    expect(abiByContract).toEqual({
      [ETH_NON_TECHNICAL]: MULTIPLE_ARBITRABLE_TRANSACTION_ABI,
      [ETH_GENERAL]: MULTIPLE_ARBITRABLE_TRANSACTION_ABI,
      [TOKEN_NON_TECHNICAL]: MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ABI,
      [TOKEN_GENERAL]: MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ABI,
    });
  });
});
