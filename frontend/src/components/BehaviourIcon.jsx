import { BEHAVIOUR_META } from "../pages/aiAnalysisShared";

// Face line icon for a spending behaviour (smile / neutral / sad), in the behaviour's own colour.
function BehaviourIcon({ behaviour }) {

  const meta = BEHAVIOUR_META[behaviour];

  if (!meta) return null;

  return (
    <span className={`material-symbols-outlined behaviour-icon behaviour-icon-${behaviour.toLowerCase()}`} aria-hidden="true">
      {meta.icon}
    </span>
  );

}

export default BehaviourIcon;
