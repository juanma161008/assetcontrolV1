import { useEffect, useState } from "react";
import "../../styles/PaginationControls.css";

const PAGE_SIZE_OPTIONS = [25, 50, 100];

export default function PaginationControls({
  totalItems,
  page,
  pageSize,
  pageCount,
  onPageChange,
  onPageSizeChange,
  label = "registros"
}) {
  if (totalItems <= pageSize) return null;

  const firstItem = (page - 1) * pageSize + 1;
  const lastItem = Math.min(page * pageSize, totalItems);

  return (
    <nav className="pagination-controls" aria-label={`Paginación de ${label}`}>
      <span className="pagination-summary">
        Mostrando {firstItem}–{lastItem} de {totalItems} {label}
      </span>
      <label className="pagination-size">
        Por página
        <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))} aria-label="Registros por página">
          {PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
      <div className="pagination-buttons">
        <button type="button" onClick={() => onPageChange(Math.max(1, page - 1))} disabled={page <= 1}>
          Anterior
        </button>
        <span aria-live="polite">Página {page} de {pageCount}</span>
        <button type="button" onClick={() => onPageChange(Math.min(pageCount, page + 1))} disabled={page >= pageCount}>
          Siguiente
        </button>
      </div>
    </nav>
  );
}

export function usePaginatedItems(items, initialPageSize = 25, resetKey = "") {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  useEffect(() => {
    setPage((current) => Math.min(current, pageCount));
  }, [pageCount]);

  const changePageSize = (nextSize) => {
    setPageSize(PAGE_SIZE_OPTIONS.includes(nextSize) ? nextSize : initialPageSize);
    setPage(1);
  };

  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    pageCount,
    setPage,
    setPageSize: changePageSize
  };
}
