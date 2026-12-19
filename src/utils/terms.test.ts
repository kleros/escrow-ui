// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { EscrowToken } from "model/EscrowToken";
import { buildMetaEvidence } from "./metaEvidence";
import { parseTerms, toTerms } from "./terms";

const SENDER = "0x1111111111111111111111111111111111111111";
const RECEIVER = "0x2222222222222222222222222222222222222222";
const FILE_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/file.pdf";
const DUE_DATE = "Due Date (Local Time)";

//Bodies are parsed from JSON text, as ipfsFetch returns them.
const parse = (json: string) => parseTerms(JSON.parse(json));
const parseWith = (fields: Record<string, unknown>) =>
  parseTerms({ title: "Logo design", ...fields });
const tokenTerms = (token: unknown) =>
  toTerms({ title: "Logo design", token }, SENDER, RECEIVER, false);

//Two mainnet terms files: their fields and values, with some fields the app ignores left out and the descriptions shortened.
//Escrow 1 on the ETH non-technical contract, made by the old frontend: no token, no extraData.
const OLD_FRONTEND_ETH_TERMS = {
  category: "Escrow",
  subCategory: "General",
  arbitrableAddress: "0xE2Dd8CCe2c33a04215074ADb4B5820B765d8Ed9D",
  title: "Kleros Whale Juror Service : Mr A on case 72",
  description: "Ethereum address 0xbC61...c175 should receive 0.05 ETH.",
  sender: "0x010afb8548a5D1a3a3D62f58CA0a5A1329974206",
  receiver: "0xbC6197BFf0316c808456a36658807DCb199bC175",
  amount: "0.05",
  timeout: 2743624,
  arbitrator: "0x988b3a538b618c7a603e1c11ab82cd16dbe28069",
};
//Escrow 0 on the token non-technical contract: decimals stored as a string.
const TOKEN_TERMS = {
  subCategory: "Cryptocurrency Transaction",
  arbitrableAddress: "0xC25a0b9681ABF6F090AEd71a8c08fB564b41dab6",
  title: "Test PNK Mainnet",
  description: "Bitcoin address my-bitcoin-address should receive .0001 BTC.",
  sender: "0xac96570CF5bb71e557f117651Ce4B100B6d06af8",
  receiver: "0x91b9721294010676e0A46a45A462374c2A8f6314",
  amount: "10",
  timeout: 81662,
  token: {
    name: "Kleros",
    ticker: "PNK",
    address: "0x93ED3FBe21207Ec2E8f2d3c3de6e058Cb73Bc04d",
    decimals: "18",
  },
  extraData: {
    Blockchain: "Bitcoin",
    [DUE_DATE]: "2019-08-07T14:00:00.000Z",
  },
  invoice: false,
};

