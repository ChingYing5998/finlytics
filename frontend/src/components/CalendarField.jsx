import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// A larger calendar than the browser's own date picker, which cannot be resized with CSS.
// type "date" works with "YYYY-MM-DD" values and type "month" with "YYYY-MM", like the native
// inputs it replaces, and onChange receives { target: { name, value } } so existing handlers work.

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const POPUP_WIDTH = 320;

const pad = (n) => String(n).padStart(2, "0");
const toDateStr = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const toMonthStr = (y, m) => `${y}-${pad(m + 1)}`;

const todayParts = () => {
  const now = new Date();
  return { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() };
};

const parseValue = (value) => {
  const [y, m, d] = (value || "").split("-").map(Number);
  return y && m ? { y, m: m - 1, d: d || 1 } : null;
};

const formatCalendarValue = (value, type) => {
  const parts = parseValue(value);
  if (!parts) return "";
  return type === "month"
    ? `${MONTHS[parts.m]} ${parts.y}`
    : `${parts.d} ${MONTHS[parts.m].slice(0, 3)} ${parts.y}`;
};

function CalendarField({
  id, name, type = "date", value, onChange, min, max,
  required = false, disabled = false, placeholder, renderTrigger
}) {
  const fieldRef = useRef(null);
  const popupRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const start = parseValue(value) || todayParts();
  const [viewYear, setViewYear] = useState(start.y);
  const [viewMonth, setViewMonth] = useState(start.m);

  const openPopup = () => {
    const current = parseValue(value) || todayParts();
    setViewYear(current.y);
    setViewMonth(current.m);
    setOpen(true);
  };

  // fieldRef is the default field button, or a wrapper around a custom trigger.
  const focusField = () => {
    const el = fieldRef.current;
    (el?.tagName === "BUTTON" ? el : el?.querySelector("button"))?.focus();
  };

  const choose = (newValue) => {
    onChange?.({ target: { name, value: newValue } });
    setOpen(false);
    focusField();
  };

  const onPick = (event) => choose(event.currentTarget.value);

  // Placed with fixed positioning in a portal so it is not cut off by a scrolling modal.
  useLayoutEffect(() => {
    if (!open) return undefined;

    const place = () => {
      const box = fieldRef.current?.getBoundingClientRect();
      if (!box) return;
      const height = popupRef.current?.offsetHeight || 380;
      const below = box.bottom + 6;
      const top = below + height > window.innerHeight && box.top - height - 6 > 0
        ? box.top - height - 6
        : below;
      const left = Math.max(8, Math.min(box.left, window.innerWidth - POPUP_WIDTH - 8));
      setPosition({ top, left });
    };

    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, viewYear, viewMonth]);

  useEffect(() => {
    if (!open) return undefined;

    const onPointer = (event) => {
      if (!popupRef.current?.contains(event.target) && !fieldRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        focusField();
      }
    };

    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const outOfRange = (str) => (min && str < min) || (max && str > max);
  const today = todayParts();

  const shift = (delta) => {
    if (type === "month") {
      setViewYear((y) => y + delta);
      return;
    }
    const total = viewYear * 12 + viewMonth + delta;
    setViewYear(Math.floor(total / 12));
    setViewMonth(total % 12);
  };

  const renderDays = () => {
    // Monday-first grid with blanks before the 1st.
    const firstWeekday = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells = Array.from({ length: firstWeekday }, (_, i) => <span key={`b${i}`} />);

    for (let d = 1; d <= daysInMonth; d += 1) {
      const str = toDateStr(viewYear, viewMonth, d);
      const isToday = viewYear === today.y && viewMonth === today.m && d === today.d;
      cells.push(
        <button
          key={str}
          type="button"
          className={`calpop-cell${str === value ? " calpop-cell-selected" : ""}${isToday ? " calpop-cell-today" : ""}`}
          value={str}
          disabled={outOfRange(str)}
          onClick={onPick}
          title={isToday ? "Today" : undefined}
        >
          {d}
        </button>
      );
    }

    return (
      <>
        <div className="calpop-weekdays">
          {WEEKDAYS.map((day) => <span key={day}>{day}</span>)}
        </div>
        <div className="calpop-grid">{cells}</div>
      </>
    );
  };

  const renderMonths = () => (
    <div className="calpop-grid calpop-grid-months">
      {MONTHS.map((label, m) => {
        const str = toMonthStr(viewYear, m);
        const isNow = viewYear === today.y && m === today.m;
        return (
          <button
            key={str}
            type="button"
            className={`calpop-cell${str === value ? " calpop-cell-selected" : ""}${isNow ? " calpop-cell-today" : ""}`}
            value={str}
            disabled={outOfRange(str)}
            onClick={onPick}
          >
            {label.slice(0, 3)}
          </button>
        );
      })}
    </div>
  );

  const todayValue = type === "month" ? toMonthStr(today.y, today.m) : toDateStr(today.y, today.m, today.d);

  const toggle = () => (open ? setOpen(false) : openPopup());

  return (
    <div className="calendar-field">
      {renderTrigger ? (
        <span ref={fieldRef} className="calendar-field-trigger">{renderTrigger({ onClick: toggle, open })}</span>
      ) : (
      <>
      <button
        ref={fieldRef}
        id={id}
        type="button"
        className="calendar-field-input"
        disabled={disabled}
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className={value ? "" : "calendar-field-placeholder"}>
          {formatCalendarValue(value, type) || placeholder || (type === "month" ? "Select a month" : "Select a date")}
        </span>
        <span className="material-symbols-outlined calendar-field-icon" aria-hidden="true">calendar_month</span>
      </button>
      {/* Keeps the browser's "required" check when the form is submitted. */}
      <input
        className="calendar-field-required"
        tabIndex={-1}
        aria-hidden="true"
        name={name}
        value={value || ""}
        required={required}
        onChange={() => {}}
        onFocus={focusField}
      />
      </>
      )}
      {open && createPortal(
        <div
          ref={popupRef}
          className="calpop-popup"
          role="dialog"
          aria-label={type === "month" ? "Choose a month" : "Choose a date"}
          style={{ top: position.top, left: position.left, width: POPUP_WIDTH }}
        >
          <div className="calpop-header">
            <button type="button" className="calpop-nav" onClick={() => shift(-1)} aria-label="Previous">
              <span aria-hidden="true">←</span>
            </button>
            <span className="calpop-title">
              {type === "month" ? viewYear : `${MONTHS[viewMonth]} ${viewYear}`}
            </span>
            <button type="button" className="calpop-nav" onClick={() => shift(1)} aria-label="Next">
              <span aria-hidden="true">→</span>
            </button>
          </div>
          {type === "month" ? renderMonths() : renderDays()}
          <div className="calpop-footer">
            <button
              type="button"
              className="calpop-today"
              disabled={outOfRange(todayValue)}
              value={todayValue}
              onClick={onPick}
            >
              {type === "month" ? "This month" : "Today"}
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default CalendarField;
