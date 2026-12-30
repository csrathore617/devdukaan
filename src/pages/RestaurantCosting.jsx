import { useEffect, useState } from 'react';
import { restaurantApiRequest } from '../services/restaurantApi';
import styles from './RestaurantApp.module.css';

const units = ['kg', 'g', 'litre', 'ml', 'piece'];
const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);

// Null until a recipe exists, so that no margin is shown for unknown costs.
function costOf(product, ingredients) {
  if (!product.items.length) return null;
  const lines = product.items.map(item => {
    const ingredient = ingredients.find(entry => entry.id === item.ingredientId);
    return { ...item, ...ingredient, cost: item.quantity * (ingredient?.costPerUnit ?? 0) };
  });
  const total = lines.reduce((sum, line) => sum + line.cost, 0) + product.packagingCost;
  const margin = product.price - total;
  return { lines, total, margin, percent: (margin / product.price) * 100 };
}

export default function RestaurantCosting({ token }) {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    restaurantApiRequest('/api/restaurant/costing', { token })
      .then(result => { if (active) setData(result); })
      .catch(cause => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [token]);

  async function save(path, method, body) {
    setSaving(true);
    setError('');
    try {
      setData(await restaurantApiRequest(`/api/restaurant/${path}`, { token, method, body: JSON.stringify(body) }));
      return true;
    } catch (cause) {
      setError(cause.message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function addIngredient(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { name, unit, cost } = Object.fromEntries(new FormData(form));
    if (await save('ingredients', 'POST', { name, unit, costPerUnit: Number(cost) })) form.reset();
  }

  async function saveRecipe(event) {
    event.preventDefault();
    const saved = await save(`recipes/${editing.productId}`, 'PUT', {
      packagingCost: Number(editing.packagingCost),
      items: editing.items
        .filter(item => item.ingredientId)
        .map(item => ({ ingredientId: item.ingredientId, quantity: Number(item.quantity) })),
    });
    if (saved) setEditing(null);
  }

  const setItem = (index, change) => setEditing(current => ({
    ...current,
    items: current.items.map((item, position) => (position === index ? { ...item, ...change } : item)),
  }));

  return (
    <>
      <div className={styles.pageHeading}>
        <div><span className={styles.eyebrow}>PROFIT</span><h1>Costing</h1><p>Ingredient and packaging cost for each dish. Selling price is before tax.</p></div>
      </div>
      {error && <div className={styles.notice} role="alert">{error}</div>}
      {!data && !error && <section className={styles.panel}><p>Loading costing…</p></section>}
      {data && <>
        {editing && <section className={styles.panel}>
          <div className={styles.panelHeading}><div><h2>Recipe: {editing.name}</h2><p>Quantity used for one portion</p></div></div>
          <form className={styles.form} onSubmit={saveRecipe}>
            {editing.items.map((item, index) => {
              const unit = data.ingredients.find(entry => entry.id === item.ingredientId)?.unit;
              return <div className={styles.formRow} key={index}>
                <label>Ingredient<select value={item.ingredientId} onChange={event => setItem(index, { ingredientId: event.target.value })} required>
                  <option value="">Select…</option>
                  {data.ingredients.map(entry => <option key={entry.id} value={entry.id}>{entry.name} ({entry.unit})</option>)}
                </select></label>
                <label>Quantity{unit ? ` in ${unit}` : ''}<input type="number" min="0.0001" step="0.0001" value={item.quantity} onChange={event => setItem(index, { quantity: event.target.value })} required /></label>
                <button type="button" className={styles.textButton} onClick={() => setEditing({ ...editing, items: editing.items.filter((_, position) => position !== index) })}>Remove</button>
              </div>;
            })}
            <button type="button" className={styles.secondaryButton} onClick={() => setEditing({ ...editing, items: [...editing.items, { ingredientId: '', quantity: '' }] })} disabled={!data.ingredients.length}>Add ingredient line</button>
            <label>Packaging cost per portion<input type="number" min="0" step="0.01" value={editing.packagingCost} onChange={event => setEditing({ ...editing, packagingCost: event.target.value })} required /></label>
            <div className={styles.formRow}>
              <button type="submit" className={styles.primaryButton} disabled={saving}>Save recipe</button>
              <button type="button" className={styles.secondaryButton} onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </form>
        </section>}
        <section className={styles.panel}>
          <div className={styles.panelHeading}><div><h2>Dish margins</h2><p>Click a cost to see how it was calculated</p></div></div>
          {data.products.length ? <div className={styles.tableWrap}><table className={styles.dataTable}>
            <thead><tr><th>Dish</th><th>Price</th><th>Cost</th><th>Margin</th><th>Recipe</th></tr></thead>
            <tbody>{data.products.map(product => {
              const cost = costOf(product, data.ingredients);
              return <tr key={product.productId}>
                <td><strong>{product.name}</strong></td>
                <td>{money(product.price)}</td>
                <td>{cost ? <details><summary>{money(cost.total)}</summary>
                  {cost.lines.map(line => <div key={line.ingredientId}>{line.name}: {line.quantity} {line.unit} × {money(line.costPerUnit)} = {money(line.cost)}</div>)}
                  <div>Packaging: {money(product.packagingCost)}</div>
                </details> : 'Recipe not added'}</td>
                <td>{cost ? `${money(cost.margin)} (${cost.percent.toFixed(1)}%)` : '—'}</td>
                <td><button className={styles.textButton} onClick={() => setEditing({ ...product, items: product.items.map(item => ({ ...item })) })}>{cost ? 'Edit' : 'Add'}</button></td>
              </tr>;
            })}</tbody>
          </table></div> : <p className={styles.emptyState}>Add dishes in Menu &amp; Stock first.</p>}
        </section>
        <section className={styles.panel}>
          <div className={styles.panelHeading}><div><h2>Ingredients</h2><p>Your purchase cost for one unit</p></div></div>
          <form className={styles.form} onSubmit={addIngredient}>
            <div className={styles.formRow}>
              <label>Name<input name="name" required maxLength="120" /></label>
              <label>Unit<select name="unit">{units.map(unit => <option key={unit}>{unit}</option>)}</select></label>
              <label>Cost per unit<input name="cost" type="number" min="0" step="0.0001" required /></label>
            </div>
            <button type="submit" className={styles.primaryButton} disabled={saving}>Add ingredient</button>
          </form>
          {data.ingredients.length > 0 && <div className={styles.tableWrap}><table className={styles.dataTable}>
            <thead><tr><th>Ingredient</th><th>Unit</th><th>Cost per unit (change and press Tab)</th></tr></thead>
            <tbody>{data.ingredients.map(item => <tr key={item.id}>
              <td>{item.name}</td>
              <td>{item.unit}</td>
              <td><input key={item.costPerUnit} type="number" min="0" step="0.0001" defaultValue={item.costPerUnit} aria-label={`Cost of ${item.name}`}
                onBlur={event => {
                  const value = event.target.value;
                  if (value !== '' && Number(value) !== item.costPerUnit) save(`ingredients/${item.id}`, 'PUT', { name: item.name, costPerUnit: Number(value) });
                }} /></td>
            </tr>)}</tbody>
          </table></div>}
        </section>
      </>}
    </>
  );
}
