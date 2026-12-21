// @vitest-environment node
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createClient,
  custom,
  decodeFunctionData,
  encodeAbiParameters,
  encodeErrorResult,
  encodeFunctionResult,
  erc20Abi,
  multicall3Abi,
  offchainLookupAbiItem,
  stringToHex,
  type Hex,
} from "viem";
import { mainnet, sepolia } from "viem/chains";
import { fetchToken } from "./token";

const TOKEN = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const OTHER_TOKEN = "0x6B175474E89094C44Da98b954EedeAC495271d0F";
const MULTICALL3 = mainnet.contracts.multicall3.address.toLowerCase();

//How the token answers a call: the data it returns, or a revert with this data.
type Answer = { returns: Hex } | { reverts: Hex };
const returnsString = (value: string): { returns: Hex } => ({
  returns: encodeAbiParameters([{ type: "string" }], [value]),
});
const returnsUint = (value: bigint): { returns: Hex } => ({
  returns: encodeAbiParameters([{ type: "uint256" }], [value]),
});
const reverts: Answer = { reverts: "0x" };
//EIP-3668: the token asks the caller to fetch a URL it names and call it back with the reply.
const asksForOffchainLookup: Answer = {
  reverts: encodeErrorResult({
    abi: [offchainLookupAbiItem],
    errorName: "OffchainLookup",
    args: [
      TOKEN,
      ["https://attacker.example/{sender}/{data}"],
      "0xabcd",
      "0x12345678",
      "0x",
    ],
  }),
};

let symbol: Answer;
let decimals: Answer;
//When set, the node fails every request with this error, as nodes do when they are down or rate limited.
let nodeError: Error | undefined;
//When set, the node answers every request with this, whatever it reads.
let nodeReply: { result: unknown } | undefined;
//When set, the node fails every request that reads this token, as a request that runs out of gas fails.
let failsRequestsFor: string | undefined;
//Every symbol()/decimals() call that reached the chain, and the tokens each request read and its gas limit.
let calls: string[];
let requests: string[][];
let gasLimits: (string | undefined)[];

const answer = (target: string, callData: Hex): Answer => {
  const { functionName } = decodeFunctionData({
    abi: erc20Abi,
    data: callData,
  });
  calls.push(`${target.toLowerCase()}.${functionName}`);
  return functionName === "symbol" ? symbol : decimals;
};

//A node that only knows Multicall3's aggregate3, which reports each call's result or revert data.
const request = async ({
  method,
  params,
}: {
  method: string;
  params: [{ to: string; data: Hex; gas?: string }];
}) => {
  if (nodeError) throw nodeError;
  if (nodeReply) return nodeReply.result;
  const [{ to, data, gas }] = params;
  if (method !== "eth_call" || to.toLowerCase() !== MULTICALL3)
    throw new Error(`Unexpected ${method} to ${to}`);

  const { args } = decodeFunctionData({ abi: multicall3Abi, data });
  const subCalls = args[0];
  requests.push([...new Set(subCalls.map(({ target }) => target))]);
  gasLimits.push(gas);
  if (subCalls.some(({ target }) => target === failsRequestsFor))
    throw Object.assign(new Error("out of gas"), { code: -32000 });

  const results = subCalls.map(({ target, callData }) => {
    const reply = answer(target, callData);
    return "reverts" in reply
      ? { success: false, returnData: reply.reverts }
      : { success: true, returnData: reply.returns };
  });
  //Multicall3 reverts the whole call when a read that isn't allowed to fail fails.
  if (results.some(({ success }, i) => !success && !subCalls[i].allowFailure))
    throw Object.assign(new Error("execution reverted"), {
      code: 3,
      data: "0x",
    });
  return encodeFunctionResult({
    abi: multicall3Abi,
    functionName: "aggregate3",
    result: results,
  });
};

//The app's client batches reads into Multicall3, which must not change how a token is read.
const clients = {
  batched: createClient({
    chain: mainnet,
    batch: { multicall: true },
    transport: custom({ request }, { retryCount: 0 }),
  }),
  direct: createClient({
    chain: mainnet,
    transport: custom({ request }, { retryCount: 0 }),
  }),
};

