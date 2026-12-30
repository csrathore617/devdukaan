const STORAGE_KEY = 'devdukaan.restaurant.v1';

export const initialRestaurantState = {
  settings: {
    name: 'BillBites',
    address: '',
    phone: '',
    gstin: '',
    taxRate: 5,
    darkMode: false,
  },
  products: [
    { id: 'menu-1', name: 'Paneer Tikka', category: 'Starters', price: 240, stock: 18, veg: true, available: true },
    { id: 'menu-2', name: 'Masala Dosa', category: 'Main Course', price: 180, stock: 14, veg: true, available: true },
    { id: 'menu-3', name: 'Chicken Biryani', category: 'Main Course', price: 290, stock: 12, veg: false, available: true },
    { id: 'menu-4', name: 'Dal Makhani', category: 'Main Course', price: 220, stock: 10, veg: true, available: true },
    { id: 'menu-5', name: 'Butter Naan', category: 'Breads', price: 55, stock: 30, veg: true, available: true },
    { id: 'menu-6', name: 'Cold Coffee', category: 'Beverages', price: 130, stock: 20, veg: true, available: true },
    { id: 'menu-7', name: 'Gulab Jamun', category: 'Desserts', price: 90, stock: 16, veg: true, available: true },
    { id: 'menu-8', name: 'French Fries', category: 'Starters', price: 150, stock: 22, veg: true, available: true },
  ],
  orders: [],
  expenses: [],
};

export function loadRestaurantState(userId) {
  const saved = window.localStorage.getItem(`${STORAGE_KEY}.${userId}`);
  if (!saved) return { state: initialRestaurantState, warning: '', canPersist: true };

  try {
    const parsed = JSON.parse(saved);
    if (!parsed || !parsed.settings || !Array.isArray(parsed.products) || !Array.isArray(parsed.orders) || !Array.isArray(parsed.expenses)) {
      return {
        state: initialRestaurantState,
        warning: 'Saved data has an unsupported format. The demo opened with sample items; previous local data was not overwritten.',
        canPersist: false,
      };
    }
    if (parsed.settings.name === 'Apna Restaurant') parsed.settings.name = 'BillBites';
    return { state: parsed, warning: '', canPersist: true };
  } catch (error) {
    if (error instanceof SyntaxError) {
      return {
        state: initialRestaurantState,
        warning: 'Saved data could not be read. The demo has opened with sample menu items; previous local data was not overwritten.',
        canPersist: false,
      };
    }
    throw error;
  }
}

export function saveRestaurantState(userId, state) {
  window.localStorage.setItem(`${STORAGE_KEY}.${userId}`, JSON.stringify(state));
}

export function createRestaurantId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
