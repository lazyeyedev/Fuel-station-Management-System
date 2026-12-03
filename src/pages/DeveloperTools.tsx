import { useDailyStore } from "../store/dailyStore";
import { loadDemoData } from "../utils/demoData";

export default function DeveloperTools() {
  const resetDaily = useDailyStore(
    (s) => s.resetDaily
  );

  function resetEverything() {
    if (
      !window.confirm(
        "Clear the readings held on this computer? Nothing in the database is changed."
      )
    ) {
      return;
    }

    resetDaily();

    alert("Cleared.");
  }

  function loadDemo() {
    loadDemoData();

    alert("Demo data loaded into the in-memory stores.");
  }

  return (
    <div className="space-y-6">

      <div className="rounded-2xl bg-surface p-8">

        <h1 className="text-2xl font-bold sm:text-3xl text-white">
          Developer Tools
        </h1>

        <p className="mt-2 text-gray-400">
          Testing utilities only.
        </p>

        <div className="mt-8 flex gap-4">

          <button
            onClick={loadDemo}
            className="rounded-xl bg-green-600 px-8 py-4 font-bold text-on-accent hover:bg-green-500"
          >
            Load Demo Data
          </button>

          <button
            onClick={resetEverything}
            className="rounded-xl bg-red-600 px-8 py-4 font-bold text-on-accent hover:bg-red-500"
          >
            Clear Local Data
          </button>

        </div>

      </div>

    </div>
  );
}
