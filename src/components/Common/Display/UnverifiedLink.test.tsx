import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { afterEach, describe, expect, it, vi } from "vitest";
import { theme } from "theme/theme";
import UnverifiedLink from "./UnverifiedLink";

const renderLink = (value?: string | null) =>
  render(
    <ThemeProvider theme={theme}>
      <UnverifiedLink value={value}>Contract details</UnverifiedLink>
    </ThemeProvider>
  );

describe("UnverifiedLink", () => {
  afterEach(() => vi.restoreAllMocks());

  it("opens an https link on another site only after a confirm naming the host", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { container } = renderLink("https://other.example/terms.pdf");
    expect(container.querySelector("a, [href]")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Contract details" }));
    expect(confirm.mock.calls[0][0]).toContain("other.example");
    expect(open).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Contract details" }));
    expect(open).toHaveBeenCalledWith(
      "https://other.example/terms.pdf",
      "_blank",
      "noopener,noreferrer"
    );
  });

  it.each([
    "javascript:alert(1)",
    "http://other.example/a.pdf",
    "https://cdn.kleros.link/not-ipfs",
    "/ipfs/not-a-cid",
    "<b>x</b>",
  ])("shows %s as text after the document name, with no link", (value) => {
    const { container } = renderLink(value);
    expect(container.querySelector("a, button, [href]")).toBeNull();
    expect(container.textContent).toBe(
      `Contract details(Link could not be verified: ${value})`
    );
  });

  it.each(["", "   ", null, undefined])("renders nothing for %j", (value) => {
    const { container } = renderLink(value);
    expect(container.innerHTML).toBe("");
  });

  //Stored JSON is untyped at runtime: another party can write any JSON value here.
  it.each([[1], [1.5], [true], [{}], [["x"]]])(
    "renders nothing for the non-string %j",
    (value) => {
      const { container } = renderLink(value as unknown as string);
      expect(container.innerHTML).toBe("");
    }
  );
});
