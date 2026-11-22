// `icon` (optional): a Material Symbols name shown in a red badge before the title, matching the
// icon badges of the other pop-ups.
function DeleteConfirmModal({ title, icon, message, details, confirmLabel = "Delete", onClose, onConfirm, deleting }) {

  return (

    <div className="modal-overlay" onClick={onClose}>

      <div className="modal-card" onClick={(event) => event.stopPropagation()}>

        <h3>
          {icon && (
            <span className="section-icon-badge section-icon-badge-danger">
              <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
            </span>
          )}
          {title}
        </h3>

        <p className="section-description">{message}</p>

        {details && <div className="delete-confirm-details">{details}</div>}

        <div className="modal-actions">

          <button
            type="button"
            className="predict-button secondary-button"
            onClick={onClose}
            disabled={deleting}
          >
            Cancel
          </button>

          <button
            type="button"
            className="predict-button delete-confirm-button"
            onClick={onConfirm}
            disabled={deleting}
          >
            {deleting ? "Deleting..." : confirmLabel}
          </button>

        </div>

      </div>

    </div>

  );

}

export default DeleteConfirmModal;
