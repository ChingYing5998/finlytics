import { useRef, useState } from "react";


function ClearIcon() {

  return (

    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="9" y1="9" x2="15" y2="15" />
      <line x1="15" y1="9" x2="9" y2="15" />
    </svg>

  );

}

function EyeIcon() {

  return (

    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>

  );

}

function EyeOffIcon() {

  return (

    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a20.3 20.3 0 0 1 5.06-5.94M9.9 4.24A10.4 10.4 0 0 1 12 4c7 0 11 8 11 8a20.3 20.3 0 0 1-3.22 4.44M14.12 14.12a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>

  );

}


function PasswordField({ id, label, value, onChange, placeholder, required, minLength, autoComplete, disabled, showClear = true }) {

  const [visible, setVisible] = useState(false);
  const inputRef = useRef(null);

  const handleClear = () => {

    onChange({ target: { value: "" } });

    inputRef.current?.focus();

  };

  return (

    <div className="form-group">

      {label && <label htmlFor={id}>{label}</label>}

      <div className="password-input">

        <input
          ref={inputRef}
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          disabled={disabled}
        />

        {showClear && (

          <button
            type="button"
            className="password-clear"
            onClick={handleClear}
            aria-label="Clear password"
            tabIndex={-1}
            disabled={!value || disabled}
          >
            <ClearIcon />
          </button>

        )}

        <button
          type="button"
          className="password-toggle"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
          tabIndex={-1}
          disabled={!value || disabled}
        >
          {visible ? <EyeOffIcon /> : <EyeIcon />}
        </button>

      </div>

    </div>

  );

}

export default PasswordField;
