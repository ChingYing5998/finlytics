import { useEffect, useRef, useState } from "react";


const DEFAULT_STAGES = [
  "Reading your transactions…",
  "Calculating your spending ratios…",
  "Running the spending behaviour model…",
  "Preparing your explanation…"
];

// Once the normal stages run out (a few seconds in), the real
// backend can still be mid-inference for a while longer - TabPFN
// and the SHAP explainer both re-run their full computation on
// every request, so a cold instance or a slow CPU can take minutes,
// not seconds. These keep the message changing during that long
// tail instead of leaving the last "normal" stage sitting there
// looking frozen.
const LONG_WAIT_STAGES = [
  "Still working…",
  "This can take longer than usual on a slow connection or a cold server…",
  "Still running the model - thanks for your patience…"
];

const STAGE_INTERVAL_MS = 900;
const LONG_WAIT_INTERVAL_MS = 4000;
const TICK_MS = 200;

// Progress is a smooth function of elapsed time (not a per-tick
// decay toward a fixed ceiling), so it never actually stalls at a
// fixed number no matter how long the real request takes - it just
// keeps creeping toward 99%, more slowly the longer it runs.
const TIME_CONSTANT_SECONDS = 6;
const CEILING = 99;


function AnalysisProgress({ stages = DEFAULT_STAGES }) {

  const [progress, setProgress] = useState(0);
  const [label, setLabel] = useState(stages[0]);
  const startRef = useRef(null);

  useEffect(() => {

    startRef.current = Date.now();

    const timer = setInterval(() => {

      const elapsedMs = Date.now() - startRef.current;
      const elapsedSeconds = elapsedMs / 1000;

      setProgress(
        CEILING * (1 - 1 / (1 + elapsedSeconds / TIME_CONSTANT_SECONDS))
      );

      const normalStagesDuration = stages.length * STAGE_INTERVAL_MS;

      if (elapsedMs < normalStagesDuration) {

        setLabel(stages[Math.floor(elapsedMs / STAGE_INTERVAL_MS)]);

      } else {

        const longWaitIndex =
          Math.floor((elapsedMs - normalStagesDuration) / LONG_WAIT_INTERVAL_MS) %
          LONG_WAIT_STAGES.length;

        setLabel(LONG_WAIT_STAGES[longWaitIndex]);

      }

    }, TICK_MS);

    return () => clearInterval(timer);

    // eslint-disable-next-line react-hooks/exhaustive-deps -- stages is fixed per mount, component is remounted (not re-rendered with new stages) whenever the parent starts a fresh run
  }, []);

  return (

    <div className="analysis-progress">

      <div className="analysis-progress-top">
        <span>{label}</span>
        <span className="analysis-progress-percent">{Math.round(progress)}%</span>
      </div>

      <div className="analysis-progress-track">
        <div
          className="analysis-progress-fill"
          style={{ width: `${progress}%` }}
        />
      </div>

    </div>

  );

}

export default AnalysisProgress;
