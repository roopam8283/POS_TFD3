import { describe, expect, it } from "vitest";
import { renderBill, renderBillSlip } from "../src/render/bill";
import { sampleBillInput, mixedTaxRoomSample } from "../src/render/samples";
import { renderKot } from "../src/render/kot";
import { renderEventSheet } from "../src/render/event-sheet";
import { renderBookingReceipt } from "../src/render/booking-receipt";
import { encodeDocument, encodeEscPos } from "../src/escpos";
import { defaultTemplateSnapshot } from "../src/render/bill-layout";

describe("print rendering", () => {
  it("renders a KOT with station items and notes", () => {
    const text = renderKot({
      orderNumber: "12",
      tableOrToken: "Table T1",
      time: "2026-12-21 10:00:00",
      staffName: "Waiter",
      station: "main_kitchen",
      items: [{ quantity: 2, name: "Dal Tadka", note: "less spicy" }],
    });
    expect(text).toContain("KOT");
    expect(text).toContain("Order 12");
    expect(text).toContain("Table T1");
    expect(text).toContain("2 x Dal Tadka");
    expect(text).toContain("less spicy");
    expect(text).not.toContain("DUPLICATE");
  });

  it("renders a tax invoice with tax rates, payments, and signatory", () => {
    const text = renderBill(sampleBillInput("ground_dining"));
    expect(text).toContain("Tax Invoice");
    expect(text).toContain("Top Family Dhaba");
    expect(text).toContain("Bill No. 2026-27-12");
    expect(text).toContain("Date 10-Dec-2026");
    expect(text).toContain("Table No. T1");
    expect(text).toContain("Guest Name Riya");
    expect(text).toContain("Waiter Waiter");
    expect(text).toContain("PARTICULARS");
    expect(text).toContain("CGST@2.5");
    expect(text).toContain("SGST@2.5");
    expect(text).toContain("Net Bill Amount");
    expect(text).toContain("UPI");
    expect(text).toContain("Auth. Signatory");
  });

  it("renders stall, banquet, and mixed-tax room samples", () => {
    const stall = renderBill(sampleBillInput("outdoor_stall"));
    expect(stall).toContain("Token No. 42");
    expect(stall).toContain("Cashier Cashier");
    expect(stall).not.toContain("Table No.");
    expect(stall).not.toContain("Guest Name");

    const banquet = renderBill(sampleBillInput("banquet"));
    expect(banquet).toContain("Event Wedding");
    expect(banquet).toContain("Hall Hall");
    expect(banquet).toContain("Guests 100");
    expect(banquet).toContain("Advance paid");
    expect(banquet).toContain("Balance due");
    expect(banquet).not.toContain("Balance paid");

    const room = renderBill(mixedTaxRoomSample());
    expect(room).toContain("Room No. 201");
    expect(room).toContain("Nights 2");
    expect(room).toContain("GSTIN 06AAAAA0000A1Z5");
    expect(room).toContain("CGST@2.5");
    expect(room).toContain("CGST@6");
    expect(room).toContain("CGST@9");
    expect(room).toContain("Advance paid");
    expect(room).toContain("Balance paid");
    expect(room).not.toContain("Balance due");
  });

  it("wraps long names and keeps 5-digit amounts aligned", () => {
    const sample = sampleBillInput("ground_dining");
    sample.items = [
      {
        quantity: 1,
        name: "Special family platter with extra butter and coriander chutney",
        unitPricePaise: 9999900,
      },
    ];
    sample.totalPaise = 9999900;
    const text = renderBill(sample);
    const amountLine = text
      .split("\n")
      .find((row) => row.includes("Rs.99999.00") && row.includes("1"));
    expect(amountLine).toBeTruthy();
    expect(amountLine?.length).toBe(42);
    expect(text).toContain("coriander");
    expect(text).toContain("chutney");
  });

  it("omits hidden fields and applies zone overrides", () => {
    const sample = sampleBillInput("ground_dining");
    sample.template = {
      ...sample.template,
      toggles: {
        ...sample.template.toggles,
        serialColumn: false,
        guestName: false,
        waiter: false,
        table: false,
        taxBreakup: false,
        paymentLines: false,
        signatory: false,
      },
    };
    const text = renderBill(sample);
    expect(text).not.toContain("SN ");
    expect(text).not.toContain("Guest Name");
    expect(text).not.toContain("Waiter");
    expect(text).not.toContain("Table No.");
    expect(text).not.toContain("CGST");
    expect(text).not.toContain("UPI");
    expect(text).not.toContain("Auth. Signatory");
  });

  it("summarises room nights when the template asks for it", () => {
    const sample = mixedTaxRoomSample();
    sample.template = {
      ...sample.template,
      style: { ...sample.template.style, roomNightsMode: "summarised" },
    };
    const text = renderBill(sample);
    expect(text).toContain("charges");
    expect(text).toContain("nights)");
    expect(text).not.toContain("Room night 08-Dec-2026");
    expect(text).toContain("Dal Tadka");
  });

  it("prints HSN only when enabled and a code is present", () => {
    const sample = sampleBillInput("ground_dining");
    sample.items[0]!.hsnSac = "996331";
    expect(renderBill(sample)).not.toContain("HSN/SAC");
    sample.template = {
      ...sample.template,
      toggles: { ...sample.template.toggles, hsnSac: true },
    };
    expect(renderBill(sample)).toContain("HSN/SAC 996331");
  });

  it("preview text matches the slip text used for print", () => {
    const sample = sampleBillInput("rooms");
    const slip = renderBillSlip(sample);
    expect(slip.text).toBe(renderBill(sample));
    expect(slip.document.parts.length).toBeGreaterThan(0);
  });

  it("marks duplicate slips and adds cut plus optional drawer pulse", () => {
    const text = renderKot({
      orderNumber: "12",
      tableOrToken: "Table T1",
      time: "now",
      staffName: "Waiter",
      station: "main_kitchen",
      items: [{ quantity: 1, name: "Dal Tadka", note: null }],
      isDuplicate: true,
    });
    expect(text).toContain("DUPLICATE");

    const withoutDrawer = encodeEscPos("hello");
    const withDrawer = encodeEscPos("hello", { openDrawer: true });
    expect(withoutDrawer.includes(Buffer.from([0x1b, 0x70]))).toBe(false);
    expect(withDrawer.includes(Buffer.from([0x1b, 0x70]))).toBe(true);
    expect(withoutDrawer.includes(Buffer.from([0x1d, 0x56]))).toBe(true);

    const raster = encodeDocument({
      copies: 1,
      parts: [{ type: "raster", kind: "rupee" }],
    });
    expect(raster.includes(Buffer.from([0x1d, 0x76, 0x30]))).toBe(true);
  });

  it("renders an event sheet and a booking receipt", () => {
    const sheet = renderEventSheet({
      outletName: "Top Family Dhaba",
      customerName: "Asha",
      eventType: "Wedding",
      hallName: "Hall",
      startsAt: "2027-02-10 10:00",
      endsAt: "2027-02-10 16:00",
      guestCount: 100,
      menuLines: ["100 x Banquet package"],
      notes: ["Manager: Need stage"],
      specialRequests: "Jain food",
    });
    expect(sheet).toContain("EVENT SHEET");
    expect(sheet).toContain("100 x Banquet package");
    expect(sheet).toContain("Jain food");

    const receipt = renderBookingReceipt({
      outletName: "Top Family Dhaba",
      outletAddress: "Haryana, India",
      customerName: "Asha",
      customerPhone: "9999999999",
      eventType: "Wedding",
      hallName: "Hall",
      startsAt: "2027-02-10 10:00",
      guestCount: 100,
      packagePerPlatePaise: 80000,
      advancePaise: 100000,
      balancePaise: 7900000,
      payments: [{ method: "upi", amountPaise: 100000, paidAt: "2026-12-24 10:00" }],
    });
    expect(receipt).toContain("BOOKING RECEIPT");
    expect(receipt).toContain("Advance");
  });

  it("uses a default template snapshot", () => {
    const snapshot = defaultTemplateSnapshot({
      businessName: "Top Family Dhaba",
      address: "Haryana, India",
    });
    expect(snapshot.title).toBe("Tax Invoice");
    expect(snapshot.zoneOverrides.outdoor_stall?.toggles?.table).toBe(false);
  });
});
