import { describe, expect, it } from "vitest";
import {
  fssaiInput,
  gstinInput,
  hsnInput,
  idLastFourInput,
  integerInput,
  isGstin,
  isPhoneNumber,
  moneyInput,
  phoneInput,
  pinInput,
} from "./input";

describe("phoneInput", () => {
  it("keeps only 10 digits", () => {
    expect(phoneInput("98a76-54321099")).toBe("9876543210");
    expect(isPhoneNumber("9876543210")).toBe(true);
    expect(isPhoneNumber("98765")).toBe(false);
  });
});

describe("moneyInput", () => {
  it("allows rupees with up to two decimal places", () => {
    expect(moneyInput("12a.345")).toBe("12.34");
    expect(moneyInput("10..5")).toBe("10.5");
  });
});

describe("other field filters", () => {
  it("strips invalid PIN, ID, HSN, FSSAI, GSTIN, and integer characters", () => {
    expect(pinInput("12ab34567")).toBe("123456");
    expect(idLastFourInput("12a34")).toBe("1234");
    expect(hsnInput("9963-31xx")).toBe("996331");
    expect(fssaiInput("123456789012345")).toBe("12345678901234");
    expect(gstinInput("27aaaaa0000a1z5!")).toBe("27AAAAA0000A1Z5");
    expect(isGstin("27AAAAA0000A1Z5")).toBe(true);
    expect(isGstin("short")).toBe(false);
    expect(integerInput("12a3")).toBe("123");
  });
});
