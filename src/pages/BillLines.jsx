import styles from './RestaurantApp.module.css';

// Items and prices of a bill, as shown on screen.
export default function BillLines({ bill, money }) {
  return (
    <div className={styles.billLines}>
      {bill.items.map(item => (
        <div key={`${item.productId || item.name}-${item.price}`}>
          <span>{item.name}<small>{item.quantity} × {money(item.price)}</small></span>
          <b>{money(item.price * item.quantity)}</b>
        </div>
      ))}
      {bill.discountAmount > 0 && <div><span>Discount</span><b>−{money(bill.discountAmount)}</b></div>}
      <div><span>Tax</span><b>{money(bill.tax)}</b></div>
      <div className={styles.billTotal}><span>Total</span><b>{money(bill.total)}</b></div>
    </div>
  );
}
