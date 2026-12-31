import { useEffect, useState } from 'react';
import { listPrinters, printBill, printPage, receiptText, savePrinter, savedPrinter } from '../services/printer';
import styles from './RestaurantApp.module.css';

// Choose a paired Bluetooth printer (remembered) or Android's own print screen.
export default function PrinterDialog({ order, settings, onDone }) {
  const [printers, setPrinters] = useState(null);
  const [choice, setChoice] = useState(savedPrinter);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    listPrinters()
      .then(list => { if (active) setPrinters(list); })
      .catch(error => { if (active) { setPrinters([]); setMessage(error.message); } });
    return () => { active = false; };
  }, []);

  async function run(action) {
    setBusy(true);
    setMessage('');
    try {
      await action();
      onDone();
    } catch (error) {
      setMessage(error.message);
      setBusy(false);
    }
  }

  const printThermal = address => run(async () => {
    savePrinter({ ...choice, address });
    await printBill(address, order, settings, choice.width);
  });
  const printOther = () => run(() => printPage(
    `<pre style="font-size:12px">${receiptText(order, settings, choice.width).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`,
    order.number,
  ));

  return (
    <div className={styles.printerList}>
      <label>Paper width
        <select value={choice.width} onChange={event => setChoice({ ...choice, width: Number(event.target.value) })}>
          <option value={58}>58 mm</option>
          <option value={80}>80 mm</option>
        </select>
      </label>
      {!printers && <p>Printer dhoondh rahe hain…</p>}
      {printers?.length === 0 && <p>Koi Bluetooth printer nahi mila. Phone ki Bluetooth settings me printer ko pair karein, phir dobara kholein.</p>}
      {printers?.map(printer => (
        <button key={printer.address} type="button" className={printer.address === choice.address ? styles.primaryButton : styles.secondaryButton} disabled={busy} onClick={() => printThermal(printer.address)}>
          {printer.name}
        </button>
      ))}
      <button type="button" className={styles.secondaryButton} disabled={busy} onClick={printOther}>WiFi printer / PDF</button>
      {message && <p role="alert">{message}</p>}
    </div>
  );
}
