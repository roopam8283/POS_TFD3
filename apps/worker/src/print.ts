export { renderKot } from "./render/kot.js";
export { renderBill, renderBillSlip } from "./render/bill.js";
export type {
  BillRenderInput,
  BillRenderItem,
  RenderedBill,
} from "./render/bill.js";
export {
  defaultTemplateSnapshot,
  parseTemplateSnapshot,
  resolveTemplate,
} from "./render/bill-layout.js";
export type { BillTemplateSnapshot } from "./render/bill-layout.js";
export { sampleBillInput, mixedTaxRoomSample } from "./render/samples.js";
export { renderToken } from "./render/token.js";
export { renderEventSheet } from "./render/event-sheet.js";
export { renderBookingReceipt } from "./render/booking-receipt.js";
export { encodeEscPos, encodeDocument } from "./escpos.js";
export type { RenderDocument } from "./escpos.js";
export { sendToPrinter } from "./send.js";
