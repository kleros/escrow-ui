import { render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { describe, expect, it } from "vitest";
import { theme } from "theme/theme";
import Summary from "./Summary";

const EXPIRY = Date.parse("2026-02-01T12:00:00.000Z") / 1000;

const renderSummary = (props: {
  originalAmount?: string;
  deadline?: string;
  deadlineBroken?: boolean;
}) =>
  render(
    <ThemeProvider theme={theme}>
      <Summary
        escrowAmount="0.5"
        ticker="ETH"
        sender="0x1111111111111111111111111111111111111111"
        receiver="0x2222222222222222222222222222222222222222"
        expiryTime={EXPIRY}
        {...props}
      />
    </ThemeProvider>
  );

describe("Summary terms", () => {
  it("shows the original amount with its ticker", () => {
    renderSummary({ originalAmount: "1" });
    expect(screen.getByText("1 ETH")).toBeTruthy();
    expect(screen.getByText("0.5 ETH")).toBeTruthy();
  });

  it("says the amount couldn't be loaded", () => {
    renderSummary({});
    expect(screen.getByText("Couldn't load the amount")).toBeTruthy();
    expect(screen.queryByText(/undefined/)).toBeNull();
    expect(screen.getByText("0.5 ETH")).toBeTruthy();
  });

  it("shows the delivery deadline", () => {
    renderSummary({
      originalAmount: "1",
      deadline: "2026-01-15T10:00:00.000Z",
    });
    expect(screen.getByText("Delivery deadline (UTC)")).toBeTruthy();
    expect(screen.getByText("Jan 15, 2026, 10:00 AM")).toBeTruthy();
  });

  it("says the deadline couldn't be loaded", () => {
    renderSummary({ originalAmount: "1", deadlineBroken: true });
    expect(screen.getByText("Delivery deadline (UTC)")).toBeTruthy();
    expect(screen.getByText("Couldn't load the deadline")).toBeTruthy();
    expect(screen.queryByText("Invalid Date")).toBeNull();
  });

  //The old frontend did not ask for a deadline.
  it("shows no deadline when the terms have none", () => {
    renderSummary({ originalAmount: "1" });
    expect(screen.queryByText("Delivery deadline (UTC)")).toBeNull();
    expect(screen.getByText("Escrow expiry (UTC)")).toBeTruthy();
  });
});
