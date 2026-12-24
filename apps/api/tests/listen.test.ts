import { describe, expect, it } from "vitest";
import { listenHost } from "../src/listen";

describe("API listen host", () => {
  it("defaults to localhost and honors HOST", () => {
    expect(listenHost({})).toBe("127.0.0.1");
    expect(listenHost({ HOST: "0.0.0.0" })).toBe("0.0.0.0");
  });
});
