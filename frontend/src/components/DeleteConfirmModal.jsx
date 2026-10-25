function DeleteConfirmModal({ title, message, details, confirmLabel = "Delete", onClose, onConfirm, deleting }) {

  return (

    <div className="modal-overlay" onClick={onClose}>

      <div className="modal-card" onClick={(event) => event.stopPropagation()}>

        <h3>{title}</h3>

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
