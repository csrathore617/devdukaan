import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Award, BarChart3, Brain, ChefHat, CircleDollarSign, ClipboardList, CreditCard, Grid2X2,
  HeartHandshake, IndianRupee, Layers3, Newspaper, Recycle, ShieldAlert, Store, Menu, Plus, Printer, ReceiptText, Settings2,
  QrCode, ShoppingBag, Soup, Wallet, X, Calculator, Users } from 'lucide-react';
import { createRestaurantId, initialRestaurantState, loadRestaurantState, saveRestaurantState } from '../services/restaurantStore';
import { restaurantApiRequest } from '../services/restaurantApi';
import RestaurantBranches from './RestaurantBranches';
import RestaurantCosting from './RestaurantCosting';
import BrainControlCenter from './brain/BrainControlCenter';
import BrainProfitAndSimulator from './brain/BrainProfitAndSimulator';
import BrainFoodRescue from './brain/BrainFoodRescue';
import BrainTasteAndPromise from './brain/BrainTasteAndPromise';
import BrainCustomersAndRecovery from './brain/BrainCustomersAndRecovery';
import BrainBriefingAndAutomation from './brain/BrainBriefingAndAutomation';
import { useBranchData } from './useBranchData';
import { useMobileTables } from './useAppShell';
import RestaurantTeam from './RestaurantTeam';
import BillLines from './BillLines';
import { combineBill, openBills, roundNumber } from './tableBills';
import RestaurantQr from './RestaurantQr';
import PrinterDialog from './PrinterDialog';
import { isNativeApp } from '../services/printer';
import styles from './RestaurantApp.module.css';
import brainStyles from './brain/Brain.module.css';

const navigation = [
  { id: 'overview', label: 'Overview', icon: Grid2X2 },
  { id: 'pos', label: 'POS Billing', icon: IndianRupee },
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'kitchen', label: 'Kitchen', icon: ChefHat },
  { id: 'menu', label: 'Menu & Stock', icon: Soup },
  { id: 'qr', label: 'QR Menu', icon: QrCode },
  { id: 'costing', label: 'Costing', icon: Calculator },
  { id: 'expenses', label: 'Expenses', icon: Wallet },
  { id: 'branches', label: 'Branches', icon: Store },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];

const brainNavigation = [
  { id: 'brain', label: 'Control Center', icon: Brain },
  { id: 'profit', label: 'Profit & Simulator', icon: ShieldAlert },
  { id: 'rescue', label: 'Food Rescue', icon: Recycle },
  { id: 'taste', label: 'Taste & ETA', icon: Award },
  { id: 'customers', label: 'DNA & Recovery', icon: HeartHandshake },
  { id: 'automation', label: 'Briefing & Flows', icon: Newspaper },
];

const allNav = [...navigation, ...brainNavigation, { id: 'team', label: 'Team logins', icon: Users }];

// The server enforces these too; here they only hide screens a login cannot use.
const ROLE_PAGES = {
  Franchisee: ['overview', 'pos', 'orders', 'kitchen', 'menu', 'qr'],
  Cashier: ['pos', 'orders', 'kitchen'],
};
const canOpen = (role, page) => (ROLE_PAGES[role] ? ROLE_PAGES[role].includes(page) : !(role && page === 'team'));

const tabs = [
  { id: 'overview', label: 'Home', icon: Grid2X2 },
  { id: 'pos', label: 'Billing', icon: IndianRupee },
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'kitchen', label: 'Kitchen', icon: ChefHat },
];

const money = amount => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
}).format(Number(amount) || 0);

const allowedNext = { Pending: ['Preparing', 'Cancelled'], Preparing: ['Ready', 'Cancelled'], Ready: ['Served', 'Cancelled'] };

const todayKey = () => new Date().toLocaleDateString('en-CA');

function getInitialData(userId) {
  try {
    return loadRestaurantState(userId);
  } catch {
    return {
      state: initialRestaurantState,
      warning: 'Local storage is unavailable. Changes may not be saved on this device.',
      canPersist: false,
    };
  }
}