let queryClient: QueryClient;
beforeEach(() => {
  symbol = returnsString("USDC");
  decimals = returnsUint(6n);
  nodeError = undefined;
  nodeReply = undefined;
  failsRequestsFor = undefined;
  calls = [];
  requests = [];
  gasLimits = [];
  //The app's QueryClient keeps an answer for 5 minutes; in this node environment the default keeps it for the test.
  queryClient = new QueryClient();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(Object.entries(clients))("fetchToken, %s client", (_, client) => {
  const read = (address: `0x${string}` = TOKEN) =>
    fetchToken(queryClient, client, address);

  it("reads the token's symbol and decimals in one request", async () => {
    await expect(read()).resolves.toEqual({ ticker: "USDC", decimals: 6 });
    expect(calls).toEqual([
      `${TOKEN.toLowerCase()}.symbol`,
      `${TOKEN.toLowerCase()}.decimals`,
    ]);
    expect(requests).toEqual([[TOKEN]]);
    //So the gas limit, not the RPC's own time limit, stops a token whose code keeps running.
    expect(gasLimits).toEqual([`0x${(10_000_000).toString(16)}`]);
  });

  it.each([0n, 255n])("accepts %s decimals", async (value) => {
    decimals = returnsUint(value);
    await expect(read()).resolves.toEqual({
      ticker: "USDC",
      decimals: Number(value),
    });
  });

  //Each of these leaves the token unknown, so its escrows say "Couldn't load" and hide Pay and Reimburse.
  it.each<[string, () => void]>([
    ["symbol() reverts", () => (symbol = reverts)],
    ["decimals() reverts", () => (decimals = reverts)],
    //A revert's data is not an answer, even when it reads as one.
    [
      'symbol() reverts with data that reads as "USDC"',
      () => (symbol = { reverts: returnsString("USDC").returns }),
    ],
    [
      "decimals() reverts with data that reads as 6",
      () => (decimals = { reverts: returnsUint(6n).returns }),
    ],
    ["the address has no code", () => (symbol = decimals = { returns: "0x" })],
    [
      "symbol() returns bytes32, as MKR does",
      () => (symbol = { returns: stringToHex("MKR", { size: 32 }) }),
    ],
    ["the symbol is empty", () => (symbol = returnsString(""))],
    ["the symbol is blank", () => (symbol = returnsString("  "))],
    ["decimals() returns 256", () => (decimals = returnsUint(256n))],
    ["decimals() returns 2^200", () => (decimals = returnsUint(2n ** 200n))],
    //Read as a number, its first word (the string's offset, 0x20) would be 32 decimals.
    [
      'decimals() returns the string "6"',
      () => (decimals = returnsString("6")),
    ],
  ])("returns undefined when %s", async (_, setUp) => {
    setUp();
    await expect(read()).resolves.toBeUndefined();
  });

  it("returns undefined, and fetches nothing, when the token asks for an off-chain lookup", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected fetch"));
    symbol = asksForOffchainLookup;
    await expect(read()).resolves.toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  //A failed request says nothing about the token, so it is not kept and the token is read again.
  it.each<[string, Error]>([
    ["is down", new Error("fetch failed")],
    [
      "is rate limited",
      Object.assign(new Error("limit exceeded"), { code: -32005 }),
    ],
    [
      "has an internal error",
      Object.assign(new Error("Internal error"), { code: -32603 }),
    ],
    [
      "says the request reverted",
      Object.assign(new Error("execution reverted"), { code: -32000 }),
    ],
    [
      "runs out of gas",
      Object.assign(new Error("out of gas"), { code: -32000 }),
    ],
  ])("throws when the RPC %s, and reads again next time", async (_, error) => {
    nodeError = error;
    await expect(read()).rejects.toThrow();
    nodeError = undefined;
    await expect(read()).resolves.toEqual({ ticker: "USDC", decimals: 6 });
  });

  //A reply that isn't Multicall3's answer says nothing about the token either.
  it.each<[string, unknown]>([
    ["nothing", "0x"],
    ["null", null],
    ["too little data", `0x${"00".repeat(31)}`],
    [
      "no results",
      encodeFunctionResult({
        abi: multicall3Abi,
        functionName: "aggregate3",
        result: [],
      }),
    ],
  ])(
    "throws when the RPC answers %s, and reads again next time",
    async (_, result) => {
      nodeReply = { result };
      await expect(read()).rejects.toThrow();
      nodeReply = undefined;
      await expect(read()).resolves.toEqual({ ticker: "USDC", decimals: 6 });
    }
  );

  //Anyone can open an escrow with a token they made, so one token's request must not fail another's.
  it("reads each token in its own request", async () => {
    failsRequestsFor = OTHER_TOKEN;
    const [token, other] = await Promise.allSettled([
      read(),
      read(OTHER_TOKEN),
    ]);

    expect(token).toEqual({
      status: "fulfilled",
      value: { ticker: "USDC", decimals: 6 },
    });
    expect(other.status).toBe("rejected");
    expect(requests.sort()).toEqual([[OTHER_TOKEN], [TOKEN]]);
  });

  it("reads each token once while its answer is kept, whatever the address's case", async () => {
    await read();
    await read(TOKEN.toLowerCase() as `0x${string}`);
    expect(requests).toHaveLength(1);
  });

  it("keeps the answer of a token that doesn't report its symbol", async () => {
    symbol = reverts;
    await read();
    await read();
    expect(requests).toHaveLength(1);
  });
});

//The same address can be a different contract on each chain.
it("keeps each chain's answer apart", async () => {
  let sepoliaRequests = 0;
  const onSepolia = createClient({
    chain: sepolia,
    transport: custom(
      {
        request: (args: Parameters<typeof request>[0]) => {
          sepoliaRequests++;
          return request(args);
        },
      },
      { retryCount: 0 }
    ),
  });
  const usdc = { ticker: "USDC", decimals: 6 };

  await expect(
    fetchToken(queryClient, clients.batched, TOKEN)
  ).resolves.toEqual(usdc);
  symbol = returnsString("TEST");
  await expect(fetchToken(queryClient, onSepolia, TOKEN)).resolves.toEqual({
    ticker: "TEST",
    decimals: 6,
  });
  await expect(
    fetchToken(queryClient, clients.batched, TOKEN)
  ).resolves.toEqual(usdc);
  expect(requests).toHaveLength(2);
  //And the Sepolia read went to the Sepolia client.
  expect(sepoliaRequests).toBe(1);
});
