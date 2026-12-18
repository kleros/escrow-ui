// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseEvidence } from "./evidence";

const JSON_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/evidence.json";
const FILE_URI =
  "/ipfs/QmT78zSuBmuS4z925WZfrqQ1qHaJ56DQaTfyMUF7F8ff5o/file.pdf";

//Bodies are parsed from JSON text, as ipfsFetch returns them.
const parse = (json: string) => parseEvidence(JSON.parse(json), JSON_URI);

describe("parseEvidence", () => {
  it("keeps a name and file", () => {
    expect(
      parse(`{"name":"Invoice","description":"Paid","fileURI":"${FILE_URI}"}`)
    ).toEqual({ name: "Invoice", fileURI: FILE_URI });
  });

  //Older evidence was plain text with no file: it links to its own JSON.
  it.each([
    `{"name":"Invoice","description":"Paid"}`,
    `{"name":"Invoice","fileURI":""}`,
    `{"name":"Invoice","fileURI":null}`,
  ])("links %s to the evidence JSON", (json) => {
    expect(parse(json)).toEqual({ name: "Invoice", fileURI: JSON_URI });
  });

  it.each([
    `{"fileURI":"${FILE_URI}"}`,
    `{"name":null,"fileURI":"${FILE_URI}"}`,
  ])("keeps the file of %s, which has no name", (json) => {
    expect(parse(json)).toEqual({ name: undefined, fileURI: FILE_URI });
  });

  //The first two throw when turned into text.
  it.each([
    `{"toString":1}`,
    `[{"toString":1}]`,
    "{}",
    `["Invoice"]`,
    "5",
    "false",
  ])("drops a name of %s and keeps the file", (name) => {
    expect(parse(`{"name":${name},"fileURI":"${FILE_URI}"}`)).toEqual({
      name: undefined,
      fileURI: FILE_URI,
    });
  });

  it.each([`{"toString":1}`, `["${FILE_URI}"]`, "1", "0", "true", "false"])(
    "drops a file of %s and keeps the name",
    (fileURI) => {
      expect(parse(`{"name":"Invoice","fileURI":${fileURI}}`)).toEqual({
        name: "Invoice",
        fileURI: undefined,
      });
    }
  );

  //Whitespace is kept: a whitespace-only file is not treated as missing, so it gets no JSON link.
  it.each([
    [
      `{"name":" Invoice ","fileURI":" ${FILE_URI} "}`,
      " Invoice ",
      ` ${FILE_URI} `,
    ],
    [`{"name":"Invoice","fileURI":"  "}`, "Invoice", "  "],
  ])("keeps the strings of %s unchanged", (json, name, fileURI) => {
    expect(parse(json)).toEqual({ name, fileURI });
  });

  it("drops a bad name and a bad file together", () => {
    expect(parse(`{"name":{"toString":1},"fileURI":1}`)).toEqual({
      name: undefined,
      fileURI: undefined,
    });
  });

  it("links evidence with a bad name and no file to the evidence JSON", () => {
    expect(parse(`{"name":{"toString":1}}`)).toEqual({
      name: undefined,
      fileURI: JSON_URI,
    });
  });

  it.each(["null", "1", `"Invoice"`, "true", "[]", `[{"name":"Invoice"}]`])(
    "treats %s, which is not an object, as unreadable",
    (json) => {
      expect(parse(json)).toBeNull();
    }
  );
});
