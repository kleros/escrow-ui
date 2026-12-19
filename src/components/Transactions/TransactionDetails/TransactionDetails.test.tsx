import { render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { describe, expect, it, vi } from "vitest";
import { theme } from "theme/theme";
import { TimelineEventVariant } from "model/TimelineEvent";
import TransactionDetails from "./TransactionDetails";

const CID = "QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o";
let evidenceURI: unknown;

vi.mock("hooks/useTransactionDetails", () => ({
  useTransactionDetails: () => ({
    isFetching: false,
    data: {
      formattedStatus: "Pending",
      metaEvidence: {
        title: "Logo design",
        description: "Deliver the logo files.",
        subCategory: "General Service",
        amount: "1",
        sender: "0x1",
        receiver: "0x2",
        token: { ticker: "ETH", decimals: 18 },
        fileURIBroken: false,
        dueDateBroken: false,
      },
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
vi.mock("./Summary/Summary", () => ({ default: () => null }));
vi.mock("./Actions/Actions", () => ({ default: () => null }));

const renderDetails = (uri: unknown) => {
  evidenceURI = uri;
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