describe("parseTerms", () => {
  //Not a JSON object: the escrow can't be shown, as when the file fails to load.
  it.each([
    [null],
    [undefined],
    ["x"],
    [""],
    [1],
    [0],
    [true],
    [false],
    [[]],
    [[{ title: "a" }]],
  ])("returns null for %j", (content) => {
    expect(parseTerms(content)).toBeNull();
  });

  it("keeps every field of a well-formed file", () => {
    expect(
      parse(
        JSON.stringify({
          title: "Logo design",
          description: "Deliver the logo files.",
          subCategory: "General Service",
          amount: "1.5",
          fileURI: FILE_URI,
          token: { ticker: "PNK", decimals: 18 },
          extraData: { [DUE_DATE]: "2026-01-15T10:00:00.000Z" },
        })
      )
    ).toEqual({
      title: "Logo design",
      description: "Deliver the logo files.",
      subCategory: "General Service",
      amount: "1.5",
      fileURI: FILE_URI,
      fileURIBroken: false,
      dueDate: "2026-01-15T10:00:00.000Z",
      dueDateBroken: false,
      token: { ticker: "PNK", decimals: 18 },
    });
  });

  it("leaves every field out of an empty object", () => {
    expect(parse("{}")).toEqual({
      title: undefined,
      description: undefined,
      subCategory: undefined,
      amount: undefined,
      fileURI: undefined,
      fileURIBroken: false,
      dueDate: undefined,
      dueDateBroken: false,
      token: undefined,
    });
  });

  describe.each(["title", "description", "subCategory", "amount"] as const)(
    "%s",
    (field) => {
      it.each(["text", ""])("keeps the string %j", (value) => {
        expect(parse(JSON.stringify({ [field]: value }))?.[field]).toBe(value);
      });

      //A number is shown as text, as it was before the check.
      it.each([
        [1, "1"],
        [0, "0"],
        [1.5, "1.5"],
        [-2, "-2"],
      ])("shows the number %j as %j", (value, expected) => {
        expect(parse(JSON.stringify({ [field]: value }))?.[field]).toBe(
          expected
        );
      });

      //The first two throw when React or toLowerCase gets them.
      it.each([`{"toString":1}`, "{}", `["text"]`, "true", "false", "null"])(
        "drops %s",
        (value) => {
          //Only the field is dropped: the escrow still shows.
          const terms = parse(`{"${field}":${value}}`);
          expect(terms).not.toBeNull();
          expect(terms?.[field]).toBeUndefined();
        }
      );

      //JSON can't hold these, but nothing else may reach the page as text.
      it.each([Infinity, NaN])("drops %s", (value) => {
        const terms = parseTerms({ [field]: value });
        expect(terms).not.toBeNull();
        expect(terms?.[field]).toBeUndefined();
      });

      it("keeps the other fields when it is wrong", () => {
        const good = {
          title: "Logo design",
          description: "Deliver.",
          subCategory: "General Service",
          amount: "1",
        };
        expect(parseTerms({ ...good, [field]: { a: 1 } })).toMatchObject({
          ...good,
          [field]: undefined,
        });
      });
    }
  );

  describe("fileURI", () => {
    it("links a non-empty string", () => {
      expect(parseWith({ fileURI: FILE_URI })).toMatchObject({
        fileURI: FILE_URI,
        fileURIBroken: false,
      });
    });

    //No attachment, as the old frontend wrote it.
    it.each([[undefined], [null], [""]])("shows no link for %j", (fileURI) => {
      expect(parseWith({ fileURI })).toMatchObject({
        fileURI: undefined,
        fileURIBroken: false,
      });
    });

    it.each([[{ a: 1 }], [1], [0], [true], [false], [[FILE_URI]]])(
      "says the attachment couldn't be loaded for %j",
      (fileURI) => {
        expect(parseWith({ fileURI })).toMatchObject({
          fileURI: undefined,
          fileURIBroken: true,
        });
      }
    );
  });

  describe("due date", () => {
    it.each([
      "2026-01-15T10:00:00.000Z",
      //A date and time with no time zone also parses.
      "2026-01-15T10:00",
      "2019-08-07",
    ])("keeps the date %j", (dueDate) => {
      expect(parseWith({ extraData: { [DUE_DATE]: dueDate } })).toMatchObject({
        dueDate,
        dueDateBroken: false,
      });
    });

    //No deadline, as the old frontend wrote it.
    it.each([[undefined], [null], [""]])("has no deadline for %j", (value) => {
      expect(parseWith({ extraData: { [DUE_DATE]: value } })).toMatchObject({
        dueDate: undefined,
        dueDateBroken: false,
      });
    });

    it.each([["not a date"], [1767000000], [{ a: 1 }], [true], [["2026"]]])(
      "says the deadline couldn't be loaded for %j",
      (value) => {
        expect(parseWith({ extraData: { [DUE_DATE]: value } })).toMatchObject({
          dueDate: undefined,
          dueDateBroken: true,
        });
      }
    );

    it.each([[undefined], [null], ["x"], [1], [true], [[]], [["x"]]])(
      "has no deadline when extraData is %j",
      (extraData) => {
        expect(parseWith({ extraData })).toMatchObject({
          dueDate: undefined,
          dueDateBroken: false,
        });
      }
    );
  });
});

