import type { ReactElement } from "react";
import { render as renderElement } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { theme } from "theme/theme";
import { TransactionStatus, type Transaction } from "model/Transaction";
import type { TermsToken } from "model/Terms";
import Actions from "./Actions";

const ETH_CONTRACT = "0x0d67440946949fe293b45c52efd8a9b3d51e2522";
const TOKEN_CONTRACT = "0xC25a0b9681ABF6F090AEd71a8c08fB564b41dab6";
const USDC: TermsToken = { ticker: "USDC", decimals: 6 };
const ETH: TermsToken = { ticker: "ETH", decimals: 18 };
const NOW = Date.now() / 1000;

//Each button records the props it was rendered with, so the test sees what it would send.
const buttons = vi.hoisted(() => {
  const button = () =>
    vi.fn<(props: Record<string, unknown>) => null>(() => null);
  return { Pay: button(), Reimburse: button(), RaiseDispute: button() };
});
vi.mock("./Pay/Pay", () => ({ default: buttons.Pay }));
vi.mock("./Reimburse/Reimburse", () => ({ default: buttons.Reimburse }));
vi.mock("./RaiseDispute/RaiseDispute", () => ({
  default: buttons.RaiseDispute,
}));
beforeEach(() => {
  vi.clearAllMocks();
});

//An escrow in progress, before its deadline. Part of the agreed 10 is paid, so 2.5 is left in escrow;
//like the app, the amount in escrow is undefined when the token isn't known.
const transaction = (
  token: TermsToken | undefined,
  arbitrableAddress = TOKEN_CONTRACT
): Transaction => ({
  id: 1n,
  createdAt: "Jan 1, 2026",
  lastInteraction: NOW,
  arbitrableAddress,
  metaEvidence: {
    sender: "0x1111111111111111111111111111111111111111",
    receiver: "0x2222222222222222222222222222222222222222",
    token,
    amount: "10",
    fileURIBroken: false,
    dueDateBroken: false,
  },
  formattedStatus: "Pending",
  arbitrationInfo: {
    arbitratorAddress: "0x3333333333333333333333333333333333333333",
    arbitratorExtraData: "0x",
    arbitrationCost: 1n,
    feeTimeout: 100,
  },
  amountInEscrow: token && "2.5",
  disputeId: 0n,
  blockExplorerLink: "https://etherscan.io/tx/0x1",
  timeline: [],
  status: TransactionStatus.NoDispute,
  isLegacyTimeout: false,
  deadlineTimestamp: NOW + 86400,
  expiryTimestamp: NOW + 2 * 86400,
});

const render = (element: ReactElement) =>
  renderElement(<ThemeProvider theme={theme}>{element}</ThemeProvider>);

//The props a mocked button was rendered with, or null when it isn't shown. Each button renders at most once.
const propsOf = (button: keyof typeof buttons) => {
  const { calls } = buttons[button].mock;
  expect(calls.length).toBeLessThanOrEqual(1);
  return calls[0]?.[0] ?? null;
};

describe("Actions", () => {
  it.each([
    ["Pay", true],
    ["Reimburse", false],
  ] as const)(
    "gives %s the contract's token and the amount in escrow",
    (button, isBuyer) => {
      render(<Actions transaction={transaction(USDC)} isBuyer={isBuyer} />);
      expect(propsOf(button)).toMatchObject({
        escrowAmount: "2.5",
        ticker: "USDC",
        decimals: 6,
        isNative: false,
      });
      expect(propsOf("RaiseDispute")).toMatchObject({ isNative: false });
    }
  );

  //Both need the token's decimals to turn the amount typed into what is sent.
  it.each([
    ["Pay", true],
    ["Reimburse", false],
  ] as const)(
    "hides %s when the token isn't known, and keeps the dispute button",
    (button, isBuyer) => {
      render(
        <Actions transaction={transaction(undefined)} isBuyer={isBuyer} />
      );
      expect(propsOf(button)).toBeNull();
      expect(propsOf("RaiseDispute")).toMatchObject({ isNative: false });
    }
  );

  //Any token can call itself ETH, so the ETH contract's interface is chosen by the escrow's contract.
  it("uses the token contract's interface for a token whose symbol is ETH", () => {
    render(<Actions transaction={transaction(ETH)} isBuyer />);
    expect(propsOf("Pay")).toMatchObject({ ticker: "ETH", isNative: false });
    expect(propsOf("RaiseDispute")).toMatchObject({ isNative: false });
  });

  it("uses the ETH contract's interface on an ETH escrow", () => {
    render(<Actions transaction={transaction(ETH, ETH_CONTRACT)} isBuyer />);
    expect(propsOf("Pay")).toMatchObject({ ticker: "ETH", isNative: true });
    expect(propsOf("RaiseDispute")).toMatchObject({ isNative: true });
  });
});
