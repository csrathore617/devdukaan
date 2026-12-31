import { registerPlugin } from '@capacitor/core';

// Native Android printing (see BillPrinterPlugin.java). Browsers use their own print dialog.
const BillPrinter = registerPlugin('BillPrinter');

export const isNativeApp = () => Boolean(window.Capacitor?.isNativePlatform?.());

const SAVED = 'billbites.printer';

export function savedPrinter() {
  try {
    return JSON.parse(window.localStorage.getItem(SAVED)) || { address: '', width: 58 };
  } catch {
    return { address: '', width: 58 };
  }
}

export function savePrinter(printer) {
  try {
    window.localStorage.setItem(SAVED, JSON.stringify(printer));
  } catch {
    // Printing still works; the choice is just not remembered.
  }
}

export const listPrinters = async () => (await BillPrinter.listPrinters()).printers;

// Android opens its print screen; a browser prints from a hidden frame.
export async function printPage(html, name = 'BillBites') {
  if (isNativeApp()) return BillPrinter.printHtml({ html, name });
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  frame.onload = () => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
  return undefined;
}

// Thermal printers only print plain English characters, so ₹ is written as Rs.
const plain = value => String(value ?? '').replace(/₹/g, 'Rs ').replace(/[·—–]/g, '-').replace(/×/g, 'x').replace(/[^\x20-\x7e]/g, '?');
const amount = value => (Number(value) || 0).toFixed(2);

export function receiptText(order, settings, width = 58) {
  const columns = width === 80 ? 48 : 32;
  const rule = '-'.repeat(columns);
  const centre = value => plain(value).match(new RegExp(`.{1,${columns}}`, 'g'))?.map(part => ' '.repeat(Math.floor((columns - part.length) / 2)) + part) || [];
  const row = (label, value) => {
    const right = plain(value);
    const left = plain(label);
    const room = columns - right.length - 1;
    if (left.length <= room) return [left + ' '.repeat(columns - left.length - right.length) + right];
    return [...(left.match(new RegExp(`.{1,${columns}}`, 'g')) || []), right.padStart(columns)];
  };
  return [
    ...centre(settings.name),
    ...(settings.address ? centre(settings.address) : []),
    ...(settings.phone ? centre(`Phone: ${settings.phone}`) : []),
    ...(settings.gstin ? centre(`GSTIN: ${settings.gstin}`) : []),
    rule,
    plain(`Bill: ${order.number}`),
    plain(new Date(order.createdAt).toLocaleString('en-IN')),
    plain(`${order.orderType}${order.table ? ` - Table ${order.table}` : ''}`),
    rule,
    ...order.items.flatMap(item => row(`${item.name} x${item.quantity}`, amount(item.price * item.quantity))),
    rule,
    ...row('Subtotal', amount(order.subtotal)),
    ...(order.discountAmount > 0 ? row('Discount', `-${amount(order.discountAmount)}`) : []),
    ...row('CGST', amount(order.tax / 2)),
    ...row('SGST', amount(order.tax / 2)),
    ...row('TOTAL Rs', amount(order.total)),
    ...row('Payment', order.paymentMethod),
    rule,
    ...centre('Thank you. Visit again!'),
  ].join('\n');
}

// ESC/POS: reset, the text, then feed a few lines so the bill can be torn off.
export function printBill(address, order, settings, width) {
  const bytes = `\x1b@${receiptText(order, settings, width)}\n\n\n\n\x1dVB\x00`;
  return BillPrinter.printBluetooth({ address, data: window.btoa(bytes) });
}