export function RestaurantWorkspace({ user, token, onLogout }) {
  const [loaded] = useState(() => getInitialData(user.id));
  const canPersist = loaded.canPersist;
  const [localData, setData] = useState(loaded.state);
  const dataRef = useRef(loaded.state);
  const [notice, setNotice] = useState(loaded.warning);
  const role = user.staffRole || '';
  const [activePage, setActivePage] = useState(role === 'Cashier' ? 'pos' : 'overview');
  const [cart, setCart] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [orderType, setOrderType] = useState('Dine In');
  const [tableNumber, setTableNumber] = useState('1');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All items');
  const [newProductOpen, setNewProductOpen] = useState(false);
  const [newExpenseOpen, setNewExpenseOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lastOrder, setLastOrder] = useState(null);
  const [placedBill, setPlacedBill] = useState(null);
  const [printOrder, setPrintOrder] = useState(null);
  const [editProduct, setEditProduct] = useState(null);
  const [busy, setBusy] = useState(false);
  const [discountInput, setDiscountInput] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customers, setCustomers] = useState([]);
  const [liveCheck, setLiveCheck] = useState(null);
  const [liveEta, setLiveEta] = useState(null);
  const [serverExpenses, setServerExpenses] = useState([]);
  const shellRef = useRef(null);
  useMobileTables(shellRef);
  const server = useBranchData(token, user.id, activePage, setNotice);
  // Menu, orders and tax come from the server; expenses sync to server when available.
  const data = {
    ...localData,
    products: server.products,
    orders: server.orders,
    expenses: serverExpenses.length ? serverExpenses : localData.expenses,
    settings: { ...localData.settings, taxRate: server.taxRate },
  };

  useEffect(() => {
    let active = true;
    restaurantApiRequest('/api/restaurant/brain/customers', { token })
      .then(list => { if (active) setCustomers(Array.isArray(list) ? list : []); })
      .catch(() => {});
    restaurantApiRequest('/api/restaurant/brain/expenses', { token })
      .then(list => { if (active && Array.isArray(list)) setServerExpenses(list); })
      .catch(() => {});
    return () => { active = false; };
  }, [token, activePage]);

  useEffect(() => {
    if (activePage !== 'pos' || !cart.length) return undefined;
    let active = true;
    const payload = {
      items: cart.map(item => ({ productId: item.productId, quantity: item.quantity })),
      discountAmount: Math.max(0, Number(discountInput) || 0),
    };
    const timer = window.setTimeout(() => {
      restaurantApiRequest('/api/restaurant/brain/profit/check-order', {
        method: 'POST', token, body: JSON.stringify(payload),
      }).then(res => { if (active) setLiveCheck(res); }).catch(() => {});
      if (server.branchId) {
        restaurantApiRequest('/api/restaurant/brain/promise/estimate', {
          method: 'POST', token, body: JSON.stringify({ branchId: server.branchId, items: payload.items }),
        }).then(res => { if (active) setLiveEta(res); }).catch(() => {});
      }
    }, 220);
    return () => { active = false; window.clearTimeout(timer); };
  }, [activePage, cart, discountInput, server.branchId, token]);

  function commitData(update) {
    const next = typeof update === 'function' ? update(dataRef.current) : update;
    dataRef.current = next;
    setData(next);
    if (!canPersist) return;
    try {
      saveRestaurantState(user.id, next);
    } catch {
      setNotice('Could not save changes to this device. Check browser storage availability.');
    }
  }

  const categories = useMemo(() => ['All items', ...new Set(data.products.map(product => product.category))], [data.products]);
  const visibleProducts = data.products.filter(product => (
    product.available
    && (category === 'All items' || product.category === category)
    && product.name.toLowerCase().includes(search.toLowerCase())
  ));
  const todayOrders = data.orders.filter(order => order.date === todayKey());
  const todaySales = todayOrders.filter(order => order.status !== 'Cancelled').reduce((total, order) => total + order.total, 0);
  const todayExpenses = data.expenses.filter(expense => expense.date === todayKey()).reduce((total, expense) => total + expense.amount, 0);
  const lowStock = data.products.filter(product => product.stock <= 5 && product.available).length;
  const cartSubtotal = cart.reduce((total, item) => total + item.price * item.quantity, 0);
  const cartDiscount = Math.min(cartSubtotal, Math.max(0, Number(discountInput) || 0));
  const taxRate = Math.max(0, Number(data.settings.taxRate) || 0);
  const taxAmount = (cartSubtotal - cartDiscount) * taxRate / 100;
  const cartTotal = Math.max(0, cartSubtotal - cartDiscount) + taxAmount;
  const tableBill = orderType === 'Dine In'
    ? openBills(data.orders).find(bill => bill.table?.toLowerCase() === tableNumber.trim().toLowerCase())
    : undefined;
  const pendingOrders = data.orders.filter(order => ['Pending', 'Preparing'].includes(order.status));

  function addToCart(product) {
    setCart(current => {
      const existing = current.find(item => item.productId === product.id);
      if (existing) {
        return current.map(item => item.productId === product.id
          ? { ...item, quantity: Math.min(item.quantity + 1, product.stock) }
          : item);
      }
      return [...current, { productId: product.id, name: product.name, price: product.price, quantity: 1 }];
    });
  }

  function adjustCart(productId, delta) {
    setCart(current => current
      .map(item => item.productId === productId ? { ...item, quantity: item.quantity + delta } : item)
      .filter(item => item.quantity > 0));
  }

  async function save(action) {
    if (!server.ready) {
      setNotice('Add or select an active branch first.');
      return false;
    }
    setBusy(true);
    try {
      await action(`branches/${server.branchId}`);
      await server.reload();
      return true;
    } catch (error) {
      setNotice(error.message);
      server.reload().catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function placeOrder() {
    if (!cart.length) {
      setNotice('Add at least one menu item before placing an order.');
      return;
    }
    let order;
    const saved = await save(async base => {
      order = await server.request(`${base}/orders`, 'POST', {
        orderType,
        tableNumber: orderType === 'Dine In' ? tableNumber : '',
        paymentMethod,
        discountAmount: cartDiscount,
        discountReason: discountReason.trim() || undefined,
        customerId: selectedCustomerId || undefined,
        items: cart.map(item => ({ productId: item.productId, quantity: item.quantity })),
      });
    });
    if (!order) return;
    setLastOrder(order);
    setCart([]);
    setDiscountInput('0');
    setDiscountReason('');
    setSelectedCustomerId('');
    setActivePage('orders');
    setPlacedBill(order);
    if (saved) setNotice(`Order ${order.number} created · ${money(order.total)}${order.promisedPrepMinutes ? ` · ETA ${order.promisedPrepMinutes}m` : ''}.`);
  }

  async function payBill(bill, method) {
    if (!window.confirm(`Table ${bill.table}: received ${money(bill.total)} by ${method}?`)) return;
    const saved = await save(base => server.request(`${base}/bills/${bill.billId}/pay`, 'PATCH', { paymentMethod: method }));
    if (!saved) return;
    setLastOrder({ ...bill, paymentMethod: method });
    setNotice(`Table ${bill.table} bill paid: ${money(bill.total)} (${method}).`);
  }

  function changeOrderStatus(orderId, status) {
    save(base => server.request(`${base}/orders/${orderId}/status`, 'PATCH', { status }));
  }

  async function addProduct(event) {
    event.preventDefault();
    const formNode = event.currentTarget;
    const form = new FormData(formNode);
    const name = String(form.get('name') || '').trim();
    const price = Number(form.get('price'));
    const stock = Number(form.get('stock'));
    if (!name || !Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0) {
      setNotice('Enter a product name, a price above zero and a whole-number stock quantity.');
      return;
    }
    const saved = await save(base => server.request(`${base}/products`, 'POST', {
      name,
      category: String(form.get('category') || 'Other').trim() || 'Other',
      price,
      stock,
      vegetarian: form.get('veg') === 'on',
    }));
    if (!saved) return;
    formNode.reset();
    setNewProductOpen(false);
    setNotice(`${name} added to the menu.`);
  }

  async function copyDeviceMenu() {
    const saved = await save(async base => {
      for (const product of localData.products) {
        await server.request(`${base}/products`, 'POST', {
          name: product.name,
          category: product.category,
          price: product.price,
          stock: product.stock,
          vegetarian: product.veg,
        });
      }
    });
    if (saved) setNotice('Menu copied to the server.');
  }

  async function addExpense(event) {
    event.preventDefault();
    const formNode = event.currentTarget;
    const form = new FormData(formNode);
    const title = String(form.get('title') || '').trim();
    const category = String(form.get('category') || 'Other');
    const amount = Number(form.get('amount'));
    if (!title || !Number.isFinite(amount) || amount <= 0) {
      setNotice('Enter an expense description and an amount above zero.');
      return;
    }
    const localExpense = { id: createRestaurantId(), title, category, amount, date: todayKey() };
    commitData(current => ({ ...current, expenses: [localExpense, ...current.expenses] }));
    try {
      const saved = await restaurantApiRequest('/api/restaurant/brain/expenses', {
        method: 'POST', token,
        body: JSON.stringify({ branchId: server.branchId || null, title, category, amount, date: todayKey() }),
      });
      setServerExpenses(cur => [saved, ...cur]);
      setNotice('Expense saved and synced online.');
    } catch {
      setNotice('Expense saved on this device.');
    }
    formNode.reset();
    setNewExpenseOpen(false);
  }

  function updateStock(productId, value) {
    const quantity = Number(value);
    if (!Number.isInteger(quantity) || quantity < 0) {
      setNotice('Stock must be a whole number greater than or equal to zero.');
      return;
    }
    if (data.products.find(product => product.id === productId)?.stock === quantity) return;
    save(base => server.request(`${base}/products/${productId}/inventory`, 'PUT', { quantity }));
  }

  async function updateSettings(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const tax = Number(form.get('taxRate'));
    if (!Number.isFinite(tax) || tax < 0 || tax > 100) {
      setNotice('Tax rate must be between 0 and 100 percent.');
      return;
    }
    commitData(current => ({
      ...current,
      settings: {
        ...current.settings,
        name: String(form.get('name') || '').trim() || 'BillBites',
        address: String(form.get('address') || '').trim(),
        phone: String(form.get('phone') || '').trim(),
        gstin: String(form.get('gstin') || '').trim(),
      },
    }));
    try {
      const current = await server.request('settings');
      const saved = await server.request('settings', 'PUT', { aiEnabled: current.aiEnabled, taxRate: tax });
      server.setTaxRate(saved.taxRate);
      setNotice('Restaurant settings saved.');
    } catch (error) {
      setNotice(error.message);
    }
  }

  const { reload } = server;
  useEffect(() => {
    if (!['overview', 'orders', 'kitchen'].includes(activePage)) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload().catch(() => {});
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [activePage, reload]);

  function printBillFor(order) {
    if (isNativeApp()) {
      setPrintOrder(order);
      return;
    }
    flushSync(() => setPrintOrder(order));
    window.print();
  }

  async function saveProduct(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await save(base => server.request(`${base}/products/${editProduct.id}`, 'PUT', {
      name: String(form.get('name')).trim(),
      category: String(form.get('category')).trim(),
      price: Number(form.get('price')),
      vegetarian: form.get('veg') === 'on',
    }));
    setEditProduct(null);
  }

  // The Android back button goes to the previous screen instead of closing the app.
  useEffect(() => {
    const showPreviousPage = event => {
      setActivePage(event.state?.page || 'overview');
      setMobileMenuOpen(false);
      setNotice('');
    };
    window.addEventListener('popstate', showPreviousPage);
    return () => window.removeEventListener('popstate', showPreviousPage);
  }, []);

  function openPage(page) {
    if (page !== activePage) window.history.pushState({ page }, '');
    setActivePage(page);
    setLastOrder(null);
    setMobileMenuOpen(false);
    setNotice('');
  }

  return (
    <div ref={shellRef} data-app-shell className={`${styles.app} ${data.settings.darkMode ? styles.dark : ''}`}>
      <aside className={`${styles.sidebar} ${mobileMenuOpen ? styles.sidebarOpen : ''}`}>
        <div className={styles.brand}>
          <img src="/billbites-logo.svg" alt="" width="38" height="38" />
          <span>{data.settings.name}<small>RESTAURANT POS</small></span>
        </div>
        <div className={styles.navCaption}>WORKSPACE</div>
        <nav className={styles.nav}>
          {navigation.filter(item => canOpen(role, item.id)).map(({ id, label, icon: Icon }) => (
            <button key={id} className={`${styles.navButton} ${activePage === id ? styles.navActive : ''}`} onClick={() => openPage(id)}>
              <Icon size={18} strokeWidth={1.8} /> <span>{label}</span>
              {id === 'kitchen' && pendingOrders.length > 0 && <b>{pendingOrders.length}</b>}
            </button>
          ))}
        </nav>
        {!role && <nav className={styles.nav}>
          <button className={`${styles.navButton} ${activePage === 'team' ? styles.navActive : ''}`} onClick={() => openPage('team')}>
            <Users size={18} strokeWidth={1.8} /> <span>Team logins</span>
          </button>
        </nav>}
        {brainNavigation.some(item => canOpen(role, item.id)) && <>
          <div className={styles.navCaption} style={{ marginTop: 18 }}>RESTAURANT BRAIN AI</div>
          <nav className={styles.nav}>
            {brainNavigation.map(({ id, label, icon: Icon }) => (
              <button key={id} className={`${styles.navButton} ${activePage === id ? styles.navActive : ''}`} onClick={() => openPage(id)}>
                <Icon size={18} strokeWidth={1.8} /> <span>{label}</span>
              </button>
            ))}
          </nav>
        </>}
        <div className={styles.sidebarFoot}>
          <span className={styles.deviceStatus}><i /> Menu and orders saved online</span>
          <span className={styles.expiryText}>Access until {new Date(user.expiresAtUtc).toLocaleDateString('en-IN')}</span>
          <button className={styles.logoutButton} onClick={onLogout}>Sign out</button>
        </div>
      </aside>

      {mobileMenuOpen && <button className={styles.backdrop} onClick={() => setMobileMenuOpen(false)} aria-label="Close menu" />}

      <main className={styles.main}>
        <header className={styles.topbar}>
          <button className={styles.mobileMenu} onClick={() => setMobileMenuOpen(value => !value)} aria-label="Toggle navigation">
            {mobileMenuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
          <div className={styles.breadcrumb}><span>Workspace</span><b>/</b>{allNav.find(item => item.id === activePage)?.label}</div>
          <div className={styles.topActions}>
            {server.branches.length > 0 && <select className={styles.statusSelect} value={server.branchId} disabled={busy} aria-label="Branch" onChange={event => { server.selectBranch(event.target.value); setCart([]); setLastOrder(null); }}>
              {server.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>}
            <span className={styles.todayLabel}>{new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
            <button className={styles.profileButton} onClick={() => { if (canOpen(role, 'settings')) openPage('settings'); }} aria-label="Restaurant settings">{(user.fullName || 'BB').trim().slice(0, 2).toUpperCase()}</button>
          </div>
        </header>

        <div className={styles.content}>
          {notice && <div className={styles.notice} role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss message"><X size={16} /></button></div>}
          {!role && !server.branchId && !['branches', 'costing', 'brain', 'profit', 'rescue', 'taste', 'customers', 'automation'].includes(activePage) && <div className={styles.notice}>Add a branch to start billing.<button onClick={() => openPage('branches')}>Add branch</button></div>}
          {!role && activePage === 'menu' && server.ready && !data.products.length && localData.products.length > 0 && <div className={styles.notice}>The server menu is empty.<button className={styles.secondaryButton} onClick={copyDeviceMenu} disabled={busy}>Copy the {localData.products.length} items on this device</button></div>}
          {activePage === 'overview' && (
            <Overview
              data={data}
              todaySales={todaySales}
              todayExpenses={todayExpenses}
              lowStock={lowStock}
              pendingOrders={pendingOrders}
              onNavigate={openPage}
              role={role}
            />
          )}
          {activePage === 'qr' && <RestaurantQr server={server} restaurantName={data.settings.name} onError={setNotice} readOnly={role === 'Franchisee' || role === 'Cashier'} />}
          {activePage === 'team' && !role && <RestaurantTeam server={server} onMessage={setNotice} />}
          {activePage === 'pos' && (
            <section>
                  <PageHeading eyebrow="POINT OF SALE" title="Create an order" description="Tap a menu item to add it to the bill." />
              <div className={styles.posLayout}>
                <div className={styles.menuPanel}>
                  <div className={styles.filters}>
                    <input className={styles.search} value={search} onChange={event => setSearch(event.target.value)} placeholder="Search menu..." aria-label="Search menu" />
                    <div className={styles.categoryList}>
                      {categories.map(item => <button key={item} className={category === item ? styles.categoryActive : ''} onClick={() => setCategory(item)}>{item}</button>)}
                    </div>
                  </div>
                  <div className={styles.productGrid}>
                    {visibleProducts.map(product => (
                      <button key={product.id} className={styles.productCard} disabled={product.stock === 0} onClick={() => addToCart(product)}>
                        <span className={`${styles.foodMark} ${product.veg ? styles.vegMark : styles.nonVegMark}`}><i /></span>
                        <strong>{product.name}</strong><small>{product.category} · {product.stock} left</small>
                        <b>{money(product.price)}</b>
                      </button>
                    ))}
                    {visibleProducts.length === 0 && <p className={styles.emptyState}>No available items match your search.</p>}
                  </div>
                </div>

                <div className={styles.billPanel}>
                  <div className={styles.billHeading}><div><span className={styles.eyebrow}>NEW BILL</span><h2>Current order</h2></div><ShoppingBag size={21} /></div>
                  <div className={styles.orderFields}>
                    <label>Order type
                      <select value={orderType} onChange={event => setOrderType(event.target.value)}>
                        {['Dine In', 'Takeaway', 'Home Delivery', 'Online Order'].map(type => <option key={type}>{type}</option>)}
                      </select>
                    </label>
                    {orderType === 'Dine In' && <label>Table
                      <select value={tableNumber} onChange={event => setTableNumber(event.target.value)}>
                        {Array.from({ length: 12 }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
                      </select>
                    </label>}
                  </div>
                  <div className={styles.cartItems}>
                    {cart.length === 0 ? <div className={styles.cartEmpty}><ReceiptText size={28} /><p>Your bill is empty</p><small>Select an item from the menu</small></div> : cart.map(item => (
                      <div className={styles.cartRow} key={item.productId}>
                        <div><strong>{item.name}</strong><small>{money(item.price)} each</small></div>
                        <div className={styles.quantity}>
                          <button onClick={() => adjustCart(item.productId, -1)} aria-label={`Decrease ${item.name} quantity`}>−</button>
                          <span>{item.quantity}</span>
                          <button onClick={() => adjustCart(item.productId, 1)} aria-label={`Increase ${item.name} quantity`}>+</button>
                        </div>
                        <b>{money(item.price * item.quantity)}</b>
                      </div>
                    ))}
                  </div>
                  <div className={styles.orderFields}>
                    {role !== 'Cashier' && role !== 'Franchisee' && <label>Discount (₹)
                      <input type="number" min="0" step="1" value={discountInput} onChange={e => setDiscountInput(e.target.value)} />
                    </label>}
                    <label>Customer (opt)
                      <select value={selectedCustomerId} onChange={e => setSelectedCustomerId(e.target.value)}>
                        <option value="">Walk-in guest</option>
                        {customers.map(c => <option key={c.id} value={c.id}>{c.displayName}</option>)}
                      </select>
                    </label>
                  </div>
                  {cartDiscount > 0 && (
                    <label className={styles.paymentLabel}>Discount reason (optional)
                      <input value={discountReason} maxLength="120" onChange={e => setDiscountReason(e.target.value)} placeholder="e.g. Loyalty / Combo" />
                    </label>
                  )}
                  <div className={styles.billSummary}>
                    <div><span>Subtotal</span><b>{money(cartSubtotal)}</b></div>
                    {cartDiscount > 0 && <div><span>Discount</span><b>−{money(cartDiscount)}</b></div>}
                    <div><span>CGST ({taxRate / 2}%)</span><b>{money(taxAmount / 2)}</b></div>
                    <div><span>SGST ({taxRate / 2}%)</span><b>{money(taxAmount / 2)}</b></div>
                    <div className={styles.billTotal}><span>Total payable</span><strong>{money(cartTotal)}</strong></div>
                  </div>
                  {cart.length > 0 && liveEta && (
                    <div className={brainStyles.posBanner}>
                      <strong>Promise Engine ETA: ~{liveEta.etaMinutes} min</strong>
                      <span>Queue: {liveEta.activeQueue} active · Prep: {liveEta.basePrepMinutes}m · Staff: {liveEta.staffCount}</span>
                    </div>
                  )}
                  {cart.length > 0 && liveCheck && (
                    <div className={`${brainStyles.posBanner} ${liveCheck.negativeMargin ? brainStyles.posBannerDanger : liveCheck.belowThreshold ? brainStyles.posBannerWarn : ''}`} style={{ marginTop: 8 }}>
                      <strong>Live Profit Guardian</strong>
                      {liveCheck.missingRecipes > 0 ? (
                        <span>Add recipes in Costing for {liveCheck.missingRecipes} item(s) to see real margin.</span>
                      ) : (
                        <>
                          <span>Before discount: {money(liveCheck.marginBeforeDiscount)} · After: <b>{money(liveCheck.marginAfterDiscount)} ({liveCheck.marginPercentAfterDiscount}%)</b></span>
                          {liveCheck.negativeMargin && <span>Warning: Negative-margin order! Review discount.</span>}
                          {!liveCheck.negativeMargin && liveCheck.belowThreshold && <span>Below configured minimum margin threshold.</span>}
                        </>
                      )}
                    </div>
                  )}
                  {tableBill && paymentMethod !== 'Due' && <p className={styles.helperText}>Table {tableBill.table} has an unpaid bill of {money(tableBill.total)}. <button type="button" className={styles.textButton} onClick={() => setPaymentMethod('Due')}>Add this order to it</button></p>}
                  {tableBill && paymentMethod === 'Due' && <p className={styles.helperText}>This order will be added to the unpaid bill of table {tableBill.table} ({money(tableBill.total)}).</p>}
                  <label className={styles.paymentLabel} style={{ marginTop: 8 }}>Payment mode
                    <select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)}>
                      {['Cash', 'UPI', 'Card', 'Bank transfer', 'Due'].map(method => <option key={method}>{method}</option>)}
                    </select>
                  </label>
                  <button className={styles.primaryButton} onClick={placeOrder} disabled={!cart.length || busy}>Place order · {money(cartTotal)}</button>
                  <p className={styles.localNote}>Demo checkout records the selected payment mode; it does not collect or verify payments.</p>
                </div>
              </div>
            </section>
          )}
          {activePage === 'orders' && (
            <OrderList orders={data.orders} onStatus={changeOrderStatus} lastOrder={lastOrder || data.orders[0]} onPrint={printBillFor} onPay={payBill} busy={busy} />
          )}
          {activePage === 'kitchen' && (
            <Kitchen orders={data.orders.filter(order => ['Pending', 'Preparing'].includes(order.status))} allOrders={data.orders} onStatus={changeOrderStatus} />
          )}
          {activePage === 'menu' && (
            <MenuStock products={data.products} onAdd={() => setNewProductOpen(true)} onStock={updateStock} readOnlyMenu={role === 'Franchisee'} onToggle={(id, available) => save(base => server.request(`${base}/products/${id}/availability`, 'PUT', { available }))} onEdit={setEditProduct} />
          )}
          {activePage === 'expenses' && (
            <Expenses expenses={data.expenses} todayExpenses={todayExpenses} onAdd={() => setNewExpenseOpen(true)} />
          )}
          {activePage === 'branches' && <RestaurantBranches token={token} />}
          {activePage === 'costing' && <RestaurantCosting token={token} />}
          {activePage === 'brain' && <BrainControlCenter token={token} onNavigate={openPage} />}
          {activePage === 'profit' && <BrainProfitAndSimulator token={token} />}
          {activePage === 'rescue' && <BrainFoodRescue token={token} />}
          {activePage === 'taste' && <BrainTasteAndPromise token={token} />}
          {activePage === 'customers' && <BrainCustomersAndRecovery token={token} />}
          {activePage === 'automation' && <BrainBriefingAndAutomation token={token} />}
          {activePage === 'settings' && (
            <Settings data={data} onSave={updateSettings} onTheme={() => commitData(current => ({
              ...current,
              settings: { ...current.settings, darkMode: !current.settings.darkMode },
            }))} />
          )}
        </div>
      </main>
      <nav className={styles.tabBar} aria-label="Main screens">
        {tabs.filter(tab => canOpen(role, tab.id)).map(({ id, label, icon: Icon }) => (
          <button key={id} className={activePage === id ? styles.tabActive : ''} onClick={() => openPage(id)}>
            <Icon size={20} strokeWidth={1.8} /><span>{label}</span>
            {id === 'kitchen' && pendingOrders.length > 0 && <b>{pendingOrders.length}</b>}
          </button>
        ))}
        <button className={tabs.some(tab => tab.id === activePage) ? '' : styles.tabActive} onClick={() => setMobileMenuOpen(true)}>
          <Menu size={20} strokeWidth={1.8} /><span>More</span>
        </button>
      </nav>
      {(printOrder || lastOrder || data.orders[0]) && <ReceiptPrint order={printOrder || lastOrder || data.orders[0]} settings={data.settings} />}

      {printOrder && isNativeApp() && <Modal title={`Print ${printOrder.number}`} onClose={() => setPrintOrder(null)}>
        <PrinterDialog order={printOrder} settings={data.settings} onDone={() => { setPrintOrder(null); setNotice('Bill sent to the printer.'); }} />
      </Modal>}

      {placedBill && !printOrder && <Modal title="Order placed" onClose={() => setPlacedBill(null)}>
        {(() => {
          const open = openBills(data.orders).find(bill => bill.billId === placedBill.billId);
          const bill = open || combineBill([placedBill]);
          return <div className={styles.billCard}>
            <p>{placedBill.number}{placedBill.table ? ` · Table ${placedBill.table}` : ''}{bill.rounds > 1 ? ` · added to the table bill (${bill.rounds} orders)` : ''}</p>
            <BillLines bill={bill} money={money} />
            <button className={styles.primaryButton} onClick={() => { setPlacedBill(null); printBillFor(bill); }}><Printer size={16} /> Print bill</button>
          </div>;
        })()}
      </Modal>}

      {editProduct && <Modal title="Edit menu item" onClose={() => setEditProduct(null)}>
        <form className={styles.form} onSubmit={saveProduct}>
          <label>Item name<input name="name" required maxLength="120" defaultValue={editProduct.name} /></label>
          <label>Category<input name="category" required maxLength="60" defaultValue={editProduct.category} /></label>
          <label>Price (₹)<input name="price" type="number" min="0.01" step="0.01" required defaultValue={editProduct.price} /></label>
          <label className={styles.checkLabel}><input name="veg" type="checkbox" defaultChecked={editProduct.veg} /> Vegetarian</label>
          <button className={styles.primaryButton} disabled={busy}>Save changes</button>
        </form>
      </Modal>}

      {newProductOpen && <Modal title="Add menu item" onClose={() => setNewProductOpen(false)}>
        <form className={styles.form} onSubmit={addProduct}>
          <label>Item name<input name="name" required maxLength="80" autoFocus /></label>
          <div className={styles.formRow}>
            <label>Price (₹)<input name="price" type="number" min="0.01" step="0.01" required /></label>
            <label>Opening stock<input name="stock" type="number" min="0" step="1" defaultValue="0" required /></label>
          </div>
          <div className={styles.formRow}>
            <label>Category<input name="category" defaultValue="Main Course" maxLength="40" /></label>
            <label className={styles.checkLabel}><input name="veg" type="checkbox" defaultChecked /> Vegetarian</label>
          </div>
          <button className={styles.primaryButton} type="submit"><Plus size={17} /> Add to menu</button>
        </form>
      </Modal>}
      {newExpenseOpen && <Modal title="Add expense" onClose={() => setNewExpenseOpen(false)}>
        <form className={styles.form} onSubmit={addExpense}>
          <label>Description<input name="title" required maxLength="100" autoFocus placeholder="e.g. Electricity bill" /></label>
          <div className={styles.formRow}>
            <label>Amount (₹)<input name="amount" type="number" min="0.01" step="0.01" required /></label>
            <label>Category<select name="category">{['Rent', 'Electricity', 'Salary', 'Raw materials', 'Maintenance', 'Transport', 'Other'].map(item => <option key={item}>{item}</option>)}</select></label>
          </div>
          <button className={styles.primaryButton} type="submit"><Plus size={17} /> Save expense</button>
        </form>
      </Modal>}
    </div>
  );
}

function PageHeading({ eyebrow, title, description, action }) {
  return (
    <div className={styles.pageHeading}>
      <div><span className={styles.eyebrow}>{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>
      {action}
    </div>
  );
}

function Overview({ data, todaySales, todayExpenses, lowStock, pendingOrders, onNavigate, role }) {
  const recentOrders = data.orders.slice(0, 5);
  return (
    <>
      <PageHeading eyebrow={`${new Date().toLocaleDateString('en-IN', { weekday: 'long' }).toUpperCase()}, RESTAURANT OVERVIEW`} title={`Good day, ${data.settings.name}`} description="Here is the latest activity for this branch." action={<button className={styles.primaryButton} onClick={() => onNavigate('pos')}><Plus size={17} /> New order</button>} />
      <div className={styles.metrics}>
        <Metric icon={CircleDollarSign} label="Today's sales" value={money(todaySales)} tint="orange" />
        <Metric icon={ReceiptText} label="Orders today" value={data.orders.filter(order => order.date === todayKey()).length} tint="blue" />
        {!role && <Metric icon={Wallet} label="Expenses today" value={money(todayExpenses)} tint="purple" />}
        <Metric icon={Soup} label="Low stock items" value={lowStock} tint="green" />
      </div>
      <div className={styles.dashboardGrid}>
        <section className={styles.panel}>
          <div className={styles.panelHeading}><div><h2>Recent orders</h2><p>Latest bills from this branch</p></div><button className={styles.textButton} onClick={() => onNavigate('orders')}>View all →</button></div>
          {recentOrders.length ? <div className={styles.recentList}>
            {recentOrders.map(order => <div className={styles.recentRow} key={order.id}>
              <span className={styles.orderIcon}><ReceiptText size={17} /></span>
              <div className={styles.recentInfo}><strong>{order.number}</strong><small>{order.orderType} · {order.items.length} items</small></div>
              <b>{money(order.total)}</b><StatusBadge status={order.status} />
            </div>)}
          </div> : <EmptyState icon={ClipboardList} title="No orders yet" text="Start with a POS order to see your daily activity here." action={<button className={styles.secondaryButton} onClick={() => onNavigate('pos')}>Open POS</button>} />}
        </section>
        <section className={styles.panel}>
          <div className={styles.panelHeading}><div><h2>Kitchen queue</h2><p>{pendingOrders.length} orders in progress</p></div><ChefHat size={20} /></div>
          {pendingOrders.length ? pendingOrders.slice(0, 4).map(order => (
            <div className={styles.queueRow} key={order.id}><div><strong>{order.number}</strong><small>{order.items.map(item => `${item.quantity} × ${item.name}`).join(', ')}</small></div><StatusBadge status={order.status} /></div>
          )) : <EmptyState icon={ChefHat} title="Kitchen is clear" text="New POS orders will show in the kitchen queue." />}
          <div className={styles.stockAlert}><span className={styles.alertIcon}><Layers3 size={17} /></span><span><b>{lowStock ? `${lowStock} items need restocking` : 'Stock levels look good'}</b><small>Check menu and inventory</small></span><button onClick={() => onNavigate('menu')} aria-label="Open inventory">→</button></div>
        </section>
      </div>
      <div className={styles.demoNotice} hidden={Boolean(role)}><BarChart3 size={17} /><span><b>Restaurant Brain AI ready</b> — Open <button className={styles.textButton} onClick={() => onNavigate('brain')}>Control Center</button> for business assistant, Live Profit Guardian, Food Rescue, Taste Consistency, Customer Taste DNA, ETA Promise Engine &amp; Daily Briefings.</span></div>
    </>
  );
}

function Metric({ icon: Icon, label, value, tint }) {
  return <article className={styles.metricCard}><span className={`${styles.metricIcon} ${styles[tint]}`}><Icon size={20} /></span><span>{label}</span><strong>{value}</strong><small>Today</small></article>;
}

function EmptyState({ icon: Icon, title, text, action }) {
  return <div className={styles.emptyState}><span className={styles.emptyIcon}><Icon size={22} /></span><strong>{title}</strong><p>{text}</p>{action}</div>;
}

function StatusBadge({ status }) {
  const className = status === 'Ready' || status === 'Served' ? styles.statusDone : status === 'Preparing' ? styles.statusPreparing : status === 'Cancelled' ? styles.statusCancelled : styles.statusPending;
  return <span className={`${styles.statusBadge} ${className}`}>{status}</span>;
}

function OrderList({ orders, onStatus, lastOrder, onPrint, onPay, busy }) {
  const bills = openBills(orders);
  return (
    <>
      <PageHeading eyebrow="BILLING HISTORY" title="Orders" description="Review order totals, payment modes and kitchen progress." action={lastOrder && <button className={styles.secondaryButton} onClick={() => onPrint(lastOrder)}><Printer size={16} /> Print last bill</button>} />
      {bills.length > 0 && <div className={styles.billGrid}>
        {bills.map(bill => <article key={bill.billId} className={`${styles.panel} ${styles.billCard}`}>
          <h3>Table {bill.table}</h3>
          <small>Unpaid · {bill.rounds} {bill.rounds > 1 ? 'orders' : 'order'}{bill.guests.length ? ` · ${bill.guests.join(', ')}` : ''}</small>
          <BillLines bill={bill} money={money} />
          <div className={styles.billActions}>
            <button className={styles.secondaryButton} onClick={() => onPrint(bill)}><Printer size={15} /> Print bill</button>
            {['Cash', 'UPI', 'Card'].map(method => <button key={method} className={styles.secondaryButton} disabled={busy} onClick={() => onPay(bill, method)}>Paid · {method}</button>)}
          </div>
        </article>)}
      </div>}
      <section className={styles.panel}>
        {orders.length ? <div className={styles.tableWrap}><table className={styles.dataTable}>
          <thead><tr><th>Order</th><th>Time</th><th>Type / table</th><th>ETA</th><th>Items</th><th>Payment</th><th>Total</th><th>Status</th><th>Update</th><th>Bill</th></tr></thead>
          <tbody>{orders.map(order => <tr key={order.id}>
            <td><strong>{order.number}</strong>{roundNumber(order, orders) > 1 && <span className={styles.qrTag}>Add-on</span>}{order.source === 'QR' && <span className={styles.qrTag}>QR{order.guestName ? ` · ${order.guestName}` : ''}</span>}</td>
            <td>{new Date(order.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</td>
            <td>{order.orderType}{order.table ? ` · Table ${order.table}` : ''}</td>
            <td>{order.promisedPrepMinutes ? `${order.promisedPrepMinutes}m${order.actualPrepMinutes !== null && order.actualPrepMinutes !== undefined ? ` / ${order.actualPrepMinutes}m` : ''}` : '—'}</td>
            <td>{order.items.reduce((sum, item) => sum + item.quantity, 0)}</td>
            <td>{order.paymentMethod}</td>
            <td><strong>{money(order.total)}</strong>{order.discountAmount > 0 ? <small style={{ display: 'block', color: 'var(--muted)' }}>−{money(order.discountAmount)}</small> : null}</td>
            <td><StatusBadge status={order.status} /></td>
            <td><select className={styles.statusSelect} value={order.status} disabled={order.status === 'Cancelled'} onChange={event => onStatus(order.id, event.target.value)} aria-label={`Update ${order.number} status`}>{['Pending', 'Preparing', 'Ready', 'Served', 'Cancelled'].map(status => <option key={status} disabled={status !== order.status && !allowedNext[order.status]?.includes(status)}>{status}</option>)}</select></td>
            <td><button className={styles.secondaryButton} onClick={() => onPrint(order)} aria-label={`Print ${order.number}`}><Printer size={15} /> Print</button></td>
          </tr>)}</tbody>
        </table></div> : <EmptyState icon={ReceiptText} title="No bills have been created" text="Orders you place from POS will appear here." />}
      </section>
    </>
  );
}

function Kitchen({ orders, allOrders, onStatus }) {
  return (
    <>
      <PageHeading eyebrow="KITCHEN DISPLAY" title="Kitchen queue" description="Move active tickets through preparation and service." />
      {orders.length ? <div className={styles.kitchenGrid}>{orders.map(order => (
        <article className={styles.kitchenCard} key={order.id}>
          <header><span><ChefHat size={17} /> {order.number}{roundNumber(order, allOrders) > 1 && <span className={styles.qrTag}>Add-on</span>}{order.source === 'QR' && <span className={styles.qrTag}>QR{order.guestName ? ` · ${order.guestName}` : ''}</span>}</span><StatusBadge status={order.status} /></header>
          <div className={styles.kitchenMeta}>{order.orderType}{order.table ? ` · Table ${order.table}` : ''} <span>{new Date(order.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span></div>
          <ul>{order.items.map(item => <li key={item.productId}><b>{item.quantity}×</b><span>{item.name}</span></li>)}</ul>
          <div className={styles.kitchenTotal}>Total <b>{money(order.total)}</b></div>
          <button className={styles.primaryButton} onClick={() => onStatus(order.id, order.status === 'Pending' ? 'Preparing' : 'Ready')}>
            {order.status === 'Pending' ? 'Start preparing' : 'Mark ready'}
          </button>
        </article>
      ))}</div> : <section className={styles.panel}><EmptyState icon={ChefHat} title="No active kitchen tickets" text="Orders from POS will appear here as soon as they are placed." /></section>}
    </>
  );
}

function MenuStock({ products, onAdd, onStock, onToggle, onEdit, readOnlyMenu }) {
  return (
    <>
      <PageHeading eyebrow="CATALOG & INVENTORY" title="Menu and stock" description="Manage menu availability and track on-hand quantities." action={!readOnlyMenu && <button className={styles.primaryButton} onClick={onAdd}><Plus size={17} /> Add menu item</button>} />
      <section className={styles.panel}>
        <div className={styles.tableWrap}><table className={styles.dataTable}>
          <thead><tr><th>Menu item</th><th>Category</th><th>Type</th><th>Price</th><th>Stock on hand</th><th>Availability</th>{!readOnlyMenu && <th>Edit</th>}</tr></thead>
          <tbody>{products.map(product => <tr key={product.id}>
            <td><span className={`${styles.foodMark} ${product.veg ? styles.vegMark : styles.nonVegMark}`}><i /></span><strong className={styles.productName}>{product.name}</strong></td>
            <td>{product.category}</td><td>{product.veg ? 'Veg' : 'Non-veg'}</td>
            <td>{money(product.price)}</td><td><StockInput key={`${product.id}-${product.stock}`} product={product} onSave={value => onStock(product.id, value)} /></td>
            <td><button className={`${styles.availability} ${product.available ? styles.available : styles.unavailable}`} onClick={() => onToggle(product.id, !product.available)}>{product.available ? 'Available' : 'Hidden'}</button></td>
            {!readOnlyMenu && <td><button className={styles.secondaryButton} onClick={() => onEdit(product)} aria-label={`Edit ${product.name}`}>Edit</button></td>}
          </tr>)}</tbody>
        </table></div>
      </section>
      <p className={styles.helperText}>Stock is reduced automatically when an order is placed. Ingredient stock is managed on the Food Rescue screen.</p>
    </>
  );
}

function StockInput({ product, onSave }) {
  const [value, setValue] = useState(String(product.stock));

  return (
    <input
      className={styles.stockInput}
      type="number"
      min="0"
      step="1"
      value={value}
      onChange={event => setValue(event.target.value)}
      onBlur={() => {
        const stock = Number(value);
        if (Number.isInteger(stock) && stock >= 0) onSave(stock);
        else setValue(String(product.stock));
      }}
      aria-label={`${product.name} stock`}
    />
  );
}

function Expenses({ expenses, todayExpenses, onAdd }) {
  return (
    <>
      <PageHeading eyebrow="CASH FLOW" title="Expenses" description="Record and review daily operating expenses." action={<button className={styles.primaryButton} onClick={onAdd}><Plus size={17} /> Add expense</button>} />
      <div className={styles.metrics}><Metric icon={Wallet} label="Today's expenses" value={money(todayExpenses)} tint="purple" /><Metric icon={CreditCard} label="Entries recorded" value={expenses.length} tint="blue" /></div>
      <section className={styles.panel}>
        <div className={styles.panelHeading}><div><h2>Expense ledger</h2><p>Daily expense entries</p></div></div>
        {expenses.length ? <div className={styles.tableWrap}><table className={styles.dataTable}>
          <thead><tr><th>Date</th><th>Description</th><th>Category</th><th>Amount</th></tr></thead>
          <tbody>{expenses.map(expense => <tr key={expense.id}><td>{expense.date}</td><td><strong>{expense.title}</strong></td><td>{expense.category}</td><td><strong>{money(expense.amount)}</strong></td></tr>)}</tbody>
        </table></div> : <EmptyState icon={Wallet} title="No expenses recorded" text="Add expenses to keep a simple daily ledger." />}
      </section>
    </>
  );
}

function Settings({ data, onSave, onTheme }) {
  return (
    <>
      <PageHeading eyebrow="OUTLET CONFIGURATION" title="Settings" description="Set the restaurant details and the tax rate used on bills." />
      <div className={styles.settingsGrid}>
        <form className={`${styles.panel} ${styles.settingsForm}`} onSubmit={onSave}>
          <div className={styles.panelHeading}><div><h2>Restaurant details</h2><p>Used in the POS header and on bills.</p></div></div>
          <label>Restaurant name<input name="name" required maxLength="100" defaultValue={data.settings.name} /></label>
          <label>Address<input name="address" maxLength="160" defaultValue={data.settings.address} /></label>
          <div className={styles.formRow}>
            <label>Phone<input name="phone" type="tel" maxLength="20" defaultValue={data.settings.phone} /></label>
            <label>GSTIN (optional)<input name="gstin" maxLength="15" defaultValue={data.settings.gstin} /></label>
          </div>
          <label>GST rate (%)<input name="taxRate" type="number" min="0" max="100" step="0.01" defaultValue={data.settings.taxRate} /></label>
          <button className={styles.primaryButton} type="submit">Save settings</button>
        </form>
        <section className={styles.panel}>
          <div className={styles.panelHeading}><div><h2>Appearance</h2><p>Choose the display mode for this device.</p></div></div>
          <div className={styles.themeRow}><div><strong>Dark mode</strong><small>Applies to this device only.</small></div><button className={`${styles.switch} ${data.settings.darkMode ? styles.switchOn : ''}`} type="button" onClick={onTheme} role="switch" aria-checked={data.settings.darkMode}><i /></button></div>
        </section>
      </div>
    </>
  );
}

function Modal({ title, onClose, children }) {
  return <div className={styles.modalBackdrop} role="presentation" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="restaurant-modal-title">
      <header><h2 id="restaurant-modal-title">{title}</h2><button onClick={onClose} aria-label="Close dialog"><X size={19} /></button></header>
      {children}
    </section>
  </div>;
}

function ReceiptPrint({ order, settings }) {
  return (
    <article className={styles.receiptPrint}>
      <h1>{settings.name}</h1>
      {settings.address && <p>{settings.address}</p>}
      {settings.phone && <p>Phone: {settings.phone}</p>}
      {settings.gstin && <p>GSTIN: {settings.gstin}</p>}
      <hr />
      <p>Invoice: {order.number}</p>
      <p>Date: {new Date(order.createdAt).toLocaleString('en-IN')}</p>
      <p>{order.orderType}{order.table ? ` · Table ${order.table}` : ''}</p>
      <hr />
      {order.items.map(item => <div className={styles.receiptRow} key={item.productId}>
        <span>{item.name} × {item.quantity}</span><b>{money(item.price * item.quantity)}</b>
      </div>)}
      <hr />
      <div className={styles.receiptRow}><span>Subtotal</span><b>{money(order.subtotal)}</b></div>
      <div className={styles.receiptRow}><span>CGST</span><b>{money(order.tax / 2)}</b></div>
      <div className={styles.receiptRow}><span>SGST</span><b>{money(order.tax / 2)}</b></div>
      <div className={`${styles.receiptRow} ${styles.receiptGrandTotal}`}><span>Total</span><b>{money(order.total)}</b></div>
      <p>Payment mode: {order.paymentMethod}</p>
      <p className={styles.receiptThanks}>Thank you. Visit again!</p>
    </article>
  );
}
