import { useEffect } from 'react';
import './mobile.css';

// Phones show each table row as a card, so every cell carries its column heading.
function labelCells(root) {
  root.querySelectorAll('table').forEach(table => {
    const headings = [...table.querySelectorAll('thead th')].map(cell => cell.textContent.trim());
    table.querySelectorAll('tbody tr').forEach(row => {
      [...row.cells].forEach((cell, index) => {
        const label = cell.colSpan > 1 ? '' : headings[index] || '';
        if (cell.dataset.label !== label) cell.dataset.label = label;
      });
    });
  });
}

export function useMobileTables(ref) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    labelCells(root);
    const observer = new MutationObserver(() => labelCells(root));
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [ref]);
}
