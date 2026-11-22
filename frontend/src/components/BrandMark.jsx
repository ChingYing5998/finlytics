function BrandMark({ size = 34 }) {

  return (

    <span
      className="brand-mark"
      style={{ width: size, height: size }}
    >
      <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" fill="none">
        <path
          d="M4 18V13M10 18V8M16 18V11M22 18V4"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>

  );

}

export default BrandMark;
