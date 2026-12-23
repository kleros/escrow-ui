import type { ReactNode } from "react";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { ThemeProvider } from "styled-components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Hex } from "viem";
import { mainnet } from "viem/chains";
import { theme } from "theme/theme";
import { MULTIPLE_ARBITRABLE_TRANSACTION_ABI } from "config/contracts/abi/multipleArbitrableTransaction";
import { MULTIPLE_ARBITRABLE_TOKEN_TRANSACTION_ABI } from "config/contracts/abi/mutlipleArbitrableTokenTransaction";
import type { TransactionMini } from "model/Transaction";
import DisplayTransactions from "components/Transactions/DisplayTransactions/DisplayTransactions";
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

//The connected wallet's escrows, per contract: each escrow's terms file and whether it loads, the token it holds on the
//token contracts (USDC by default), its status and the amount left, whether its details load, whether the connected
//wallet is its sender rather than its receiver, whether the RPC returns its MetaEvidence log, and the file's name when
//it isn't the escrow's own.
type Escrow = {
  id: bigint;
  terms: unknown;
  loads?: boolean | Promise<unknown>;
  token?: string;
  status?: number;
  amount?: bigint;
  detailsLoad?: boolean;
  isSender?: boolean;
  hasLog?: boolean;
  file?: string;
};
let escrows: Record<string, Escrow[]>;
//The terms files asked for, by name.
let fileReads: string[];
//Every contract read waits for this.
let contractsReady: Promise<unknown>;
//Whether the RPC returns the MetaEvidence logs in the reverse order of the ids asked for.
let reverseLogs: boolean;
//The ABI each contract's transactions() rows were read with.
let abiByContract: Record<string, unknown>;
//How each token answers symbol() and decimals(), and the token reads made, as "address.function".
let tokens: Record<string, TokenAnswers>;
let tokenReads: string[];

const escrowOf = (contract: string, id: bigint) =>
  escrows[contract]?.find((escrow) => escrow.id === id);
const termsUri = (contract: string, id: bigint) =>
  `/ipfs/${CID}/${escrowOf(contract, id)?.file ?? `${contract}-${id}`}.json`;

//The escrow's row from transactions(id). The token contracts add the token at index 3.
const details = (contract: string, id: bigint) => {
  const { token, status = 0, amount, isSender } = escrowOf(contract, id) ?? {};
  const parties = isSender ? [ME, OTHER] : [OTHER, ME];
  const tail = [100n, 0n, 0n, 0n, 1700000000n + id, status];
  return CONTRACTS.indexOf(contract) < 2
    ? [...parties, amount ?? 10n ** 18n, ...tail]
    : [...parties, amount ?? 10n ** 6n, token ?? USDC, ...tail];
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
    contractsReady.then(() =>
      contracts.map(({ address, abi, functionName, args }) => {
        if (functionName === "getTransactionIDsByAddress")
          return {
            status: "success",
            result: (escrows[address] ?? []).map((escrow) => escrow.id),
          };
        if (functionName !== "transactions")
          throw new Error(`Unexpected multicall of ${functionName}`);
        abiByContract[address] = abi;
        if (escrowOf(address, args[0] as bigint)?.detailsLoad === false)
          return { status: "failure", error: new Error("RPC request failed") };
        return {
          status: "success",
          result: details(address, args[0] as bigint),
        };
      })
    ),
}));
vi.mock("viem/actions", () => ({
  //The token read: one Multicall3 aggregate3 call per token.
  call: (_: unknown, { data }: { data: Hex }) =>
    tokenCall(tokens, tokenReads, data),
  getLogs: (
    _: unknown,
    { address, args }: { address: string; args: { _metaEvidenceID: bigint[] } }
  ) =>
    Promise.resolve(
      (reverseLogs ? [...args._metaEvidenceID].reverse() : args._metaEvidenceID)
        .filter((id) => escrowOf(address, id)?.hasLog !== false)
        .map((id) => ({
          eventName: "MetaEvidence",
          blockNumber: id,
          transactionHash: `0xa${id}`,
          args: { _metaEvidenceID: id, _evidence: termsUri(address, id) },
        }))
    ),
  //Block n is n days after Jan 1, 2026, at noon in the computer's timezone, which the app shows dates in.
  getBlock: (_: unknown, { blockNumber }: { blockNumber: bigint }) => {
    const date = new Date(2026, 0, 1 + Number(blockNumber), 12);
    return Promise.resolve({ timestamp: BigInt(date.getTime() / 1000) });
  },
}));
vi.mock("utils/ipfs", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ipfsFetch: async (uri: string) => {
    fileReads.push(uri.slice(`/ipfs/${CID}/`.length, -".json".length));
    const escrow = Object.entries(escrows)
      .flatMap(([contract, list]) =>
        list.map((escrow) => ({ escrow, uri: termsUri(contract, escrow.id) }))
      )
      .find((entry) => entry.uri === uri)?.escrow;
    if (!escrow || (await escrow.loads) === false)
      throw new Error("IPFS fetch failed with status 500");
    return escrow.terms;
  },
}));

