import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "styled-components";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { theme } from "theme/theme";
import Pay from "./Pay/Pay";
import Reimburse from "./Reimburse/Reimburse";

//Which contract interface each action's simulation used, and with which amount, in order. Hoisted, as the mocks below use them.
const { simulated, amounts, simulation, write } = vi.hoisted(() => {
  const simulated: string[] = [];
  const amounts: bigint[] = [];
  return {
    simulated,
    amounts,
    simulation:
      (contract: string) =>
      ({ args }: { args: readonly [bigint, bigint] }) => ({
        refetch: () => {
          simulated.push(contract);
          amounts.push(args[1]);
          return Promise.resolve({ data: { request: {} } });
        },
      }),
    write: () => ({ writeContractAsync: () => Promise.resolve("0x1") }),
  };
});
vi.mock("config/contracts/generated", () => ({
  useSimulateMultipleArbitrableTransactionPay: simulation("ETH"),
  useSimulateMultipleArbitrableTokenTransactionPay: simulation("token"),
  useWriteMultipleArbitrableTransactionPay: write,
  useWriteMultipleArbitrableTokenTransactionPay: write,
  useSimulateMultipleArbitrableTransactionReimburse: simulation("ETH"),
  useSimulateMultipleArbitrableTokenTransactionReimburse: simulation("token"),
  useWriteMultipleArbitrableTransactionReimburse: write,
  useWriteMultipleArbitrableTokenTransactionReimburse: write,
}));
vi.mock("wagmi", () => ({
  useAccount: () => ({ address: undefined }),
  useClient: () => ({}),
}));
vi.mock("viem/actions", () => ({
  waitForTransactionReceipt: () => Promise.resolve({}),
}));

beforeEach(() => {
  simulated.length = 0;
  amounts.length = 0;
});

async function open(action: JSX.Element, button: string) {
  render(
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={new QueryClient()}>
        {action}
      </QueryClientProvider>
    </ThemeProvider>
  );
  fireEvent.click(screen.getByRole("button", { name: button }));
  await screen.findByRole("button", { name: "Send" });
}

const type = (amount: string) => {
  const field = screen.getByPlaceholderText("Amount");
  act(() => field.focus());
  fireEvent.change(field, { target: { value: amount } });
};

const pressSend = () =>
  fireEvent.click(screen.getByRole("button", { name: "Send" }));

//Opens the action's form and sends the amount already filled in, the whole escrow.
async function send(action: JSX.Element, button: string) {
  await open(action, button);
  pressSend();
  await waitFor(() => expect(simulated).toHaveLength(1));
}

const props = {
  transactionId: 1n,
  contractAddress: "0xC25a0b9681ABF6F090AEd71a8c08fB564b41dab6",
  escrowAmount: "2.5",
  decimals: 6,
};

//The interface is chosen by the escrow's contract, not by the token's symbol, which any token can set to ETH.
describe.each([
  [
    "Pay",
    (isNative: boolean) => (
      <Pay
        {...props}
        ticker="ETH"
        isNative={isNative}
        onlyFullPayment={false}
      />
    ),
    "Make a payment",
  ],
  [
    "Reimburse",
    (isNative: boolean) => (
      <Reimburse {...props} ticker="ETH" isNative={isNative} />
    ),
    "Reimburse",
  ],
])("%s", (_, action, button) => {
  it("simulates with the token contract's interface on a token escrow", async () => {
    await send(action(false), button);
    expect(simulated).toEqual(["token"]);
  });

  it("simulates with the ETH contract's interface on an ETH escrow", async () => {
    await send(action(true), button);
    expect(simulated).toEqual(["ETH"]);
  });

  it('takes an amount that starts with "."', async () => {
    await open(action(true), button);
    type(".");
    type(".5");
    pressSend();
    await waitFor(() => expect(amounts).toEqual([500_000n]));
  });

  //Enter sends the form while the field still has the focus.
  it.each([".", "-", "0", "2.6"])(
    'shows an error instead of sending "%s"',
    async (amount) => {
      await open(action(true), button);
      type(amount);
      fireEvent.submit(screen.getByPlaceholderText("Amount"));
      expect(screen.getByText(/^Amount (is required|must be)/)).toBeTruthy();
      expect(simulated).toEqual([]);
    }
  );

  it("shows the error for an amount typed before the form was reopened", async () => {
    await open(action(true), button);
    type("2.6");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(await screen.findByRole("button", { name: button }));
    fireEvent.submit(await screen.findByPlaceholderText("Amount"));
    expect(screen.getByText(/^Amount must be/)).toBeTruthy();
    expect(simulated).toEqual([]);
  });
});
