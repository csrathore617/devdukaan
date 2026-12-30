import { useCallback, useEffect, useRef, useState } from 'react';
import { restaurantApiRequest } from '../services/restaurantApi';

// Branches, menu and orders from the server. refreshKey reloads them when it changes.
export function useBranchData(token, userId, refreshKey, onError) {
  const storageKey = `devdukaan.restaurant.branch.${userId}`;
  const [branches, setBranches] = useState([]);
  const [selected, setSelected] = useState(() => window.localStorage.getItem(storageKey) || '');
  const [loaded, setLoaded] = useState({ branchId: '', products: [], orders: [] });
  const [taxRate, setTaxRate] = useState(5);
  const errorRef = useRef(onError);
  useEffect(() => { errorRef.current = onError; });

  const active = branches.filter(branch => branch.isActive);
  const branchId = active.some(branch => branch.id === selected) ? selected : active[0]?.id || '';
  const request = useCallback((path, method = 'GET', body) => restaurantApiRequest(`/api/restaurant/${path}`, {
    token, method, ...(body ? { body: JSON.stringify(body) } : {}),
  }), [token]);

  useEffect(() => {
    let current = true;
    Promise.all([request('branches'), request('settings')])
      .then(([list, settings]) => {
        if (!current) return;
        setBranches(list);
        setTaxRate(settings.taxRate ?? 5);
      })
      .catch(error => { if (current) errorRef.current(error.message); });
    return () => { current = false; };
  }, [request, refreshKey]);

  const reload = useCallback(async () => {
    if (!branchId) return;
    const [products, orders] = await Promise.all([
      request(`branches/${branchId}/products`),
      request(`branches/${branchId}/orders`),
    ]);
    setLoaded({
      branchId,
      products,
      // The server date is UTC; "today" on screen means today on this device.
      orders: orders.map(order => ({ ...order, date: new Date(order.createdAt).toLocaleDateString('en-CA') })),
    });
  }, [request, branchId]);

  useEffect(() => {
    Promise.resolve().then(reload).catch(error => errorRef.current(error.message));
  }, [reload, refreshKey]);

  const current = loaded.branchId === branchId;
  return {
    branches: active,
    branchId,
    selectBranch(id) {
      setSelected(id);
      window.localStorage.setItem(storageKey, id);
    },
    products: current ? loaded.products : [],
    orders: current ? loaded.orders : [],
    ready: Boolean(branchId) && current,
    taxRate,
    setTaxRate,
    request,
    reload,
  };
}
