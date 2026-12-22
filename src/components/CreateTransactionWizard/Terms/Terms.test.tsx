import { act, render, screen } from "@testing-library/react";
import { ThemeProvider } from "styled-components";
import { describe, expect, it, vi } from "vitest";
import { NewTransactionProvider } from "context/newTransaction/NewTransactionProvider";
import { useNewTransactionContext } from "context/newTransaction/useNewTransactionContext";
import { theme } from "theme/theme";
import Terms from "./Terms";

//Lisbon's offset was -0:36:45 until 1912. A date with that offset can be written as text, but not read back.
vi.hoisted(() => vi.stubEnv("TZ", "Europe/Lisbon"));
vi.mock("wagmi", () => ({ useAccount: () => ({}) }));

const Deadline = () => {
  const { deadline } = useNewTransactionContext();
  return <output>{deadline ? deadline.toDate().toISOString() : "none"}</output>;
};

//The Terms step, or what the wizard holds once the user leaves it.
const wizard = (step: "terms" | "after") => (
  <ThemeProvider theme={theme}>
    <NewTransactionProvider>
      {step === "terms" ? (
        <Terms next={() => {}} back={() => {}} />
      ) : (
        <Deadline />
      )}
    </NewTransactionProvider>
  </ThemeProvider>
);

const segment = (name: string) =>
  screen.getByRole("spinbutton", { name: new RegExp(`^${name}`) });

//jsdom doesn't turn key presses into input, so this sends the event a browser would.
const input = (name: string, init: InputEventInit) =>
  act(() => {
    segment(name).focus();
    segment(name).dispatchEvent(
      new InputEvent("beforeinput", {
        ...init,
        bubbles: true,
        cancelable: true,
      })
    );
  });

const typeDeadline = () => {
  const digits = {
    month: "07",
    day: "15",
    year: "2050",
    hour: "14",
    minute: "30",
  };
  for (const [name, text] of Object.entries(digits)) {
    for (const data of text) input(name, { inputType: "insertText", data });
  }
};

const clearDeadline = () => {
  for (const name of ["month", "day", "year", "hour", "minute"]) {
    //One Backspace per digit
    for (let i = 0; i < 4; i++) {
      input(name, { inputType: "deleteContentBackward" });
    }
  }
};

describe("Terms", () => {
  //The year is 2, 20 and 205 on the way to 2050.
  it("takes a year typed digit by digit", () => {
    const { rerender } = render(wizard("terms"));
    typeDeadline();

    rerender(wizard("after"));
    //Lisbon is an hour ahead of UTC in July.
    expect(screen.getByRole("status").textContent).toMatch(
      /^2050-07-15T13:30:/
    );
  });

  it("keeps the local time zone for a deadline cleared and typed again after leaving the step", () => {
    const { rerender } = render(wizard("terms"));
    clearDeadline();
    rerender(wizard("after"));
    expect(screen.getByRole("status").textContent).toBe("none");

    rerender(wizard("terms"));
    typeDeadline();
    expect(screen.getByText("GMT+1")).toBeTruthy();

    rerender(wizard("after"));
    expect(screen.getByRole("status").textContent).toMatch(
      /^2050-07-15T13:30:/
    );
  });
});