//By default no retries, so a failing query fails at once. No garbage-collection timer left running after the test.
const providers = (
  queries: { retry?: boolean; gcTime: number } = {
    retry: false,
    gcTime: Infinity,
  }
) => {
  const queryClient = new QueryClient({ defaultOptions: { queries } });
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

//Loads the connected wallet's escrows, and waits until every terms file has loaded or failed.
async function loadTransactions() {
  const { result } = renderHook(() => useTransactions(), {
    wrapper: providers(),
  });
  await waitFor(() => {
    expect(result.current.isFetching).toBe(false);
    for (const { metaEvidence } of result.current.transactions)
      expect(metaEvidence).toBeDefined();
  });
  return result.current.transactions as TransactionMini[];
}

const ids = (transactions: { id: bigint; arbitrableAddress: string }[]) =>
  transactions.map(({ id, arbitrableAddress }) => [arbitrableAddress, id]);

beforeEach(() => {
  escrows = {};
  fileReads = [];
  contractsReady = Promise.resolve();
  reverseLogs = false;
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

describe("useTransactions terms", () => {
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
      const data = await loadTransactions();

      expect(ids(data)).toEqual([[ETH_NON_TECHNICAL, 1n]]);
      expect(data[0].metaEvidence.title).toBe("Logo design");
    }
  );

  //Unchanged behaviour, kept so the hide path above matches it.
  it("hides only the escrow whose terms file fails to load", async () => {
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: GOOD_TERMS },
        { id: 2n, terms: GOOD_TERMS, loads: false },
      ],
    };
    const data = await loadTransactions();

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
    const data = await loadTransactions();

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
    const data = await loadTransactions();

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
    const data = await loadTransactions();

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
    const data = await loadTransactions();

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
      const data = await loadTransactions();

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
      const data = await loadTransactions();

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
    const data = await loadTransactions();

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

//A terms file that loads or fails when the test says so.
function heldFile() {
  let settle!: (loads: boolean) => void;
  const loads = new Promise<boolean>((resolve) => (settle = resolve));
  return { loads, load: () => settle(true), fail: () => settle(false) };
}

//A card's text, line by line.
function readCard(card: Element) {
  const [status, amount, title, , otherParty, createdAt] = [
    ...card.querySelectorAll("p"),
  ].map((line) => line.textContent);
  return { status, amount, title, otherParty, createdAt };
}

//Shows the connected wallet's list as the app does, with react-query's default retries.
//Returns what is in the grid, in order: each card's title, or "loading".
function showList(wrapper = providers({ gcTime: Infinity })) {
  const { container } = render(<DisplayTransactions />, { wrapper });
  const grid = container.firstElementChild!.lastElementChild!;
  return () =>
    [...grid.children].map((card) =>
      card.matches("a") ? readCard(card).title : "loading"
    );
}

const terms = (title: string) => ({ ...GOOD_TERMS, title });

//Gives a wrong change time to show before checking that nothing changed.
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

const comeBackToTheTab = () => {
  act(() => focusManager.setFocused(false));
  act(() => focusManager.setFocused(true));
};

describe("the list while terms files load", () => {
  afterEach(() => {
    focusManager.setFocused(undefined);
  });

  it("shows the other escrows while a file is loading, and drops that escrow if the file fails", async () => {
    const file = heldFile();
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: terms("One") },
        { id: 2n, terms: terms("Two"), loads: file.loads },
        { id: 3n, terms: terms("Three") },
      ],
    };
    const cards = showList();
    expect(cards()).toEqual(Array(9).fill("loading"));

    await waitFor(() => expect(cards()).toEqual(["Three", "loading", "One"]));
    await settle();
    expect(cards()).toEqual(["Three", "loading", "One"]);

    file.fail();
    await waitFor(() => expect(cards()).toEqual(["Three", "One"]));
    //The file isn't asked for again right away.
    expect(fileReads).toHaveLength(3);
  });

  it("keeps each file with its own escrow, whatever order the files and logs come in", async () => {
    const error = vi.spyOn(console, "error");
    const files = [heldFile(), heldFile(), heldFile()];
    reverseLogs = true;
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: terms("One"), loads: files[0].loads },
        { id: 2n, terms: terms("Two"), loads: files[1].loads },
      ],
      //The same id on another contract.
      [TOKEN_GENERAL]: [
        { id: 1n, terms: terms("Token one"), loads: files[2].loads },
      ],
    };
    const cards = showList();
    await waitFor(() => expect(cards()).toEqual(Array(3).fill("loading")));

    files[0].load();
    await waitFor(() => expect(cards()).toEqual(["loading", "One", "loading"]));
    files[2].load();
    await waitFor(() =>
      expect(cards()).toEqual(["loading", "One", "Token one"])
    );
    files[1].load();
    await waitFor(() => expect(cards()).toEqual(["Two", "One", "Token one"]));

    const shown = screen
      .getAllByRole("link")
      .map((card) => ({ to: card.getAttribute("href"), ...readCard(card) }));
    expect(shown).toMatchObject([
      {
        to: `/transaction/${ETH_NON_TECHNICAL}/2`,
        title: "Two",
        amount: "receiver: 1 ETH",
        createdAt: "Jan 3, 2026",
      },
      {
        to: `/transaction/${ETH_NON_TECHNICAL}/1`,
        title: "One",
        amount: "receiver: 1 ETH",
        createdAt: "Jan 2, 2026",
      },
      {
        to: `/transaction/${TOKEN_GENERAL}/1`,
        title: "Token one",
        amount: "receiver: 1 USDC",
        createdAt: "Jan 2, 2026",
      },
    ]);
    //React reports cards that share a key.
    expect(error).not.toHaveBeenCalled();
  });

  it("shows the connected wallet's role and the other party", async () => {
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: terms("Received") },
        { id: 2n, terms: terms("Sent"), isSender: true },
      ],
    };
    const cards = showList();

    await waitFor(() => expect(cards()).toEqual(["Sent", "Received"]));
    expect(screen.getAllByRole("link").map(readCard)).toMatchObject([
      { amount: "sender: 1 ETH", otherParty: "0x1111...1111" },
      { amount: "receiver: 1 ETH", otherParty: "0x1111...1111" },
    ]);
  });

  //When logs were matched to escrows by position, escrow 2 showed escrow 3's terms and escrow 3 was hidden.
  it("hides only the escrow whose log is missing", async () => {
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: terms("One") },
        { id: 2n, terms: terms("Two"), hasLog: false },
        { id: 3n, terms: terms("Three") },
      ],
    };
    const cards = showList();

    await waitFor(() => expect(cards()).toEqual(["Three", "One"]));
    expect(
      screen.getAllByRole("link").map((card) => card.getAttribute("href"))
    ).toEqual([
      `/transaction/${ETH_NON_TECHNICAL}/3`,
      `/transaction/${ETH_NON_TECHNICAL}/1`,
    ]);
  });

  it("shows every escrow when some share a file", async () => {
    const warn = vi.spyOn(console, "warn");
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: terms("Shared"), file: "shared" },
        { id: 2n, terms: terms("Shared"), file: "shared" },
      ],
      [ETH_GENERAL]: [{ id: 1n, terms: terms("Shared"), file: "shared" }],
    };
    const cards = showList();

    await waitFor(() => expect(cards()).toEqual(Array(3).fill("Shared")));
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["tab", "list"])(
    "tries only a failed file again on coming back to the %s, without showing it as loading",
    async (place) => {
      escrows = {
        [ETH_NON_TECHNICAL]: [
          { id: 1n, terms: terms("One") },
          { id: 2n, terms: terms("Two"), loads: false },
          { id: 3n, terms: terms("Three") },
        ],
      };
      const wrapper = providers({ gcTime: Infinity });
      let cards = showList(wrapper);
      await waitFor(() => expect(cards()).toEqual(["Three", "One"]));

      const file = heldFile();
      escrows[ETH_NON_TECHNICAL][1].loads = file.loads;
      fileReads = [];
      if (place === "tab") comeBackToTheTab();
      else {
        cleanup();
        cards = showList(wrapper);
      }
      const expectOnlyTheFailedFileAgain = () => {
        expect(fileReads).toEqual([`${ETH_NON_TECHNICAL}-2`]);
        expect(cards()).toEqual(["Three", "One"]);
      };
      await waitFor(expectOnlyTheFailedFileAgain);
      await settle();
      expectOnlyTheFailedFileAgain();

      file.load();
      await waitFor(() => expect(cards()).toEqual(["Three", "Two", "One"]));
    }
  );

  //The app sends the user here to check whether an escrow it couldn't confirm was created, so the old list must not
  //look final while the contracts are read again.
  it("shows only loading cards while the contracts are read again, then what changed", async () => {
    escrows = {
      [ETH_NON_TECHNICAL]: [{ id: 1n, terms: terms("One") }],
    };
    const cards = showList();
    await waitFor(() => expect(cards()).toEqual(["One"]));
    expect(screen.queryByText("Disputed")).toBeNull();

    let answer!: () => void;
    contractsReady = new Promise<void>((resolve) => (answer = resolve));
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: terms("One"), status: 3 },
        { id: 2n, terms: terms("Two") },
      ],
    };
    comeBackToTheTab();
    await waitFor(() => expect(cards()).toEqual(Array(9).fill("loading")));

    answer();
    await waitFor(() => expect(cards()).toEqual(["Two", "One"]));
    expect(screen.getByText("Disputed")).toBeTruthy();
  });

  it("shows an escrow with nothing left in it as completed", async () => {
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: terms("Open") },
        { id: 2n, terms: terms("Paid"), amount: 0n },
      ],
    };
    const cards = showList();

    await waitFor(() => expect(cards()).toEqual(["Paid", "Open"]));
    expect(screen.getAllByRole("link").map(readCard)).toMatchObject([
      { status: "Completed" },
      { status: "Pending" },
    ]);
  });

  it("hides only the escrow whose details fail to load", async () => {
    escrows = {
      [ETH_NON_TECHNICAL]: [
        { id: 1n, terms: terms("One") },
        { id: 2n, terms: terms("Two"), detailsLoad: false },
        { id: 3n, terms: terms("Three") },
      ],
    };
    const cards = showList();

    await waitFor(() => expect(cards()).toEqual(["Three", "One"]));
  });
});
