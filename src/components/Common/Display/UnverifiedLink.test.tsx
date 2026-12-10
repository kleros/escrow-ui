import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { theme } from "theme/theme";
import UnverifiedLink from "./UnverifiedLink";

const renderLink = (value?: string | null) =>
  render(
    <ThemeProvider theme={theme}>
      <UnverifiedLink value={value}>Contract details</UnverifiedLink>
    </ThemeProvider>
  );

const valueText = () =>
  screen.getByText(/^\(Link could not be verified: /).textContent ?? "";

const attributesHolding = (container: HTMLElement, needle: string) =>
  Array.from(container.querySelectorAll("*")).filter((element) =>
    Array.from(element.attributes).some((attribute) =>
      attribute.value.includes(needle)
    )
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
    expect(container.querySelector("a, [href]")).toBeNull();
  });

  it.each([
    "javascript:alert(1)",
    "http://other.example/a.pdf",
    "https://cdn.kleros.link/not-ipfs",
    "/ipfs/not-a-cid",
    "<b>x</b>",
  ])("shows %s as text after the document name, with no link", (value) => {
    const { container } = renderLink(value);
    expect(container.querySelector("a, [href]")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Contract details" })
    ).toBeNull();
    expect(container.textContent?.startsWith("Contract details")).toBe(true);
    expect(valueText()).toBe(`(Link could not be verified: ${value})`);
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

describe("UnverifiedLink with a very long value", () => {
  const long = "x".repeat(1_000_000);
  const writeText = vi.fn();

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
  });

  it("shows the first 120 characters and an ellipsis", () => {
    renderLink(long);
    expect(valueText()).toBe(`(Link could not be verified: ${"x".repeat(120)}…)`);
  });

  it("shows a value of 120 characters whole, with no expand button", () => {
    renderLink("a".repeat(120));
    expect(valueText()).toBe(`(Link could not be verified: ${"a".repeat(120)})`);
    expect(screen.queryByRole("button", { name: "Show full link" })).toBeNull();
  });

  it("expands in place up to 10,000 characters", () => {
    renderLink(long);
    fireEvent.click(screen.getByRole("button", { name: "Show full link" }));
    expect(valueText()).toBe(
      `(Link could not be verified: ${"x".repeat(10_000)}…)`
    );
    expect(screen.queryByRole("button", { name: "Show full link" })).toBeNull();
  });

  it("expands a value under 10,000 characters whole", () => {
    renderLink("y".repeat(500));
    fireEvent.click(screen.getByRole("button", { name: "Show full link" }));
    expect(valueText()).toBe(`(Link could not be verified: ${"y".repeat(500)})`);
  });

  it("copies the exact full value, untrimmed", () => {
    const padded = ` ${long} `;
    renderLink(padded);
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toBe(padded);
  });

  it("never puts the value in an attribute, collapsed or expanded", () => {
    const { container } = renderLink(long);
    expect(attributesHolding(container, "xxxxxxxx")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Show full link" }));
    expect(attributesHolding(container, "xxxxxxxx")).toEqual([]);
  });

  it("never puts a short or whitespace-padded value in an attribute", () => {
    const { container } = renderLink(`  \n${"z".repeat(500)}\t `);
    expect(attributesHolding(container, "zzzzzzzz")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Show full link" }));
    expect(attributesHolding(container, "zzzzzzzz")).toEqual([]);
    const short = renderLink("short-unverified-value");
    expect(attributesHolding(short.container, "short-unverified-value")).toEqual(
      []
    );
  });

  it("collapses again when the value changes after an expansion", () => {
    const first = "x".repeat(1000);
    const second = "y".repeat(1000);
    const { rerender } = renderLink(first);
    fireEvent.click(screen.getByRole("button", { name: "Show full link" }));
    expect(valueText()).toBe(`(Link could not be verified: ${first})`);
    rerender(
      <ThemeProvider theme={theme}>
        <UnverifiedLink value={second}>Contract details</UnverifiedLink>
      </ThemeProvider>
    );
    expect(valueText()).toBe(
      `(Link could not be verified: ${second.slice(0, 120)}…)`
    );
    expect(screen.getByRole("button", { name: "Show full link" })).toBeTruthy();
  });
});

describe("UnverifiedLink with an https value", () => {
  it("leaves no title or href on the button", () => {
    const value = `https://other.example/${"a".repeat(1000)}`;
    const { container } = renderLink(value);
    expect(screen.getByRole("button", { name: "Contract details" })).toBeTruthy();
    expect(container.querySelector("[title], [href]")).toBeNull();
    expect(attributesHolding(container, "aaaaaaaa")).toEqual([]);
  });

  it("keeps the confirm for a value of 2048 characters", () => {
    const value = `https://other.example/${"a".repeat(
      2048 - "https://other.example/".length
    )}`;
    expect(value).toHaveLength(2048);
    renderLink(value);
    expect(screen.getByRole("button", { name: "Contract details" })).toBeTruthy();
  });

  it("keeps the confirm when the value is padded with whitespace", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderLink("  https://other.example/terms.pdf \n");
    fireEvent.click(screen.getByRole("button", { name: "Contract details" }));
    expect(open).toHaveBeenCalledWith(
      "https://other.example/terms.pdf",
      "_blank",
      "noopener,noreferrer"
    );
    vi.restoreAllMocks();
  });

  it("shows a value over 2048 characters as clipped text with the preview and copy controls", () => {
    const value = `https://other.example/${"a".repeat(2100)}`;
    renderLink(value);
    expect(
      screen.queryByRole("button", { name: "Contract details" })
    ).toBeNull();
    expect(valueText()).toBe(
      `(Link could not be verified: ${value.slice(0, 120)}…)`
    );
    expect(screen.getByRole("button", { name: "Show full link" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
  });

  it("applies the 2048 cap to the stored value, not to its trimmed form", () => {
    renderLink(`${" ".repeat(3000)}https://other.example/terms.pdf`);
    expect(
      screen.queryByRole("button", { name: "Contract details" })
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy();
  });
});

describe("UnverifiedLink with a URL that has credentials", () => {
  it.each([
    "https://cdn.kleros.link@evil.example/ipfs/terms.pdf",
    "https://user:secret@other.example/terms.pdf",
    "https://:secret@other.example/terms.pdf",
  ])("shows %s as text, with no button and no href", (value) => {
    const { container } = renderLink(value);
    expect(
      screen.queryByRole("button", { name: "Contract details" })
    ).toBeNull();
    expect(container.querySelector("a, [href]")).toBeNull();
    expect(valueText()).toBe(`(Link could not be verified: ${value})`);
  });
});
