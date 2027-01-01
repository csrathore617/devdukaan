// Unpaid dine-in orders of one table are one bill.
const paise = value => Math.round(value * 100);
const sum = (list, field) => list.reduce((total, item) => total + paise(item[field] || 0), 0) / 100;

export function combineBill(orders) {
  const rounds = [...orders].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const items = new Map();
  rounds.forEach(order => order.items.forEach(item => {
    const key = `${item.productId}-${item.price}`;
    const known = items.get(key);
    items.set(key, known ? { ...known, quantity: known.quantity + item.quantity } : { ...item });
  }));
  return {
    ...rounds[0],
    items: [...items.values()],
    subtotal: sum(rounds, 'subtotal'),
    tax: sum(rounds, 'tax'),
    discountAmount: sum(rounds, 'discountAmount'),
    total: sum(rounds, 'total'),
    rounds: rounds.length,
    guests: [...new Set(rounds.map(order => order.guestName).filter(Boolean))],
  };
}

const live = order => order.status !== 'Cancelled';

export function openBills(orders) {
  const bills = new Map();
  orders.filter(order => live(order) && order.orderType === 'Dine In' && order.paymentMethod === 'Due')
    .forEach(order => bills.set(order.billId, [...(bills.get(order.billId) || []), order]));
  return [...bills.values()].map(combineBill);
}

// 1 for the first order on a bill, 2 for the first add-on, and so on.
export function roundNumber(order, orders) {
  return orders.filter(other => live(other) && other.billId === order.billId
    && new Date(other.createdAt) <= new Date(order.createdAt)).length;
}