describe("toTerms", () => {
  it("returns null when the file is not an object", () => {
    for (const content of [null, undefined, "x", 1, true, []]) {
      expect(toTerms(content, SENDER, RECEIVER, true)).toBeNull();
      expect(toTerms(content, SENDER, RECEIVER, false)).toBeNull();
    }
  });

  it("takes the sender and receiver from the contract, not the file", () => {
    expect(
      toTerms(
        { sender: "0xdead", receiver: { a: 1 }, title: "Logo design" },
        SENDER,
        RECEIVER,
        true
      )
    ).toMatchObject({ sender: SENDER, receiver: RECEIVER });
  });

  describe("ETH contract", () => {
    it.each([
      [undefined],
      [null],
      ["PNK"],
      [{ ticker: "PNK", decimals: 6 }],
      [{ ticker: "", decimals: "x" }],
    ])("uses ETH with 18 decimals when the file's token is %j", (token) => {
      expect(
        toTerms({ title: "Logo design", token }, SENDER, RECEIVER, true)?.token
      ).toEqual({ ticker: "ETH", decimals: 18 });
    });

    it("reads an old-frontend file with no token", () => {
      expect(toTerms(OLD_FRONTEND_ETH_TERMS, SENDER, RECEIVER, true)).toEqual({
        sender: SENDER,
        receiver: RECEIVER,
        token: { ticker: "ETH", decimals: 18 },
        title: "Kleros Whale Juror Service : Mr A on case 72",
        description: "Ethereum address 0xbC61...c175 should receive 0.05 ETH.",
        subCategory: "General",
        amount: "0.05",
        fileURI: undefined,
        fileURIBroken: false,
        dueDate: undefined,
        dueDateBroken: false,
      });
    });
  });

  describe("token contract", () => {
    it("reads a file whose decimals are a string", () => {
      expect(toTerms(TOKEN_TERMS, SENDER, RECEIVER, false)).toEqual({
        sender: SENDER,
        receiver: RECEIVER,
        token: { ticker: "PNK", decimals: 18 },
        title: "Test PNK Mainnet",
        description:
          "Bitcoin address my-bitcoin-address should receive .0001 BTC.",
        subCategory: "Cryptocurrency Transaction",
        amount: "10",
        fileURI: undefined,
        fileURIBroken: false,
        dueDate: "2019-08-07T14:00:00.000Z",
        dueDateBroken: false,
      });
    });

    it.each([
      [18, 18],
      ["6", 6],
      ["18", 18],
      [0, 0],
      ["0", 0],
      [255, 255],
      ["255", 255],
      ["018", 18],
    ])("accepts decimals %j as %j", (decimals, expected) => {
      expect(tokenTerms({ ticker: "USDC", decimals })?.token).toEqual({
        ticker: "USDC",
        decimals: expected,
      });
    });

    //The escrow's amounts can't be shown without the token, so it is hidden.
    it.each([
      ["6.5"],
      [-1],
      ["-1"],
      [256],
      ["256"],
      ["abc"],
      [""],
      [" 6"],
      ["1e1"],
      ["0018"],
      [1.5],
      [null],
      [undefined],
      [true],
      [{}],
      [[6]],
    ])("hides the escrow when decimals are %j", (decimals) => {
      expect(tokenTerms({ ticker: "USDC", decimals })).toBeNull();
    });

    it.each([[""], [undefined], [null], [1], [{}], [["USDC"]]])(
      "hides the escrow when the ticker is %j",
      (ticker) => {
        expect(tokenTerms({ ticker, decimals: 6 })).toBeNull();
      }
    );

    it.each([[undefined], [null], ["USDC"], [1], [[]], [{}]])(
      "hides the escrow when the token is %j",
      (token) => {
        expect(tokenTerms(token)).toBeNull();
      }
    );
  });
});

//The create flow writes the terms file with buildMetaEvidence. Every new escrow must read back in full.
describe("buildMetaEvidence -> toTerms", () => {
  const USDC: EscrowToken = {
    name: "USD Coin",
    ticker: "USDC",
    address: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
    logo: "usdc.png",
    decimals: 6,
  };
  const ETH: EscrowToken = {
    name: "Ether",
    ticker: "ETH",
    address: "0x0000000000000000000000000000000000000000",
    logo: "eth.png",
    decimals: 18,
  };
  //Stored as JSON on IPFS and read back with ipfsFetch.
  const roundTrip = (
    token: EscrowToken,
    arbitrableAddress: string,
    isEthContract: boolean,
    agreementFileURI?: string
  ) =>
    toTerms(
      JSON.parse(
        JSON.stringify(
          buildMetaEvidence({
            agreementFileURI,
            amount: "2.5",
            arbitrableAddress,
            description: "Deliver the logo files.",
            deadline: "2026-01-15T10:00:00.000Z",
            timeout: 864000,
            receiverAddress: RECEIVER,
            senderAddress: SENDER,
            escrowType: "General Service",
            title: "Logo design",
            token,
          })
        )
      ),
      SENDER,
      RECEIVER,
      isEthContract
    );
  const fields = {
    sender: SENDER,
    receiver: RECEIVER,
    title: "Logo design",
    description: "Deliver the logo files.",
    subCategory: "General Service",
    amount: "2.5",
    fileURIBroken: false,
    dueDate: "2026-01-15T10:00:00.000Z",
    dueDateBroken: false,
  };

  it("reads an ETH escrow with an attached file", () => {
    expect(
      roundTrip(
        ETH,
        "0x0d67440946949fe293b45c52efd8a9b3d51e2522",
        true,
        FILE_URI
      )
    ).toEqual({
      ...fields,
      token: { ticker: "ETH", decimals: 18 },
      fileURI: FILE_URI,
    });
  });

  it("reads a token escrow with no attached file", () => {
    expect(
      roundTrip(USDC, "0xBCf0d1AD453728F75e9cFD4358ED187598A45e6c", false)
    ).toEqual({
      ...fields,
      token: { ticker: "USDC", decimals: 6 },
      fileURI: undefined,
    });
  });
});
