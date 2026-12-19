import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { ThemeProvider } from "styled-components";
import { describe, expect, it } from "vitest";
import { theme } from "theme/theme";
import type { Terms } from "model/Terms";
import type { TransactionMini } from "model/Transaction";
import TransactionCard from "./TransactionCard";

const TERMS: Terms = {
  sender: "0x1111111111111111111111111111111111111111",
  receiver: "0x2222222222222222222222222222222222222222",
  token: { ticker: "USDC", decimals: 6 },
  title: "Logo design",
  description: "Deliver the logo files.",
  subCategory: "General Service",
  amount: "1",
  fileURIBroken: false,
  dueDateBroken: false,
};

const renderCard = (
  metaEvidence: Partial<Terms>,
  userPartyLabel = "sender"
) => {
  const transaction: TransactionMini = {
    id: 1n,
    createdAt: "Jan 1, 2026",
    lastInteraction: 1700000000,
    arbitrableAddress: "0xC25a0b9681ABF6F090AEd71a8c08fB564b41dab6",
    metaEvidence: { ...TERMS, ...metaEvidence },
    formattedStatus: "Pending",
    userPartyLabel,
    otherPartyAddress: TERMS.receiver,
  };
  return render(
    <ThemeProvider theme={theme}>
      <MemoryRouter>
        <TransactionCard transaction={transaction} />
      </MemoryRouter>
    </ThemeProvider>
  );
};

describe("TransactionCard terms", () => {
  it("shows the title, description and amount", () => {
    renderCard({});
    expect(screen.getByText("Logo design")).toBeTruthy();
    expect(screen.getByText("Deliver the logo files.")).toBeTruthy();
    expect(screen.getByText("sender: 1 USDC")).toBeTruthy();
  });

  it("says the title couldn't be loaded", () => {
    renderCard({ title: undefined });
    expect(screen.getByText("Couldn't load the title")).toBeTruthy();
    expect(screen.getByText("Deliver the logo files.")).toBeTruthy();
  });

  it("says the description couldn't be loaded", () => {
    renderCard({ description: undefined });
    expect(screen.getByText("Couldn't load the description")).toBeTruthy();
    expect(screen.getByText("Logo design")).toBeTruthy();
  });

  it.each([
    ["sender", "Sender: amount unknown"],
    ["receiver", "Receiver: amount unknown"],
  ])("tags a missing amount for the %s as %j", (userPartyLabel, expected) => {
    renderCard({ amount: undefined }, userPartyLabel);
    expect(screen.getByText(expected)).toBeTruthy();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });

  it("shows every note when all text fields are missing", () => {
    renderCard({
      title: undefined,
      description: undefined,
      amount: undefined,
    });
    expect(screen.getByText("Couldn't load the title")).toBeTruthy();
    expect(screen.getByText("Couldn't load the description")).toBeTruthy();
    expect(screen.getByText("Sender: amount unknown")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "/transaction/0xC25a0b9681ABF6F090AEd71a8c08fB564b41dab6/1"
    );
  });
});
