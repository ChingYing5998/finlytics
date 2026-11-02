import shapImportance from "../assets/shap_feature_importance.png";
import "../App.css";


// Values below come from the training notebook (Feature Set E,
// K-Means with 3 clusters, deployed pre-trained TabPFN v3).

const FEATURES = [
  {
    name: "Savings Rate",
    formula: "Desired Savings ÷ Income",
    meaning: "How much of your income you plan to save."
  },
  {
    name: "Expense Ratio",
    formula: "(Rent + Groceries + Transport + Utilities + Healthcare + Education + Insurance + Loan Repayment + Entertainment + Eating Out + Other Spending) ÷ Income",
    meaning: "How much of your income you spend in total."
  },
  {
    name: "Essential Spending Ratio",
    formula: "(Rent + Groceries + Transport + Utilities + Healthcare + Education + Insurance + Loan Repayment) ÷ Income",
    meaning: "How much of your income goes to needs and fixed commitments."
  }
];

const CLUSTERS = [
  { label: "Healthy", savings: 0.152, expense: 0.724, essential: 0.634, badge: "badge-healthy" },
  { label: "Moderate", savings: 0.082, expense: 0.669, essential: 0.579, badge: "badge-moderate" },
  { label: "Unhealthy", savings: 0.078, expense: 0.842, essential: 0.751, badge: "badge-unhealthy" }
];

const MODELS = [
  { name: "Random Forest", config: "Optuna", f1: 0.9930, time: "0.04 s" },
  { name: "XGBoost", config: "Optuna", f1: 0.9932, time: "< 0.01 s" },
  { name: "CatBoost", config: "Optuna", f1: 0.9954, time: "< 0.01 s" },
  { name: "TabPFN v3 (deployed)", config: "Pre-trained, 2,000 rows", f1: 0.9980, time: "≈ 5.4 s", selected: true }
];

const percent = (value) => `${(value * 100).toFixed(1)}%`;


function SectionTitle({ icon, children }) {

  return (
    <h2>
      <span className="section-icon-badge section-icon-badge-accent">
        <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
      </span>
      {children}
    </h2>
  );

}


function HowItWorks() {

  return (

    <div>

      <div className="dashboard-header">
        <div>
          <h1 className="dashboard-title">How It Works</h1>
          <p className="dashboard-header-sub">
            How the system classifies your spending behaviour, explains the result and builds your recommendations.
          </p>
        </div>
      </div>


      <section className="card">

        <SectionTitle icon="analytics">1. What the model looks at</SectionTitle>

        <p className="section-description">
          Your spending is split into needs (rent, groceries, transport, utilities, healthcare,
          education, insurance and loan repayments) and wants
          (entertainment, eating out and other spending). Every amount is divided by your income so that people with
          different incomes can be compared fairly. The model uses three features:
        </p>

        <div className="table-scroll-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Formula</th>
                <th>Meaning</th>
              </tr>
            </thead>
            <tbody>
              {FEATURES.map((feature) => (
                <tr key={feature.name}>
                  <td><strong>{feature.name}</strong></td>
                  <td>{feature.formula}</td>
                  <td>{feature.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="section-description how-it-works-note">
          The gap between Expense Ratio and Essential Spending Ratio is your spending on wants
          (eating out, entertainment and other spending), the main source of unnecessary spending.
        </p>

      </section>


      <section className="card">

        <SectionTitle icon="category">2. How the spending groups were created</SectionTitle>

        <p className="section-description">
          The dataset has no ready-made labels, so K-Means clustering grouped 16,000 training records
          into three spending behaviour groups based on the three features above (silhouette score 0.4108).
          Feature Set E was chosen from seven candidate feature sets because it counts every expense
          type, including loan repayments, insurance and other spending. Average values for each group:
        </p>

        <div className="table-scroll-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Group</th>
                <th>Savings Rate</th>
                <th>Expense Ratio</th>
                <th>Essential Spending Ratio</th>
              </tr>
            </thead>
            <tbody>
              {CLUSTERS.map((cluster) => (
                <tr key={cluster.label}>
                  <td><span className={`status-badge ${cluster.badge}`}>{cluster.label}</span></td>
                  <td>{percent(cluster.savings)}</td>
                  <td>{percent(cluster.expense)}</td>
                  <td>{percent(cluster.essential)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </section>


      <section className="card">

        <SectionTitle icon="bar_chart">3. Which model makes the prediction</SectionTitle>

        <p className="section-description">
          Four machine learning models were trained on these groups and compared on the test set.
          TabPFN v3 was selected because it gave the highest Macro F1 score. It uses 2,000 reference
          profiles so that it still responds within a few seconds per user on a normal computer.
        </p>

        <div className="table-scroll-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Configuration</th>
                <th>Test Macro F1</th>
                <th>Time per user</th>
              </tr>
            </thead>
            <tbody>
              {MODELS.map((model) => (
                <tr key={model.name} className={model.selected ? "how-it-works-selected" : ""}>
                  <td><strong>{model.name}</strong>{model.selected && " ✓"}</td>
                  <td>{model.config}</td>
                  <td>{model.f1.toFixed(4)}</td>
                  <td>{model.time}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="section-description how-it-works-note">
          Times were measured with prediction and SHAP explanation together on a laptop CPU, and may
          differ on other hardware.
        </p>

      </section>


      <section className="card">

        <SectionTitle icon="info">4. How the result is explained (SHAP)</SectionTitle>

        <p className="section-description">
          SHAP (SHapley Additive exPlanations) measures how much each feature pushed a prediction
          towards each group. Across all users, Savings Rate has the largest influence, followed by
          Essential Spending Ratio and Expense Ratio. On your own result, SHAP shows which feature
          mattered most for you.
        </p>

        <img
          className="how-it-works-chart"
          src={shapImportance}
          alt="SHAP feature importance chart: Savings Rate has the largest average impact, followed by Essential Spending Ratio and Expense Ratio."
        />

      </section>


      <section className="card">

        <SectionTitle icon="lightbulb">5. How recommendations are made</SectionTitle>

        <ul className="how-it-works-list">
          <li>
            Each of your ratios is compared with the typical range in the dataset, which is the middle 50%
            of people (25th to 75th percentile). Below the range is "Low", above it is "High".
          </li>
          <li>
            Wants (entertainment, eating out, other spending) that are above the typical range are suggested to be
            reduced to 75% of the current amount, and the money saved is added to your savings.
          </li>
          <li>
            Needs and commitments (rent, groceries, transport, utilities, healthcare, education,
            insurance, loan repayments) that are above the range are flagged for
            review only and are never automatically cut.
          </li>
          <li>
            The recommendation linked to your strongest SHAP feature is shown first, so the advice
            follows what actually drove your result.
          </li>
        </ul>

        <p className="section-description how-it-works-note">
          The model is trained on a public Indian personal finance dataset from Kaggle, so results
          are a guide rather than professional financial advice.
        </p>

      </section>

    </div>

  );

}

export default HowItWorks;
