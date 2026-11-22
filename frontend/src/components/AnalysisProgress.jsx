import { useEffect, useRef, useState } from "react";


const DEFAULT_STAGES = [
  "Reading your transactions…",
  "Calculating your spending ratios…",
  "Running the spending behaviour model…",
  "Preparing your explanation…",
  "Checking how stable your result is…"
];

// Once the normal stages run out (a few seconds in), the real backend can still be mid-inference
// for a while longer.
const LONG_WAIT_STAGES = [
  "Still working…",
  "This can take longer than usual on a slow connection or a cold server…",
  "Still running the model. Thanks for your patience…"
];

// A full analysis (prediction + SHAP + recommendations + stability check) takes about 8 to 9 s on
// a laptop CPU, so the bar is paced to reach EXPECTED_PERCENT at EXPECTED_SECONDS and the stages
// are spread over the same time.
const EXPECTED_SECONDS = 9;
const EXPECTED_PERCENT = 90;
const LONG_WAIT_INTERVAL_MS = 4000;
const TICK_MS = 200;

// After the expected time (a slower computer or a cold server), it keeps creeping toward 99%
// instead of stopping, so it never looks frozen however long the real request takes.
const SLOW_TIME_CONSTANT_SECONDS = 10;
const CEILING = 99;

function progressAt(elapsedSeconds, expectedSeconds) {

  if (elapsedSeconds <= expectedSeconds) {
    // Ease-out: fast at the start, slowing down toward EXPECTED_PERCENT
    const fraction = elapsedSeconds / expectedSeconds;
    return EXPECTED_PERCENT * (1 - (1 - fraction) ** 2);
  }

  const extraSeconds = elapsedSeconds - expectedSeconds;
  return EXPECTED_PERCENT +
    (CEILING - EXPECTED_PERCENT) * (1 - Math.exp(-extraSeconds / SLOW_TIME_CONSTANT_SECONDS));

}


// expectedSeconds: a shorter run (no stability check) can pass its own
// pace so the bar doesn't stop far from the end
function AnalysisProgress({ stages = DEFAULT_STAGES, expectedSeconds = EXPECTED_SECONDS }) {

  const [progress, setProgress] = useState(0);
  const [label, setLabel] = useState(stages[0]);
  const startRef = useRef(null);

  useEffect(() => {

    startRef.current = Date.now();

    const timer = setInterval(() => {

      const elapsedMs = Date.now() - startRef.current;
      const elapsedSeconds = elapsedMs / 1000;

      setProgress(progressAt(elapsedSeconds, expectedSeconds));

      const normalStagesDuration = expectedSeconds * 1000;
      const stageIntervalMs = normalStagesDuration / stages.length;

      if (elapsedMs < normalStagesDuration) {

        setLabel(stages[Math.floor(elapsedMs / stageIntervalMs)]);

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
