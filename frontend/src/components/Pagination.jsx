// ‹ 1 2 3 › page buttons, shared by Expenses and Financial History. With many pages only the
// first, the last and the pages around the current one are shown, with "…" in between, so the row
// still fits on a phone.
const pageList = (current, total) => {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);

  const pages = new Set([1, total, current - 1, current, current + 1]);
  const sorted = [...pages].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
  const result = [];

  sorted.forEach((page, index) => {
    if (index > 0 && page - sorted[index - 1] > 1) result.push(`gap-${page}`);
    result.push(page);
  });

  return result;
};

function Pagination({ currentPage, totalPages, onChange }) {
  if (totalPages <= 1) return null;

  return (
    <div className="pagination-row">
      <button
        type="button"
        className="pagination-arrow-btn"
        onClick={() => onChange(Math.max(1, currentPage - 1))}
        disabled={currentPage === 1}
        aria-label="Previous page"
      >
        ‹
      </button>
      <div className="pagination-pages">
        {pageList(currentPage, totalPages).map((page) => (
          typeof page === "string" ? (
            <span key={page} className="pagination-gap" aria-hidden="true">…</span>
          ) : (
            <button
              key={page}
              type="button"
              className={`pagination-page-btn ${page === currentPage ? "pagination-page-btn-active" : ""}`}
              onClick={() => onChange(page)}
              aria-label={`Page ${page}`}
              aria-current={page === currentPage ? "page" : undefined}
            >
              {page}
            </button>
          )
        ))}
      </div>
      <button
        type="button"
        className="pagination-arrow-btn"
        onClick={() => onChange(Math.min(totalPages, currentPage + 1))}
        disabled={currentPage === totalPages}
        aria-label="Next page"
      >
        ›
      </button>
    </div>
  );
}

export default Pagination;
