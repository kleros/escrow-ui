import { render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { describe, expect, it } from "vitest";
import { theme } from "theme/theme";
import TitleAndType from "./TitleAndType";

const renderTitle = (props: { escrowType?: string; title?: string }) =>
  render(
    <ThemeProvider theme={theme}>
      <TitleAndType {...props} />
    </ThemeProvider>
  );

describe("TitleAndType", () => {
  it("shows the escrow type and title", () => {
    renderTitle({ escrowType: "General Service", title: "Logo design" });
    expect(screen.getByText("General Service")).toBeTruthy();
    expect(screen.getByRole("heading").textContent).toBe("Logo design");
  });

  it("says the title couldn't be loaded", () => {
    renderTitle({ escrowType: "General Service" });
    expect(screen.getByRole("heading").textContent).toBe(
      "Couldn't load the title"
    );
    expect(screen.getByText("General Service")).toBeTruthy();
  });

  it("says the escrow type couldn't be loaded", () => {
    renderTitle({ title: "Logo design" });
    expect(screen.getByText("Couldn't load the escrow type")).toBeTruthy();
    expect(screen.getByRole("heading").textContent).toBe("Logo design");
  });
});
