import { render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { describe, expect, it, vi } from "vitest";
import { theme } from "theme/theme";
import type { Terms } from "model/Terms";
import { TimelineEventVariant } from "model/TimelineEvent";
import { formatDeadlineDate } from "utils/transaction";
import TransactionDetails from "./TransactionDetails";

const CID = "QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o";
const GOOD_TERMS: Terms = {
  title: "Logo design",
  description: "Deliver the logo files.",
  subCategory: "General Service",
  amount: "1",
  sender: "0x1111111111111111111111111111111111111111",
  receiver: "0x2222222222222222222222222222222222222222",
  token: { ticker: "ETH", decimals: 18 },
  fileURIBroken: false,
  dueDateBroken: false,
};
let evidenceURI: unknown;
let terms: Terms;

vi.mock("hooks/useTransactionDetails", () => ({
  useTransactionDetails: () => ({
    isFetching: false,
    data: {
      formattedStatus: "Pending",
      metaEvidence: terms,
      //As in the app: the amount in escrow needs the token's decimals, so it is unknown when the token is.
      amountInEscrow: terms.token ? "0.5" : undefined,
      expiryTimestamp: Date.parse("2026-02-01T12:00:00.000Z") / 1000,
      timeline: [
        {
          title: "Evidence submitted",
          date: "Jan 1, 2026",
          txURL: "https://etherscan.io/tx/0x1",
          variant: TimelineEventVariant.Evidence,
          evidenceURI,
        },
      ],
    },
  }),
}));
vi.mock("wagmi", () => ({ useAccount: () => ({ address: undefined }) }));
//Not under test, and they need chain or wallet state this test does not set up.
vi.mock("./Header/Header", () => ({ default: () => null }));
vi.mock("./Actions/Actions", () => ({ default: () => null }));

const renderDetails = (uri: unknown, escrowTerms: Terms = GOOD_TERMS) => {
  evidenceURI = uri;
  terms = escrowTerms;
  return render(
    <ThemeProvider theme={theme}>
      <TransactionDetails
        id={1n}
        contractAddress="0x0000000000000000000000000000000000000000"
      />
    </ThemeProvider>
  );
};

describe("TransactionDetails evidence link", () => {
  it("links evidence stored on IPFS", () => {
    renderDetails(`/ipfs/${CID}/evidence.pdf`);
    expect(
      screen.getByRole("link", { name: "View evidence" }).getAttribute("href")
    ).toMatch(new RegExp(`/ipfs/${CID}/evidence\\.pdf$`));
  });

  //parseEvidence already drops a non-string fileURI. These cases test the page's own check behind it.
  it.each([[1], [true], [{}], [["x"]]])(
    "shows the event without an evidence link for %j",
    (value) => {
      renderDetails(value);
      expect(
        screen.getByRole("link", { name: "View transaction" })
      ).toBeTruthy();
      expect(screen.queryByText("View evidence")).toBeNull();
    }
  );
});

//The page passes each terms field and its note flags to the sections that show them.
describe("TransactionDetails terms", () => {
  it("shows every terms field", () => {
    const dueDate = "2026-01-15T10:00:00.000Z";
    renderDetails(undefined, {
      ...GOOD_TERMS,
      fileURI: `/ipfs/${CID}/agreement.pdf`,
      dueDate,
    });
    expect(screen.getByText("General Service")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Logo design" })).toBeTruthy();
    expect(screen.getByText("1 ETH")).toBeTruthy();
    expect(screen.getByText("0.5 ETH")).toBeTruthy();
    expect(
      screen.getByText(formatDeadlineDate(new Date(dueDate)))
    ).toBeTruthy();
    expect(screen.getByText("Deliver the logo files.")).toBeTruthy();
    expect(
      screen
        .getAllByRole("link")
        .some((link) =>
          /\/agreement\.pdf$/.test(link.getAttribute("href") ?? "")
        )
    ).toBe(true);
    expect(screen.queryByText(/Couldn't load/)).toBeNull();
  });

  //One field at a time, so each note is tied to its own field. A summary box's note says only "Couldn't load",
  //so it is checked to sit under that field's label.
  it.each([
    ["title", { title: undefined }, "Couldn't load the title", null],
    [
      "escrow type",
      { subCategory: undefined },
      "Couldn't load the escrow type",
      null,
    ],
    ["amount", { amount: undefined }, "Couldn't load", "Original amount"],
    [
      "deadline",
      { dueDateBroken: true },
      "Couldn't load",
      "Delivery deadline (UTC)",
    ],
    [
      "description",
      { description: undefined },
      "Couldn't load the description",
      null,
    ],
    [
      "attached file",
      { fileURIBroken: true },
      "Couldn't load the attached file",
      null,
    ],
  ])(
    "shows only the %s note when that field is broken",
    (_field, broken, note, label) => {
      renderDetails(undefined, { ...GOOD_TERMS, ...broken });
      const notes = screen.getAllByText(/Couldn't load/);
      expect(notes.map((element) => element.textContent)).toEqual([note]);
      if (label)
        expect(screen.getByText(label).parentElement!.contains(notes[0])).toBe(
          true
        );
      expect(screen.getByText("0.5 ETH")).toBeTruthy();
    }
  );

  //Both amounts are in the token's units, so neither can be shown without it. The other fields still show.
  it("says both amounts couldn't load when the token isn't known", () => {
    renderDetails(undefined, { ...GOOD_TERMS, token: undefined });
    const notes = screen.getAllByText(/Couldn't load/);
    expect(notes.map((element) => element.textContent)).toEqual([
      "Couldn't load",
      "Couldn't load",
    ]);
    expect(
      screen.getByText("Original amount").parentElement!.contains(notes[0])
    ).toBe(true);
    expect(
      screen.getByText("Amount in escrow").parentElement!.contains(notes[1])
    ).toBe(true);
    expect(screen.getByRole("heading", { name: "Logo design" })).toBeTruthy();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });
});
