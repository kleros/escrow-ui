import { render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { describe, expect, it } from "vitest";
import { theme } from "theme/theme";
import Agreement from "./Agreement";

const CID = "QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o";

const renderAgreement = (props: {
  description?: string;
  agreementDocURI?: string;
  agreementDocBroken?: boolean;
}) =>
  render(
    <ThemeProvider theme={theme}>
      <Agreement {...props} />
    </ThemeProvider>
  );

describe("Agreement terms", () => {
  it("shows the description and links the attached file", () => {
    renderAgreement({
      description: "Deliver the logo files.",
      agreementDocURI: `/ipfs/${CID}/file.pdf`,
    });
    expect(screen.getByText("Deliver the logo files.")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Contract details" })
        .getAttribute("href")
    ).toMatch(new RegExp(`/ipfs/${CID}/file\\.pdf$`));
  });

  it("says the description couldn't be loaded", () => {
    renderAgreement({});
    expect(screen.getByText("Couldn't load the description")).toBeTruthy();
  });

  it("says the attached file couldn't be loaded, with no link", () => {
    renderAgreement({
      description: "Deliver the logo files.",
      agreementDocBroken: true,
    });
    expect(screen.getByText("Couldn't load the attached file")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText("Contract details")).toBeNull();
  });

  it("shows neither a note nor a link when there is no attached file", () => {
    renderAgreement({ description: "Deliver the logo files." });
    expect(screen.queryByText("Couldn't load the attached file")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
