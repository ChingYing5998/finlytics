function CurrencyField({ id, name, label, value, onChange, placeholder, required, disabled }) {

  return (

    <div className="form-group">

      {label && <label htmlFor={id}>{label}</label>}

      <div className="currency-input">

        <span className="currency-prefix">RM</span>

        <input
          id={id}
          name={name || id}
          type="number"
          min="0"
          step="0.01"
          value={value}
          onChange={onChange}
          placeholder={placeholder || "0.00"}
          required={required}
          disabled={disabled}
        />

      </div>

    </div>

  );

}

export default CurrencyField;
