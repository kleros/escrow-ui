import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { ThemeProvider } from "styled-components";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { theme } from "theme/theme";
import type { Terms } from "model/Terms";
import type { ListedTransaction, TransactionMini } from "model/Transaction";
import DisplayTransactions from "./DisplayTransactions";

const OTHER = "0x1111111111111111111111111111111111111111";
const UNTITLED_RECEIVER = "0x3333333333333333333333333333333333333333";
const ME = "0x2222222222222222222222222222222222222222";

const transaction = (id: bigint, terms: Partial<Terms>): TransactionMini => ({
  id,
  createdAt: "Jan 1, 2026",
  lastInteraction: 1700000000,
  arbitrableAddress: "0xE2Dd8CCe2c33a04215074ADb4B5820B765d8Ed9D",
  metaEvidence: {
    sender: ME,
    receiver: OTHER,
    token: { ticker: "ETH", decimals: 18 },
    description: "d",
    amount: "1",
    fileURIBroken: false,
    dueDateBroken: false,
    ...terms,
  },
  formattedStatus: "Pending",
  userPartyLabel: "sender",
  otherPartyAddress: terms.receiver ?? OTHER,
});

//Escrow 2's terms file has no usable title.
const LOADED = [
  transaction(1n, { title: "Logo design" }),
  transaction(2n, { title: undefined, receiver: UNTITLED_RECEIVER }),
];
let transactions: ListedTransaction[];
beforeEach(() => {
  transactions = LOADED;
});

vi.mock("hooks/useTransactions", () => ({
  useTransactions: () => ({ transactions, isFetching: false }),
}));

const renderList = () =>
  render(
    <ThemeProvider theme={theme}>
      <MemoryRouter>
        <DisplayTransactions />
      </MemoryRouter>
    </ThemeProvider>
  );

const search = (text: string) =>
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });

describe("DisplayTransactions search", () => {
  it("lists every escrow, with a note for the missing title", () => {
    renderList();
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.getByText("Logo design")).toBeTruthy();
    expect(screen.getByText("Couldn't load the title")).toBeTruthy();
  });

  it("filters by title when an escrow has no title", () => {
    renderList();
    search("logo");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("Logo design")).toBeTruthy();
    expect(screen.queryByText("Couldn't load the title")).toBeNull();
  });

  it("still finds the untitled escrow by address", () => {
    renderList();
    search(UNTITLED_RECEIVER.slice(0, 10));
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("Couldn't load the title")).toBeTruthy();
    expect(screen.queryByText("Logo design")).toBeNull();
  });

  //Its title isn't known yet, so it may still match.
  it("keeps an escrow that is still loading in the results", () => {
    transactions = [
      ...LOADED,
      { ...transaction(3n, {}), metaEvidence: undefined },
    ];
    const { container } = renderList();
    const grid = container.firstElementChild!.lastElementChild!;
    expect(grid.children).toHaveLength(3);
    search("logo");
    expect(grid.children).toHaveLength(2);
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });
});
